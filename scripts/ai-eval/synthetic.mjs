// AI accuracy study (docs/validation/ai-accuracy-protocol.md §3.2, source 3): rule-based synthetic documents for TMF
// artifact types with no public sample. Templates are fixed text written in this file; names, dates, sites and numbers
// come from fixed pools by a seeded rule, so the output is reproducible. No AI model generates any content.
// Note (protocol §3.2, owner decision 2026-10-16): the templates were written with an AI coding assistant of the same
// model family as the classifier, so these documents are tagged origin=synthetic and results are also reported without them.
// Usage: node scripts/ai-eval/synthetic.mjs <corpus folder>
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const corpus = path.resolve(process.argv[2] ?? "../tmf360-ai-corpus");
const out = path.join(corpus, "synthetic");
fs.mkdirSync(out, { recursive: true });

// ---------- fixed data pools ----------
const PEOPLE = ["Dr. Maria Lopez", "Dr. James Chen", "Dr. Aisha Patel", "Dr. Tomasz Nowak", "Dr. Grace Okafor", "Dr. Lena Fischer", "Dr. Samuel Reyes", "Dr. Hannah Berg"];
const STAFF = ["Ruth Adams, RN", "Kevin Moore", "Priya Nair", "Daniel Kim", "Sofia Rossi", "Omar Haddad"];
const SITES = [
  { name: "Northbrook Medical Center", city: "Chicago, IL 60611", no: "101" },
  { name: "Lakeside University Hospital", city: "Madison, WI 53705", no: "102" },
  { name: "St. Agnes Clinical Research Unit", city: "Baltimore, MD 21229", no: "203" },
  { name: "Westfield Oncology Associates", city: "Denver, CO 80218", no: "305" },
];
const SPONSORS = ["Halvard Therapeutics, Inc.", "Corvia Biopharma Ltd.", "Meridian Life Sciences AG", "Aurelis Pharma, Inc."];
const DRUGS = [["HLV-204", "oral tablet 50 mg"], ["CRV-118", "solution for injection 10 mg/mL"], ["MRD-7731", "capsule 25 mg"], ["AUR-560", "film-coated tablet 100 mg"]];
const PROTOCOLS = ["HLV-204-201", "CRV-118-302", "MRD-7731-104", "AUR-560-203"];
const TITLES = [
  "A Phase 2, Randomized, Double-Blind, Placebo-Controlled Study of HLV-204 in Adults with Moderate to Severe Plaque Psoriasis",
  "A Phase 3, Multicenter, Open-Label Study of CRV-118 in Patients with Relapsed Multiple Myeloma",
  "A Phase 1b Dose-Escalation Study of MRD-7731 in Patients with Advanced Solid Tumors",
  "A Phase 2 Study of AUR-560 Versus Standard of Care in Type 2 Diabetes Mellitus",
];
const IRBS = ["Lakeshore Institutional Review Board", "Central Research Ethics Board", "Northeast Independent IRB", "University Human Research Protection Office"];
const LABS = ["Midwest Clinical Laboratories", "BioAnalytica Central Lab", "Coastal Diagnostic Services", "Precision Reference Laboratory"];

const day = (seed, offset = 0) => { const d = new Date(Date.UTC(2025, 8, 1) + (seed * 37 + offset) * 86400000); return d; };
const fmtA = (d) => d.toISOString().slice(0, 10);
const fmtB = (d) => d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const fmtC = (d) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const pick = (arr, seed, k = 0) => arr[(seed + k) % arr.length];

// ---------- minimal layout engine ----------
const clean = (x) => (typeof x === "string" ? x.replace(/≤/g, "<=").replace(/≥/g, ">=") : Array.isArray(x) ? x.map(clean) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clean(v)])) : x);
async function render(rawBlocks, { landscape = false } = {}) {
  const blocks = clean(rawBlocks);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [W, H] = landscape ? [792, 612] : [612, 792];
  let page = pdf.addPage([W, H]); let y = H - 60;
  const M = 60, width = W - 2 * M;
  const newPage = () => { page = pdf.addPage([W, H]); y = H - 60; };
  const need = (h) => { if (y - h < 60) newPage(); };
  const wrap = (text, f, size, w) => {
    const lines = [];
    for (const para of String(text).split("\n")) {
      let line = "";
      for (const word of para.split(" ")) {
        const t = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(t, size) > w && line) { lines.push(line); line = word; } else line = t;
      }
      lines.push(line);
    }
    return lines;
  };
  for (const b of blocks) {
    if (b.t === "h") { need(30); y -= 8; page.drawText(b.s, { x: b.center ? (W - bold.widthOfTextAtSize(b.s, b.size ?? 14)) / 2 : M, y, size: b.size ?? 14, font: bold }); y -= (b.size ?? 14) + 8; }
    else if (b.t === "p") { for (const l of wrap(b.s, b.bold ? bold : font, b.size ?? 10, width)) { need(14); page.drawText(l, { x: M, y, size: b.size ?? 10, font: b.bold ? bold : font }); y -= (b.size ?? 10) + 4; } y -= 6; }
    else if (b.t === "kv") { for (const [k, v] of b.rows) { const lines = wrap(v, font, 10, width - 170); need(14 * lines.length); page.drawText(k, { x: M, y, size: 10, font: bold }); lines.forEach((l, i) => page.drawText(l, { x: M + 170, y: y - 14 * i, size: 10, font })); y -= 14 * lines.length + 4; } y -= 6; }
    else if (b.t === "table") {
      const cols = b.head.length, cw = width / cols;
      const row = (cells, f) => {
        const wrapped = cells.map((c) => wrap(c, f, 8.5, cw - 6));
        const h = Math.max(...wrapped.map((w) => w.length)) * 11 + 6;
        need(h);
        cells.forEach((_, i) => { page.drawRectangle({ x: M + i * cw, y: y - h + 10, width: cw, height: h, borderColor: rgb(0.3, 0.3, 0.3), borderWidth: 0.5 }); wrapped[i].forEach((l, j) => page.drawText(l, { x: M + i * cw + 3, y: y - j * 11, size: 8.5, font: f })); });
        y -= h;
      };
      row(b.head, bold); for (const r of b.rows) row(r, font); y -= 14;
    }
    else if (b.t === "sig") { for (const s of b.rows) { need(40); y -= 18; page.drawLine({ start: { x: M, y }, end: { x: M + 220, y }, thickness: 0.6 }); page.drawText(s, { x: M, y: y - 12, size: 9, font }); y -= 22; } }
    else if (b.t === "rule") { need(10); page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8 }); y -= 12; }
    else if (b.t === "break") newPage();
  }
  return pdf.save();
}

