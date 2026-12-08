// Seeds a fictional demo study on DEV for marketing screenshots (public/trial360.html). DEV ONLY.
// Sponsor "Northwind Biotherapeutics" and study NWB-301 are invented; all people use @example.test addresses.
// Re-running reuses the org and study and only resets the demo user's password.
// Usage: node scripts/seed-marketing-demo.mjs   → prints the sign-in email and password for localhost:3100
import { randomUUID, createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("refusing to run: not the DEV project");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

const ORG_NAME = "Northwind Biotherapeutics (demo)";
const STUDY = "NWB-301";
const EMAIL = "demo.lead@example.test";
const password = `Demo-${randomUUID().slice(0, 12)}`;

// --- org, user, study ---------------------------------------------------------------------------
let org = must(await svc.from("organizations").select("id").eq("name", ORG_NAME).maybeSingle(), "find org");
const fresh = !org;
if (!org) org = must(await svc.from("organizations").insert([{ name: ORG_NAME, type: "Sponsor", code: "NWB" }]).select("id").single(), "org");

const { data: list } = await svc.auth.admin.listUsers({ perPage: 1000 });
let user = list.users.find((u) => u.email === EMAIL);
if (user) must(await svc.auth.admin.updateUserById(user.id, { password }), "reset password");
else {
  user = must(await svc.auth.admin.createUser({ email: EMAIL, password, email_confirm: true }), "user").user;
  must(await svc.from("user_roles").insert([{ user_id: user.id, org_id: org.id, role: "System Administrator", email: EMAIL,
    full_name: "Alex Morgan", display_name: "Alex Morgan", is_active: true }]), "role");
}

// Deterministic spread so the screens look lived-in: mostly Final, some in review, a few gaps.
let seed = 7;
const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

if (fresh) await seedTmf();
await seedSite();
await seedParticipant();
console.log(`TMF360   http://localhost:3100/platform        ${EMAIL} / ${password}`);

async function seedTmf() {
const study = must(await svc.from("studies").insert([{ org_id: org.id, user_id: user.id, study_id: STUDY, status: "Startup",
  protocol: "A Phase III, Randomised, Double-Blind Study of NWB-117 in Moderate-to-Severe Plaque Psoriasis",
  phase: "Phase III", sponsor: "Northwind Biotherapeutics", product_name: "NWB-117" }]).select("id").single(), "study");

// Seed the TMF plan as the user would (the function checks the caller's role).
const userDb = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
must(await userDb.auth.signInWithPassword({ email: EMAIL, password }), "sign in");
must(await userDb.rpc("seed_study_tmf_config", { p_study_code: STUDY }), "seed tmf config");

// --- countries and sites ------------------------------------------------------------------------
const SITES = [
  ["US", [["101", "Boston, MA"], ["102", "Chicago, IL"], ["103", "Houston, TX"], ["104", "San Diego, CA"]]],
  ["DE", [["201", "Berlin"], ["202", "Hamburg"], ["203", "Munich"]]],
  ["GB", [["301", "Leeds"], ["302", "Bristol"]]],
];
const sites = [];
for (const [code, list] of SITES) {
  const countryId = must(await svc.from("study_countries").insert([{ org_id: org.id, study_id: study.id, country_code: code }]).select("id").single(), "country").id;
  for (const [num, city] of list) {
    const party = must(await svc.from("parties").insert([{ org_id: org.id, party_type: "site", name: `${city} investigator site` }]).select("id").single(), "party");
    const id = must(await svc.from("study_sites").insert([{ org_id: org.id, study_id: study.id, study_country_id: countryId, site_number: num,
      site_party_id: party.id, display_name: `Site ${num} · ${city}`, status: "ongoing" }]).select("id").single(), "site").id;
    sites.push({ id, num, countryId });
  }
}

// --- documents and expected artifacts -----------------------------------------------------------
const arts = must(await svc.from("tmf_config").select("artifact_num, artifact_name, zone_num, taxonomy_artifact_id")
  .eq("study_id", STUDY).eq("type", "artifact").eq("is_enabled", true).order("artifact_num"), "artifacts");
const tax = must(await svc.from("taxonomy_artifacts").select("id, investigator_doc").in("id", arts.map((a) => a.taxonomy_artifact_id).filter(Boolean)), "taxonomy");
const isSiteDoc = new Set(tax.filter((t) => t.investigator_doc).map((t) => t.id));
const trialArts = arts.filter((a) => !isSiteDoc.has(a.taxonomy_artifact_id) && ["01", "02", "03", "08", "10", "11"].includes(String(a.zone_num).padStart(2, "0")));
const siteArts = arts.filter((a) => isSiteDoc.has(a.taxonomy_artifact_id));

const docs = [], plc = [];
const doc = (a, site, version, state) => {
  const title = `${a.artifact_name}${site ? ` – Site ${site.num}` : ""}${version ? ` v${version}` : ""}`;
  const hasFile = state !== "incomplete";
  return { org_id: org.id, user_id: user.id, study_id: STUDY, artifact_num: a.artifact_num, artifact_name: a.artifact_name,
    custom_file_name: title, status: state === "final" ? "Approved" : "Draft",
    approved_at: state === "final" ? daysAgo(Math.floor(rnd() * 240) + 5) : null, approved_by: state === "final" ? EMAIL : null,
    file_path: hasFile ? `demo/${STUDY}/${createHash("sha1").update(title).digest("hex")}.pdf` : null,
    file_hash: hasFile ? createHash("sha256").update(title + STUDY).digest("hex") : null,
    file_name: hasFile ? `${title.replace(/[^\w.-]+/g, "_")}.pdf` : null, file_type: hasFile ? "application/pdf" : null,
    study_site_id: site?.id ?? null, study_country_id: site?.countryId ?? null };
};
const pick = () => { const r = rnd(); return r < 0.84 ? "final" : r < 0.94 ? "draft" : "incomplete"; };
for (const a of trialArts.slice(0, 70)) docs.push(doc(a, null, rnd() < 0.3 ? "2.0" : "1.0", pick()));
for (const s of sites) for (const a of siteArts.slice(0, 22)) docs.push(doc(a, s, null, pick()));
for (const a of trialArts.slice(70, 82)) plc.push({ org_id: org.id, study_id: study.id, artifact_num: a.artifact_num, artifact_name: a.artifact_name,
  level: "study", title: a.artifact_name, due_date: rnd() < 0.4 ? daysAgo(-30).slice(0, 10) : daysAgo(20).slice(0, 10), responsible_dept: "Clinical Operations" });
for (const s of sites) for (const a of siteArts.slice(22, 25)) plc.push({ org_id: org.id, study_id: study.id, artifact_num: a.artifact_num, artifact_name: a.artifact_name,
  level: "site", study_site_id: s.id, study_country_id: s.countryId, title: `${a.artifact_name} – Site ${s.num}`,
  due_date: rnd() < 0.5 ? daysAgo(-45).slice(0, 10) : daysAgo(10).slice(0, 10), responsible_dept: "Site Management" });

for (let i = 0; i < docs.length; i += 300) must(await svc.from("documents").insert(docs.slice(i, i + 300)), "documents");
for (let i = 0; i < plc.length; i += 300) must(await svc.from("placeholders").insert(plc.slice(i, i + 300)), "placeholders");

console.log(`Seeded ${STUDY}: ${sites.length} sites, ${docs.length} documents, ${plc.length} expected artifacts.`);
}

// --- Site360: one investigator site with its own ISF (separate Site org and study row; never TMF360 tables) -----
async function upsertUser(email, pw) {
  const { data } = await svc.auth.admin.listUsers({ perPage: 1000 });
  const u = data.users.find((x) => x.email === email);
  if (u) { must(await svc.auth.admin.updateUserById(u.id, { password: pw }), "reset " + email); return u; }
  return must(await svc.auth.admin.createUser({ email, password: pw, email_confirm: true }), "user " + email).user;
}

async function seedSite() {
  const SITE_ORG = "Boston Dermatology Research (demo)";
  const SITE_EMAIL = "site.coordinator@example.test";
  const pw = `Demo-${randomUUID().slice(0, 12)}`;
  let siteOrg = must(await svc.from("organizations").select("id").eq("name", SITE_ORG).maybeSingle(), "find site org");
  const u = await upsertUser(SITE_EMAIL, pw);
  if (!siteOrg) {
    siteOrg = must(await svc.from("organizations").insert([{ name: SITE_ORG, type: "Site", code: "BDR", created_by: u.id }]).select("id").single(), "site org");
    must(await svc.from("user_roles").insert([{ user_id: u.id, org_id: siteOrg.id, role: "Site Coordinator", email: SITE_EMAIL,
      full_name: "Jamie Rivera", display_name: "Jamie Rivera", is_active: true }]), "site role");
    const siteStudy = must(await svc.from("studies").insert([{ org_id: siteOrg.id, user_id: u.id, study_id: STUDY, status: "Startup",
      protocol: "A Phase III, Randomised, Double-Blind Study of NWB-117 in Moderate-to-Severe Plaque Psoriasis",
      phase: "Phase III", sponsor: "Northwind Biotherapeutics" }]).select("id").single(), "site study");
    const site = must(await svc.from("sites").insert([{ org_id: siteOrg.id, site_name: "Boston Dermatology Research", site_code: "101",
      country: "United States", city: "Boston, MA", pi_name: "Dr. Morgan Hale", pi_email: "pi@example.test", status: "Active",
      activation_date: daysAgo(150).slice(0, 10), created_by: u.id }]).select("id").single(), "site");
    must(await svc.from("site_studies").insert([{ site_id: site.id, study_id: siteStudy.id, org_id: siteOrg.id, status: "Active",
      activation_date: daysAgo(150).slice(0, 10), created_by: u.id }]), "site study link");
    must(await svc.from("site_members").insert([{ site_id: site.id, user_id: u.id, org_id: siteOrg.id, role: "Site Coordinator",
      is_active: true, full_name: "Jamie Rivera", email: SITE_EMAIL }]), "site member");
    must(await svc.from("isf_config").insert([{ site_id: site.id, org_id: siteOrg.id, study_id: siteStudy.id,
      isf_name: "NWB-301 Investigator Site File", pi_name: "Dr. Morgan Hale", irb_number: "IRB-2026-0417", effective_date: daysAgo(150).slice(0, 10) }]), "isf config");

    // The ISF follows the CDISC ISF Reference Model (docs/isf/plan.md): start the study's ISF Index (one placeholder per
    // subartifact) and file demo records to its placeholders, leaving gaps so the ISF health has something to show.
    const rm = JSON.parse((await import("node:fs")).readFileSync("docs/isf/data/isf-rm-v1.0.json", "utf8"));
    const index = must(await svc.from("isf_indexes").insert([{ org_id: siteOrg.id, site_id: site.id, study_id: siteStudy.id, rm_version: rm.version,
      started_by: u.id, started_by_email: SITE_EMAIL }]).select("id").single(), "isf index").data;
    const artifactOf = new Map(rm.artifacts.map((a) => [a.code, a]));
    const items = must(await svc.from("isf_index_items").insert(rm.subartifacts.map((s) => {
      const a = artifactOf.get(s.artifact_code);
      return { index_id: index.id, org_id: siteOrg.id, site_id: site.id, study_id: siteStudy.id, rm_version: rm.version, subartifact_code: s.code,
        artifact_code: s.artifact_code, section_code: a.section_code, zone_code: a.zone_code, inclusion: s.inclusion, updated_by_email: SITE_EMAIL };
    })).select("id, subartifact_code, artifact_code, section_code, zone_code, inclusion"), "isf index items").data;
    // Same default restricted sections as isf_start_index (ISF Phase 5): signed consent and unblinding records.
    must(await svc.from("isf_restricted_sections").insert(["ISF_03.02", "ISF_13.04"].map((code) => ({ index_id: index.id, org_id: siteOrg.id,
      site_id: site.id, study_id: siteStudy.id, section_code: code, allowed_roles: ["Investigator", "PI", "Site Coordinator"], updated_by_email: "system default" }))), "isf restricted sections");
    const docs = [];
    let n = 0;
    for (const i of items) {
      if (i.inclusion !== "Core" ? rnd() < 0.8 : rnd() < 0.3) continue;   // most Core filed, few Recommended: realistic gaps
      const approved = rnd() < 0.82;
      const name = rm.subartifacts.find((s) => s.code === i.subartifact_code).name;
      const received = Math.floor(rnd() * 140) + 12;
      n++;
      docs.push({ org_id: siteOrg.id, site_id: site.id, study_id: siteStudy.id, title: name, doc_number: `ISF-101-${String(n).padStart(4, "0")}`,
        zone: i.zone_code, section: i.section_code, artifact_num: i.artifact_code, artifact_name: artifactOf.get(i.artifact_code).name,
        index_item_id: i.id, subartifact_code: i.subartifact_code, version: "1", version_no: 1, received_date: daysAgo(received).slice(0, 10),
        created_at: daysAgo(received - 1 - Math.floor(rnd() * 3)),   // demo only (service role): filed 1-3 days after receipt
        status: approved ? "Approved" : "Draft", uploaded_by: u.id, uploaded_by_email: SITE_EMAIL, owner: "Jamie Rivera",
        approved_by: approved ? u.id : null, approved_by_email: approved ? SITE_EMAIL : null, approved_at: approved ? daysAgo(Math.floor(rnd() * 120) + 3) : null,
        file_name: `${name.replace(/[^\w.-]+/g, "_")}.pdf`, effective_date: daysAgo(Math.floor(rnd() * 140) + 10).slice(0, 10) });
    }
    must(await svc.from("isf_documents").insert(docs), "isf documents");
    console.log(`Seeded Site360 site 101 with an ISF Index (${items.length} placeholders) and ${docs.length} ISF records.`);
  }
  console.log(`Site360  http://localhost:3100/site360/login ${SITE_EMAIL} / ${pw}`);
}

// --- Participant360: one enrolled participant in the sponsor study --------------------------------
async function seedParticipant() {
  const P_EMAIL = "participant.demo@example.test";
  const pw = `Demo-${randomUUID().slice(0, 12)}`;
  await upsertUser(P_EMAIL, pw);
  const existing = must(await svc.from("participants").select("id").eq("email", P_EMAIL).maybeSingle(), "find participant");
  if (!existing) {
    const study = must(await svc.from("studies").select("id").eq("org_id", org.id).eq("study_id", STUDY).single(), "study");
    const p = must(await svc.from("participants").insert([{ org_id: org.id, study_id: study.id, participant_code: "NWB-301-101-014",
      full_name: "Sam Taylor", email: P_EMAIL, status: "Active", language_preference: "en", enrolled_at: daysAgo(36) }]).select("id").single(), "participant");
    const acts = [];
    for (let d = 35; d >= 1; d--) acts.push({ participant_id: p.id, study_id: study.id, activity_type: "diary", status: d > 1 && rnd() < 0.9 ? "completed" : d > 1 ? "missed" : "due",
      window_start: daysAgo(d), window_end: daysAgo(d - 1), completed_at: d > 1 ? daysAgo(d - 0.4) : null });
    for (const [d, s] of [[28, "completed"], [14, "completed"], [0, "due"]]) acts.push({ participant_id: p.id, study_id: study.id, activity_type: "questionnaire", status: s,
      window_start: daysAgo(d), window_end: daysAgo(d - 3), completed_at: s === "completed" ? daysAgo(d - 1) : null });
    for (const [d, s] of [[30, "completed"], [-6, "scheduled"], [-34, "scheduled"]]) acts.push({ participant_id: p.id, study_id: study.id, activity_type: "visit", status: s,
      window_start: daysAgo(d), window_end: daysAgo(d - 1), completed_at: s === "completed" ? daysAgo(d) : null });
    must(await svc.from("participant_activities").insert(acts), "activities");
    console.log(`Seeded participant with ${acts.length} activities.`);
  }
  console.log(`Patient  http://localhost:3100/participant360/login ${P_EMAIL} / ${pw}`);
}