// ---------- document types ----------
// Each generator returns [blocks, options]. v = 0..3 (two layouts × two wordings).
const T = {};

T["05.02.04;05.02.05;05.02.06;01.02.02"] = (s, v) => {
  const name = pick(PEOPLE, s).replace("Dr. ", ""), site = pick(SITES, s);
  const edu = [["MD", "University of Michigan Medical School", 2004 + v], ["Residency, Internal Medicine", "Johns Hopkins Hospital", 2007 + v], ["Fellowship", "Mayo Clinic", 2010 + v]];
  return [[
    { t: "h", s: v % 2 ? "CURRICULUM VITAE" : name, center: true },
    { t: "p", s: v % 2 ? name : "Curriculum Vitae", bold: v % 2 === 1 },
    { t: "kv", rows: [["Current position", `Attending Physician and Clinical Investigator, ${site.name}`], ["Business address", `${site.name}, ${site.city}`], ["Medical licence", `State licence no. ${40000 + s * 13} (active)`], ["Board certification", "American Board of Internal Medicine"]] },
    { t: "h", s: "Education and Training", size: 12 },
    { t: "table", head: ["Degree / programme", "Institution", "Year"], rows: edu.map(([a, b, c]) => [a, b, String(c)]) },
    { t: "h", s: "Clinical Research Experience", size: 12 },
    { t: "p", s: `Investigator on ${8 + s} industry-sponsored and investigator-initiated trials (Phase 1-3) in ${v % 2 ? "oncology and haematology" : "dermatology and immunology"}. GCP training current (completed ${fmtB(day(s, -200))}).` },
    { t: "h", s: "Selected Publications", size: 12 },
    { t: "p", s: `${name.split(" ")[1]} X, et al. Long-term outcomes of targeted therapy in a community cohort. J Clin Res. 20${18 + v};${12 + s}:211-219.` },
    { t: "p", s: `Signature: ______________________    Date: ${fmtB(day(s, 3))}` },
  ]];
};

T["05.02.08"] = (s, v) => {
  const pi = pick(PEOPLE, s), site = pick(SITES, s), sp = pick(SPONSORS, s);
  return [[
    { t: "p", s: "DEPARTMENT OF HEALTH AND HUMAN SERVICES — FOOD AND DRUG ADMINISTRATION", bold: true, size: 9 },
    { t: "h", s: "STATEMENT OF INVESTIGATOR", center: true },
    { t: "p", s: "(Title 21, Code of Federal Regulations (CFR) Part 312)  —  Form FDA 1572", size: 9 },
    { t: "kv", rows: [
      ["1. Name and address of investigator", `${pi}, ${site.name}, ${site.city}`],
      ["2. Education, training and experience", "Curriculum vitae attached."],
      ["3. Medical school, hospital or research facility", `${site.name}, ${site.city}`],
      ["4. Clinical laboratory facilities", `${pick(LABS, s)}, 1200 Commerce Drive, Indianapolis, IN 46241`],
      ["5. Institutional Review Board", `${pick(IRBS, s)}, PO Box ${3100 + s}, Seattle, WA 98101`],
      ["6. Name of sponsor", sp],
      ["7. Name and code number of protocol", `${pick(PROTOCOLS, s)}: ${pick(TITLES, s)}`],
      ["8. Sub-investigators", `${pick(PEOPLE, s, 1)}; ${pick(PEOPLE, s, 2)}`],
      ["9. Phase", v % 2 ? "Phase 2" : "Phase 3"],
    ] },
    { t: "p", s: "10. COMMITMENTS: I agree to conduct the study(ies) in accordance with the relevant, current protocol(s) and will only make changes in a protocol after notifying the sponsor, except when necessary to protect the safety, rights, or welfare of subjects. I agree to personally conduct or supervise the described investigation(s)...", size: 9 },
    { t: "sig", rows: [`11. Signature of investigator — ${pi}`, `12. Date: ${fmtC(day(s, 2))}`] },
  ]];
};

T["05.02.10"] = (s, v) => {
  const p = pick(PEOPLE, s, v), sp = pick(SPONSORS, s);
  return [[
    { t: "h", s: v % 2 ? "Investigator Financial Disclosure Form" : "FINANCIAL DISCLOSURE BY CLINICAL INVESTIGATOR", center: true },
    { t: "kv", rows: [["Protocol", pick(PROTOCOLS, s)], ["Sponsor", sp], ["Investigator", p], ["Role", v % 2 ? "Sub-Investigator" : "Principal Investigator"], ["Site", pick(SITES, s).name]] },
    { t: "p", s: "In accordance with 21 CFR Part 54, please answer the following for yourself, your spouse and dependent children, for the period of the study and one year after its completion." },
    { t: "table", head: ["Question", "Answer"], rows: [
      ["Any financial arrangement whereby the value of compensation could be influenced by the study outcome?", "No"],
      ["Significant payments of other sorts from the sponsor exceeding $25,000 (grants, honoraria, equipment)?", v === 3 ? "Yes — consultancy fees, $31,500 (2025)" : "No"],
      ["Proprietary interest in the tested product (patent, trademark, licensing)?", "No"],
      ["Significant equity interest in the sponsor exceeding $50,000?", "No"],
    ] },
    { t: "p", s: "I agree to update this information promptly if any relevant changes occur during the study and for one year following completion." },
    { t: "sig", rows: [`Signature — ${p}`, `Date — ${fmtB(day(s, 5))}`] },
  ]];
};

T["04.01.02"] = (s, v) => {
  const irb = pick(IRBS, s), pi = pick(PEOPLE, s), site = pick(SITES, s);
  return [[
    { t: "h", s: irb.toUpperCase(), size: 12 },
    { t: "p", s: `${3000 + s * 7} Research Parkway, Suite 200  |  irb@${irb.split(" ")[0].toLowerCase()}irb.org`, size: 8 },
    { t: "rule" },
    { t: "p", s: fmtC(day(s, 10)) },
    { t: "p", s: `${pi}\n${site.name}\n${site.city}` },
    { t: "p", s: `RE: ${v % 2 ? "Notice of Initial Approval" : "IRB Approval of Research"} — Protocol ${pick(PROTOCOLS, s)}, "${pick(TITLES, s)}"`, bold: true },
    { t: "p", s: `Dear ${pi},` },
    { t: "p", s: `The ${irb} reviewed the above research at its convened meeting on ${fmtC(day(s, 3))} and ${v % 2 ? "granted approval" : "approved the research"} for the period ${fmtC(day(s, 10))} to ${fmtC(day(s, 375))}. The following documents were approved: Protocol version 2.0 dated ${fmtB(day(s, -30))}; Informed Consent Form version 1.1; Investigator's Brochure edition 7; subject recruitment advertisement.` },
    { t: "p", s: "Approval is subject to the following conditions: changes to the research may not be initiated without IRB review and approval except where necessary to eliminate apparent immediate hazards; unanticipated problems must be reported promptly; continuing review is required before the expiration date." },
    { t: "p", s: v >= 2 ? "Risk determination: greater than minimal risk. Approval category: full board." : "This approval applies to the site named above." },
    { t: "sig", rows: [`${pick(PEOPLE, s, 3)}, Chair, ${irb}`] },
  ]];
};

T["04.01.03"] = (s, v) => {
  const irb = pick(IRBS, s);
  const members = ["Chair, physician (cardiology)", "Vice chair, pharmacist", "Nurse researcher", "Biostatistician", "Lay member (community)", "Attorney (non-scientific)", "Ethicist", "Oncologist"];
  return [[
    { t: "h", s: v % 2 ? `${irb} — Membership Roster` : "INSTITUTIONAL REVIEW BOARD MEMBERSHIP LIST", center: true },
    { t: "p", s: `IRB registration IORG000${4100 + s}; Federalwide Assurance FWA000${23000 + s}. Roster effective ${fmtB(day(s, -15))}.` },
    { t: "table", head: ["Name", "Earned degrees", "Representative capacity", "Affiliated with institution", "Gender"], rows: members.slice(0, 6 + (v % 3)).map((m, i) => [pick(PEOPLE.concat(STAFF), s, i).replace("Dr. ", ""), i % 3 ? "PhD" : "MD", m, i % 4 === 3 ? "No" : "Yes", i % 2 ? "F" : "M"]) },
    { t: "p", s: "This IRB is organised and operates in compliance with 21 CFR Parts 50 and 56, 45 CFR 46 and ICH E6 Good Clinical Practice." },
    { t: "sig", rows: [`IRB Administrator — ${pick(STAFF, s)}`] },
  ]];
};

T["05.02.12"] = (s, v) => {
  const sp = pick(SPONSORS, s), site = pick(SITES, s);
  return [[
    { t: "h", s: v % 2 ? "CLINICAL STUDY AGREEMENT" : "CLINICAL TRIAL AGREEMENT", center: true },
    { t: "p", s: `This Agreement is entered into as of ${fmtC(day(s, -5))} (the "Effective Date") by and between ${sp} ("Sponsor") and ${site.name}, ${site.city} ("Institution"), and ${pick(PEOPLE, s)} ("Investigator").` },
    { t: "p", s: "1. STUDY. Institution shall conduct the clinical study described in protocol " + pick(PROTOCOLS, s) + ", as amended from time to time (the \"Protocol\"), in accordance with this Agreement, the Protocol, ICH GCP and all applicable laws." },
    { t: "p", s: "2. PAYMENT. Sponsor shall pay Institution according to the budget in Exhibit B. Payments are made quarterly upon receipt of an itemised invoice and of completed case report forms for the period." },
    { t: "p", s: "3. CONFIDENTIALITY. Institution and Investigator shall hold Sponsor's Confidential Information in confidence for a period of seven (7) years following termination of this Agreement." },
    { t: "p", s: "4. PUBLICATION. Institution may publish the results of the Study after the earlier of multicenter publication or eighteen (18) months following completion of the Study, subject to Sponsor's prior review of the manuscript for a period of sixty (60) days." },
    { t: "p", s: "5. INDEMNIFICATION. Sponsor shall indemnify Institution against claims arising from the administration of the Study Drug in accordance with the Protocol, except to the extent caused by negligence of Institution." },
    { t: "p", s: "6. TERM AND TERMINATION. This Agreement shall remain in effect until completion of the Study, and may be terminated by either party upon thirty (30) days' written notice." },
    { t: "sig", rows: [`For Sponsor: ${pick(PEOPLE, s, 4)}, VP Clinical Operations`, `For Institution: ${pick(STAFF, s, 2)}, Director, Office of Research`, `Read and understood — Investigator: ${pick(PEOPLE, s)}`] },
  ]];
};

T["05.01.02"] = (s, v) => {
  const sp = pick(SPONSORS, s), site = pick(SITES, s);
  return [[
    { t: "h", s: v % 2 ? "MUTUAL NON-DISCLOSURE AGREEMENT" : "CONFIDENTIAL DISCLOSURE AGREEMENT", center: true },
    { t: "p", s: `Between ${sp} ("Discloser") and ${site.name} ("Recipient"), concerning the evaluation of the Recipient's interest and suitability to participate in a clinical trial of ${pick(DRUGS, s)[0]} (the "Purpose").` },
    { t: "p", s: "1. Recipient shall use Confidential Information solely for the Purpose and shall not disclose it to any third party except to its employees who need to know it for the Purpose and are bound by obligations of confidentiality no less stringent than these." },
    { t: "p", s: "2. Obligations do not apply to information that is or becomes public through no fault of Recipient, was known to Recipient before disclosure, or is independently developed." },
    { t: "p", s: `3. This Agreement expires ${v % 2 ? "five (5)" : "three (3)"} years from the Effective Date; obligations of confidentiality survive for a further five (5) years.` },
    { t: "p", s: "4. No licence to any patent, trade secret or other intellectual property right is granted by this Agreement." },
    { t: "sig", rows: [`${sp} — ${pick(PEOPLE, s, 5)}, Head of Site Activation`, `${site.name} — ${pick(PEOPLE, s)}, Principal Investigator`] },
  ]];
};

T["02.01.06"] = (s, v) => {
  const sp = pick(SPONSORS, s);
  return [[
    { t: "h", s: v % 2 ? "CERTIFICATE OF INSURANCE" : "Clinical Trial Liability Insurance — Certificate", center: true },
    { t: "kv", rows: [["Insurer", pick(["Allied Specialty Insurance Co.", "Northstar Life Sciences Underwriting", "Global Clinical Risk Ltd."], s)], ["Policy number", `CTL-${2025 + (v % 2)}-${80000 + s * 17}`], ["Insured", sp], ["Clinical trial", `${pick(PROTOCOLS, s)} — ${pick(TITLES, s)}`], ["Territory", v >= 2 ? "United States, Canada" : "United States"], ["Period of insurance", `${fmtB(day(s, -40))} to ${fmtB(day(s, 690))}`], ["Limit of indemnity", `USD ${5 + s} 000 000 any one claim and in the aggregate`], ["Number of subjects covered", String(120 + s * 20)]] },
    { t: "p", s: "This is to certify that the policy described above has been issued to the insured named above, covering legal liability for bodily injury to trial subjects arising out of their participation in the clinical trial specified, in accordance with the policy terms and conditions." },
    { t: "sig", rows: ["Authorised signatory, on behalf of the Insurer"] },
  ]];
};

T["08.01.01"] = (s, v) => {
  const lab = pick(LABS, s);
  return [[
    { t: "h", s: v % 2 ? "CERTIFICATE OF ACCREDITATION" : "CLINICAL LABORATORY IMPROVEMENT AMENDMENTS — CERTIFICATE OF COMPLIANCE", center: true, size: 12 },
    { t: "p", s: v % 2 ? `The College of American Pathologists hereby certifies that` : "Laboratory name and address:" },
    { t: "h", s: lab, center: true },
    { t: "p", s: `1200 Commerce Drive, Indianapolis, IN 46241. ${v % 2 ? `CAP number ${7100000 + s * 31}.` : `CLIA ID number 15D${2000000 + s * 997}.`}` },
    { t: "p", s: v % 2 ? "has met all applicable standards for accreditation as set forth by the Laboratory Accreditation Program and is hereby fully accredited." : "is hereby issued this certificate, which authorises the performance of laboratory examinations or procedures in the specialties and subspecialties listed: Chemistry, Hematology, Immunology, Urinalysis." },
    { t: "kv", rows: [["Effective date", fmtC(day(s, -100))], ["Expiration date", fmtC(day(s, 630))], ["Laboratory director", pick(PEOPLE, s, 6)]] },
    { t: "sig", rows: [v % 2 ? "Chair, Commission on Laboratory Accreditation" : "Director, Division of Laboratory Services"] },
  ]];
};

T["08.01.04"] = (s, v) => {
  const lab = pick(LABS, s);
  const tests = [["Haemoglobin", "g/dL", "13.5–17.5", "12.0–15.5"], ["White blood cells", "x10^9/L", "4.0–11.0", "4.0–11.0"], ["Platelets", "x10^9/L", "150–400", "150–400"], ["ALT", "U/L", "7–56", "7–45"], ["AST", "U/L", "10–40", "9–32"], ["Creatinine", "mg/dL", "0.74–1.35", "0.59–1.04"], ["Total bilirubin", "mg/dL", "0.1–1.2", "0.1–1.2"], ["Glucose (fasting)", "mg/dL", "70–99", "70–99"], ["Potassium", "mmol/L", "3.5–5.1", "3.5–5.1"]];
  return [[
    { t: "h", s: v % 2 ? `${lab} — Reference Intervals` : "LABORATORY NORMAL RANGES", center: true },
    { t: "kv", rows: [["Laboratory", lab], ["Protocol", pick(PROTOCOLS, s)], ["Effective from", fmtB(day(s, -60))], ["Population", "Adults 18–65 years"]] },
    { t: "table", head: ["Analyte", "Units", "Male", "Female"], rows: tests.slice(0, 6 + v) },
    { t: "p", s: "Reference intervals verified per CLSI EP28-A3c. Values outside these ranges are flagged H or L on result reports." },
    { t: "sig", rows: [`Laboratory Director — ${pick(PEOPLE, s, 6)}`] },
  ]];
};

T["06.01.04"] = (s, v) => {
  const [drug, form] = pick(DRUGS, s), site = pick(SITES, s);
  return [[
    { t: "h", s: v % 2 ? "Investigational Product Shipment Receipt" : "DRUG SHIPMENT PACKING LIST / ACKNOWLEDGEMENT OF RECEIPT", center: true, size: 12 },
    { t: "kv", rows: [["Shipment number", `SHP-${pick(PROTOCOLS, s)}-${String(40 + s).padStart(4, "0")}`], ["Ship from", "Central Clinical Depot, 77 Logistics Way, Memphis, TN 38118"], ["Ship to", `Site ${site.no} — Investigational Pharmacy, ${site.name}`], ["Ship date", fmtB(day(s, 20))], ["Courier / tracking", `World Courier ${880000000 + s * 1111}`], ["Temperature condition", v >= 2 ? "2–8 °C, data logger enclosed" : "15–25 °C, data logger enclosed"]] },
    { t: "table", head: ["Kit number", "Product", "Lot", "Expiry", "Qty"], rows: [0, 1, 2, 3, 4].map((i) => [String(10200 + s * 10 + i), `${drug} ${form}`, `L24${300 + s}`, fmtB(day(s, 500)), "1"]) },
    { t: "p", s: "Receipt confirmation: shipment received intact; temperature logger reviewed — no excursion; quantities verified against packing list. Kits registered as received in IRT." },
    { t: "sig", rows: [`Received by: ${pick(STAFF, s)}  Date: ${fmtB(day(s, 22))}`] },
  ]];
};

T["06.04.01"] = (s, v) => {
  const rows = Array.from({ length: 12 }, (_, i) => [fmtB(day(s, i)), i % 2 ? "16:00" : "08:30", v >= 2 ? (4 + (i % 3) * 0.6).toFixed(1) : (19 + (i % 4) * 0.7).toFixed(1), v >= 2 ? (2.9 + (i % 2) * 0.4).toFixed(1) : "18.2", v >= 2 ? "6.8" : "23.1", pick(STAFF, s, i).split(",")[0].split(" ").map((x) => x[0]).join("")]);
  return [[
    { t: "h", s: v % 2 ? "Temperature Log — Investigational Product Storage" : "DAILY TEMPERATURE MONITORING LOG", center: true, size: 12 },
    { t: "kv", rows: [["Location", `${pick(SITES, s).name} — Investigational Pharmacy, ${v >= 2 ? "refrigerator R-2" : "room 114 cabinet B"}`], ["Required range", v >= 2 ? "2–8 °C" : "15–25 °C"], ["Thermometer ID / calibration due", `TH-${200 + s} / ${fmtB(day(s, 300))}`]] },
    { t: "table", head: ["Date", "Time", "Current °C", "Min °C", "Max °C", "Initials"], rows },
    { t: "p", s: "Report any reading outside the required range to the sponsor immediately and quarantine affected product." },
  ]];
};

T["06.01.11"] = (s, v) => {
  const [drug] = pick(DRUGS, s);
  return [[
    { t: "h", s: v % 2 ? "Certificate of Destruction" : "CERTIFICATE OF DESTRUCTION — INVESTIGATIONAL MEDICINAL PRODUCT", center: true, size: 12 },
    { t: "p", s: `This certifies that the investigational product listed below, returned from clinical study ${pick(PROTOCOLS, s)}, was destroyed by high-temperature incineration in accordance with applicable regulations and the sponsor's instructions.` },
    { t: "table", head: ["Product", "Lot", "Kits", "Units", "Source"], rows: [0, 1, 2].map((i) => [drug, `L24${300 + s + i}`, String(12 + i * 3), String((12 + i * 3) * 28), `Site ${pick(SITES, s, i).no}`]) },
    { t: "kv", rows: [["Destruction facility", "Envirosafe Pharmaceutical Disposal, 455 Industrial Blvd, Gary, IN"], ["Date of destruction", fmtC(day(s, 600))], ["Witness", pick(STAFF, s, 3)]] },
    { t: "sig", rows: ["Facility manager", "Witness"] },
  ]];
};

const mvr = (kind) => (s, v) => {
  const site = pick(SITES, s), pi = pick(PEOPLE, s), cra = pick(STAFF, s, 1);
  const head = { siv: "Site Initiation Visit Report", imv: "Interim Monitoring Visit Report", cov: "Close-Out Visit Report" }[kind];
  const body = {
    siv: ["Protocol, IB and ICF reviewed with the site team; responsibilities and delegation log reviewed.", "Investigational product storage, temperature monitoring and accountability procedures reviewed in the pharmacy.", "eCRF and IRT training delivered; user accounts requested for all delegated staff.", "Site is ready to start enrolment pending receipt of the first IP shipment."],
    imv: [`Source data verification completed for subjects ${site.no}-001 to ${site.no}-00${3 + v}; ${2 + v} queries raised.`, "Informed consent forms reviewed for all subjects enrolled: correct version, signed and dated before any study procedure.", "IP accountability reconciled; temperature logs reviewed — one excursion documented and reported.", "One protocol deviation identified (visit out of window); to be reported to the IRB per local requirements."],
    cov: ["All subject data entered and queries resolved; database lock confirmed by data management.", "IP final reconciliation completed; remaining kits returned to depot for destruction.", "Investigator Site File reviewed for completeness; archiving arrangements and retention period confirmed with the investigator.", "IRB notified of study completion; site closed."],
  }[kind];
  return [[
    { t: "h", s: v % 2 ? head.toUpperCase() : head, center: true },
    { t: "kv", rows: [["Protocol", pick(PROTOCOLS, s)], ["Sponsor", pick(SPONSORS, s)], ["Site", `${site.no} — ${site.name}`], ["Principal investigator", pi], ["Visit date(s)", fmtB(day(s, kind === "siv" ? 30 : kind === "imv" ? 120 : 600))], ["Monitor", cra], ["Attendees", `${pi}; ${pick(STAFF, s, 2)}; ${pick(STAFF, s, 3)}`]] },
    { t: "h", s: "Findings and discussion", size: 12 },
    ...body.map((b, i) => ({ t: "p", s: `${i + 1}. ${b}` })),
    { t: "h", s: "Action items", size: 12 },
    { t: "table", head: ["#", "Action", "Responsible", "Due"], rows: [["1", kind === "cov" ? "Send archiving confirmation" : "Resolve open queries", "Site", fmtB(day(s, 150))], ["2", "File visit report in TMF / ISF", "CRA", fmtB(day(s, 152))]] },
    { t: "sig", rows: [`Monitor: ${cra}`, `Reviewed by Clinical Lead: ${pick(PEOPLE, s, 5)}`] },
  ]];
};
T["05.03.01"] = mvr("siv");
T["05.04.03"] = mvr("imv");
T["05.04.08"] = mvr("cov");

T["05.04.12"] = (s, v) => {
  const site = pick(SITES, s), pi = pick(PEOPLE, s);
  return [[
    { t: "p", s: pick(SPONSORS, s), bold: true },
    { t: "p", s: fmtC(day(s, 125)) },
    { t: "p", s: `${pi}\n${site.name}\n${site.city}` },
    { t: "p", s: `RE: ${v % 2 ? "Follow-up to monitoring visit" : "Monitoring visit follow-up letter"} — Protocol ${pick(PROTOCOLS, s)}, Site ${site.no}`, bold: true },
    { t: "p", s: `Dear ${pi},\n\nThank you for hosting the monitoring visit on ${fmtC(day(s, 120))}. This letter summarises the items discussed and the actions agreed.` },
    { t: "table", head: ["Item", "Finding", "Action required", "Due date"], rows: [["1", "Two queries open in the eCRF for subject " + site.no + "-002", "Resolve queries", fmtB(day(s, 140))], ["2", "Delegation log not updated for new coordinator", "Add entry and PI sign-off", fmtB(day(s, 135))], ["3", "Temperature excursion on " + fmtB(day(s, 100)), "Complete excursion form", fmtB(day(s, 135))]] },
    { t: "p", s: "Please confirm completion of these actions by e-mail. The next visit is provisionally scheduled for " + fmtC(day(s, 180)) + "." },
    { t: "p", s: `Kind regards,\n\n${pick(STAFF, s, 1)}\nClinical Research Associate` },
  ]];
};

T["05.05.04;01.05.04"] = (s, v) => {
  const site = pick(SITES, s);
  const topics = ["Version of the informed consent form used for subject " + site.no + "-004", "Missing temperature readings on two weekend days", "Late entry of the delegation log for a new sub-investigator", "Use of the previous protocol version for a screening visit"];
  return [[
    { t: "h", s: v % 2 ? "NOTE TO FILE" : "File Note", center: true },
    { t: "kv", rows: [["Protocol", pick(PROTOCOLS, s)], ["Site", `${site.no} — ${site.name}`], ["Subject", pick(topics, s, v)], ["Date", fmtB(day(s, 160))]] },
    { t: "p", s: `Description: On ${fmtB(day(s, 150))} it was identified that ${pick(topics, s, v).toLowerCase()}. The circumstances were reviewed with the principal investigator.` },
    { t: "p", s: "Corrective and preventive action: the site team was retrained on the relevant procedure; the issue was assessed as having no impact on subject safety or data integrity. This note is filed to document the event and its resolution." },
    { t: "sig", rows: [`Written by: ${pick(STAFF, s)}`, `Principal investigator: ${pick(PEOPLE, s)}`] },
  ]];
};

T["03.01.02"] = (s, v) => {
  const sp = pick(SPONSORS, s);
  return [[
    { t: "p", s: "DEPARTMENT OF HEALTH AND HUMAN SERVICES", bold: true, size: 9 },
    { t: "p", s: "Food and Drug Administration — Center for Drug Evaluation and Research", size: 9 },
    { t: "p", s: `IND ${140000 + s * 113}` },
    { t: "p", s: `${sp}\nAttention: ${pick(PEOPLE, s, 4)}, Head of Regulatory Affairs` },
    { t: "p", s: v % 2 ? "STUDY MAY PROCEED" : "SAFE TO PROCEED", bold: true },
    { t: "p", s: `Dear ${pick(PEOPLE, s, 4)}:\n\nWe have completed our 30-day safety review of your Investigational New Drug Application (IND) for ${pick(DRUGS, s)[0]}, submitted ${fmtC(day(s, -35))}, and have concluded that you may proceed with your proposed clinical investigation, protocol ${pick(PROTOCOLS, s)}.` },
    { t: "p", s: "We remind you of your responsibilities under 21 CFR 312, including the submission of IND safety reports and annual reports. Please cite the IND number on all future correspondence." },
    { t: "p", s: `Sincerely,\n\n${pick(PEOPLE, s, 7)}\nDirector, Division of ${v >= 2 ? "Oncology 2" : "Dermatology and Dentistry"}` },
  ]];
};

T["02.01.01"] = (s, v) => {
  const [drug, form] = pick(DRUGS, s), sp = pick(SPONSORS, s);
  return [[
    { t: "h", s: sp, center: true, size: 12 },
    { t: "h", s: v % 2 ? "INVESTIGATOR'S BROCHURE" : "Investigator Brochure", center: true, size: 18 },
    { t: "h", s: `${drug} (${form})`, center: true },
    { t: "kv", rows: [["Edition", String(5 + v)], ["Release date", fmtC(day(s, -90))], ["Replaces", `Edition ${4 + v}`]] },
    { t: "p", s: "CONFIDENTIAL — This document contains confidential information belonging to the sponsor. It is provided to investigators and ethics committees for the purpose of conducting clinical studies." },
    { t: "break" },
    { t: "h", s: "1. SUMMARY", size: 12 },
    { t: "p", s: `${drug} is a selective small-molecule inhibitor under development for inflammatory and oncologic indications. Nonclinical studies in rodents and dogs established a no-observed-adverse-effect level of 30 mg/kg/day. ${3 + s} clinical studies have enrolled ${180 + s * 40} subjects; the most frequent adverse reactions were nausea, headache and transient elevation of liver transaminases.` },
    { t: "h", s: "2. PHYSICAL, CHEMICAL AND PHARMACEUTICAL PROPERTIES", size: 12 },
    { t: "p", s: "Molecular formula C21H24N6O2; molecular weight 392.5 g/mol. Store at 15–25 °C, protect from moisture." },
    { t: "h", s: "5. EFFECTS IN HUMANS", size: 12 },
    { t: "p", s: "5.1 Pharmacokinetics: Tmax 1.5–2 h; terminal half-life approximately 14 h, supporting once-daily dosing. 5.2 Safety: no dose-limiting toxicities up to 200 mg. Reference Safety Information is provided in Section 7." },
  ]];
};

T["05.02.01"] = (s, v) => {
  const [drug] = pick(DRUGS, s);
  return [[
    { t: "h", s: v % 2 ? "Investigator's Brochure Acknowledgement" : "ACKNOWLEDGEMENT OF RECEIPT OF INVESTIGATOR'S BROCHURE", center: true, size: 12 },
    { t: "p", s: `I acknowledge that I have received and read the Investigator's Brochure for ${drug}, Edition ${5 + v}, dated ${fmtC(day(s, -90))}, including the Reference Safety Information, and that I will make it available to the sub-investigators and staff at my site and to the IRB.` },
    { t: "kv", rows: [["Protocol", pick(PROTOCOLS, s)], ["Site", `${pick(SITES, s).no} — ${pick(SITES, s).name}`]] },
    { t: "sig", rows: [`Investigator — ${pick(PEOPLE, s)}`, `Date — ${fmtB(day(s, -70))}`] },
  ]];
};

T["05.02.02"] = (s, v) => [[
  { t: "h", s: v % 2 ? "INVESTIGATOR SIGNATURE PAGE" : "Protocol Signature Page — Investigator Agreement", center: true, size: 12 },
  { t: "kv", rows: [["Protocol", pick(PROTOCOLS, s)], ["Title", pick(TITLES, s)], ["Version / date", `Version ${2 + (v % 2)}.0, ${fmtB(day(s, -30))}`]] },
  { t: "p", s: "I have read this protocol and agree to conduct the study as outlined in the protocol and in accordance with ICH Good Clinical Practice, the Declaration of Helsinki and all applicable regulatory requirements. I will not implement any deviation from or change to the protocol without agreement from the sponsor and prior review by the IRB/IEC, except where necessary to eliminate an immediate hazard to subjects." },
  { t: "sig", rows: [`Principal Investigator (print): ${pick(PEOPLE, s)}`, "Signature", `Date: ${fmtB(day(s, -10))}`, `Site: ${pick(SITES, s).name}`] },
]];

T["06.02.04"] = (s, v) => {
  const [drug, form] = pick(DRUGS, s);
  return [[
    { t: "h", s: "CERTIFICATE OF ANALYSIS", center: true },
    { t: "kv", rows: [["Product", `${drug} ${form}`], ["Batch / lot", `L24${300 + s}`], ["Manufacture date", fmtB(day(s, -120))], ["Retest / expiry", fmtB(day(s, 500))], ["Specification", `SPEC-${drug}-FP-0${2 + v}`]] },
    { t: "table", head: ["Test", "Method", "Acceptance criteria", "Result"], rows: [["Appearance", "Visual", "White, round, film-coated", "Conforms"], ["Identification (HPLC)", "TM-101", "Retention time matches reference", "Conforms"], ["Assay", "TM-102", "95.0–105.0 % of label claim", `${(98.4 + v * 0.5).toFixed(1)} %`], ["Related substances", "TM-103", "Total ≤ 1.0 %", "0.3 %"], ["Dissolution", "USP <711>", "Q = 80 % at 30 min", "94 %"], ["Water content", "KF", "≤ 3.0 %", "1.2 %"]] },
    { t: "p", s: "Conclusion: the batch complies with the specification." },
    { t: "sig", rows: [`Quality Control — ${pick(STAFF, s, 4)}`, `Qualified Person / QA release — ${pick(PEOPLE, s, 2)}`] },
  ]];
};

T["02.02.06"] = (s, v) => {
  const cond = ["plaque psoriasis", "multiple myeloma", "advanced cancer", "type 2 diabetes"][s % 4];
  return [[
    { t: "h", s: v % 2 ? "VOLUNTEERS NEEDED FOR A RESEARCH STUDY" : `Do you have ${cond}?`, center: true, size: 18 },
    { t: "p", s: `Researchers at ${pick(SITES, s).name} are looking for adults aged 18 to 75 with ${cond} to take part in a research study of an investigational medication.`, size: 12 },
    { t: "p", s: "You may be able to take part if you:\n• are 18 to 75 years old\n• have been diagnosed with " + cond + "\n• are not currently taking part in another research study", size: 12 },
    { t: "p", s: "Study-related visits, tests and study medication are provided at no cost. You may be compensated for your time and travel.", size: 12 },
    { t: "p", s: `To learn more, call the study team at (312) 555-0${140 + s} or e-mail research@${pick(SITES, s).name.split(" ")[0].toLowerCase()}.org`, bold: true, size: 12 },
    { t: "p", s: `IRB approved ${fmtB(day(s, 10))}`, size: 8 },
  ]];
};

T["08.02.02"] = (s, v) => [[
  { t: "h", s: v % 2 ? "Sample Shipment Manifest" : "SPECIMEN SHIPMENT REQUISITION AND MANIFEST", center: true, size: 12 },
  { t: "kv", rows: [["From", `Site ${pick(SITES, s).no} — ${pick(SITES, s).name}`], ["To", `${pick(LABS, s)}, Specimen Receiving`], ["Shipment date", fmtB(day(s, 130))], ["Condition", v >= 2 ? "Frozen, dry ice (UN1845, 6 kg)" : "Ambient"], ["Air waybill", String(7700000000 + s * 3331)]] },
  { t: "table", head: ["Subject", "Visit", "Sample type", "Tube ID", "Collected"], rows: [0, 1, 2, 3, 4, 5].map((i) => [`${pick(SITES, s).no}-00${i + 1}`, ["Screening", "Week 4", "Week 12"][i % 3], ["Serum", "Plasma (EDTA)", "Whole blood"][i % 3], `T${520000 + s * 100 + i}`, fmtB(day(s, 125 + i))]) },
  { t: "sig", rows: [`Packed by: ${pick(STAFF, s)}`, "Received by (lab)"] },
]];

T["05.01.01"] = (s, v) => {
  const site = pick(SITES, s);
  return [[
    { t: "h", s: v % 2 ? "Site Contact Information" : "SITE CONTACT LIST", center: true },
    { t: "kv", rows: [["Protocol", pick(PROTOCOLS, s)], ["Site", `${site.no} — ${site.name}, ${site.city}`], ["Last updated", fmtB(day(s, 15))]] },
    { t: "table", head: ["Role", "Name", "Phone", "E-mail"], rows: [["Principal Investigator", pick(PEOPLE, s), "(312) 555-0101", "pi.office@example.org"], ["Sub-Investigator", pick(PEOPLE, s, 1), "(312) 555-0102", "subi@example.org"], ["Study Coordinator", pick(STAFF, s), "(312) 555-0110", "coordinator@example.org"], ["Pharmacist", pick(STAFF, s, 3), "(312) 555-0120", "pharmacy@example.org"], ["Shipping address (IP)", "Investigational Pharmacy, Room 114", "", ""], ["Emergency (24 h)", "Hospital switchboard", "(312) 555-0000", ""]] },
  ]];
};

// Other-language variants (protocol §3.3): reported separately.
const FOREIGN = [
  ["04.01.02", "de", [
    { t: "h", s: "Ethikkommission der Landesärztekammer", size: 12 }, { t: "rule" },
    { t: "p", s: "Zustimmende Bewertung des Antrags auf Durchführung einer klinischen Prüfung" , bold: true },
    { t: "p", s: "Prüfplan-Nr. HLV-204-201, Version 2.0. Titel: Eine randomisierte, doppelblinde Phase-2-Studie zu HLV-204 bei Erwachsenen mit mittelschwerer bis schwerer Psoriasis." },
    { t: "p", s: "Die Ethikkommission hat den Antrag in ihrer Sitzung vom 14. Oktober 2025 beraten und bewertet die klinische Prüfung zustimmend. Die Bewertung umfasst den Prüfplan, die Patienteninformation und Einwilligungserklärung (Version 1.1) sowie die Prüferinformation." },
    { t: "p", s: "Mit freundlichen Grüßen\n\nProf. Dr. med. K. Weber, Vorsitzender" }]],
  ["05.01.02", "fr", [
    { t: "h", s: "ACCORD DE CONFIDENTIALITÉ", center: true },
    { t: "p", s: "Entre Corvia Biopharma Ltd. (« le Divulgateur ») et le Centre Hospitalier Universitaire de Lyon (« le Destinataire »), relatif à l'évaluation de la participation du Destinataire à un essai clinique du produit CRV-118." },
    { t: "p", s: "1. Le Destinataire s'engage à n'utiliser les Informations Confidentielles qu'aux seules fins de l'évaluation et à ne pas les divulguer à des tiers." },
    { t: "p", s: "2. Le présent accord prend effet à la date de signature et demeure en vigueur pendant cinq (5) ans." },
    { t: "sig", rows: ["Pour le Divulgateur", "Pour le Destinataire — Investigateur principal"] }]],
  ["05.04.03", "es", [
    { t: "h", s: "INFORME DE VISITA DE MONITORIZACIÓN", center: true },
    { t: "kv", rows: [["Protocolo", "AUR-560-203"], ["Centro", "Hospital Universitario La Paz, Madrid"], ["Fecha de la visita", "12-feb-2026"], ["Monitor", "Lucía Martín"]] },
    { t: "p", s: "1. Se verificaron los datos fuente de los sujetos 305-001 a 305-004; se abrieron tres consultas." },
    { t: "p", s: "2. Se revisaron los consentimientos informados: versión correcta, firmados y fechados antes de cualquier procedimiento." },
    { t: "p", s: "3. Contabilidad del producto en investigación conciliada; registros de temperatura revisados sin desviaciones." },
    { t: "sig", rows: ["Monitor", "Investigador principal"] }]],
  ["05.02.04;05.02.05;05.02.06;01.02.02", "de", [
    { t: "h", s: "Lebenslauf", center: true },
    { t: "kv", rows: [["Name", "Dr. med. Julia Hartmann"], ["Position", "Oberärztin, Klinik für Dermatologie, Universitätsklinikum Freiburg"], ["Approbation", "2009"]] },
    { t: "h", s: "Ausbildung", size: 12 },
    { t: "p", s: "2002–2008 Studium der Humanmedizin, Universität Heidelberg; 2010 Promotion; 2015 Fachärztin für Dermatologie." },
    { t: "h", s: "Erfahrung in klinischen Prüfungen", size: 12 },
    { t: "p", s: "Prüferin bzw. Hauptprüferin in 14 klinischen Prüfungen der Phasen II–III; GCP-Schulung zuletzt am 03.03.2025." }]],
  ["06.04.01", "fr", [
    { t: "h", s: "RELEVÉ DES TEMPÉRATURES — STOCKAGE DU MÉDICAMENT EXPÉRIMENTAL", center: true, size: 12 },
    { t: "kv", rows: [["Lieu", "Pharmacie à usage intérieur, réfrigérateur R-2"], ["Plage requise", "2–8 °C"]] },
    { t: "table", head: ["Date", "Heure", "Actuelle °C", "Min °C", "Max °C", "Initiales"], rows: [1, 2, 3, 4, 5, 6].map((i) => [`0${i}/03/2026`, "09:00", (4 + i * 0.2).toFixed(1), "3.1", "6.9", "CL"]) }]],
];

const rows = [];
const q = (x) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
for (const [labels, gen] of Object.entries(T)) {
  for (let v = 0; v < 4; v++) {
    const seed = v * 3 + labels.length;
    const [blocks, opts] = gen(seed, v);
    const bytes = await render(blocks, opts);
    const file = `synthetic/${labels.split(";")[0]}_${v + 1}.pdf`;
    fs.writeFileSync(path.join(corpus, file), bytes);
    rows.push([file, createHash("sha256").update(bytes).digest("hex"), labels, "standard", "synthetic (rule-based template, scripts/ai-eval/synthetic.mjs)"]);
  }
}
for (const [i, [labels, lang, blocks]] of FOREIGN.entries()) {
  const bytes = await render(blocks);
  const file = `synthetic/${labels.split(";")[0]}_${lang}_${i + 1}.pdf`;
  fs.writeFileSync(path.join(corpus, file), bytes);
  rows.push([file, createHash("sha256").update(bytes).digest("hex"), labels, "other_language", `synthetic (rule-based, ${lang})`]);
}
fs.writeFileSync(path.join(corpus, "synthetic.manifest.csv"), ["file,sha256,labels,variant,source", ...rows.map((r) => r.map(q).join(","))].join("\n") + "\n");
console.log(`${rows.length} synthetic documents across ${Object.keys(T).length} types (+${FOREIGN.length} other-language)`);
