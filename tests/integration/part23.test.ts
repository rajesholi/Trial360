// Part 23: document IDs (IDX-05), title patterns (IDX-06), Document Template Center (STG-06), derived files (DI-04)
// and the training environment (PLT-05). The OCR model call is stubbed (setModelRunner): no API credits are spent.
import { createHash } from "node:crypto";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as rules from "@/app/api/v1/field-rules/route";
import * as templates from "@/app/api/v1/templates/route";
import * as template from "@/app/api/v1/templates/[templateId]/route";
import * as templateDownload from "@/app/api/v1/templates/[templateId]/download/route";
import * as fromTemplate from "@/app/api/v1/studies/[studyId]/intake/from-template/route";
import * as renditions from "@/app/api/v1/documents/[documentId]/renditions/route";
import * as renditionDownload from "@/app/api/v1/documents/[documentId]/renditions/[renditionId]/route";
import * as userTraining from "@/app/api/v1/users/[userId]/training/route";
import * as studyTraining from "@/app/api/v1/studies/[studyId]/training/route";
import * as me from "@/app/api/v1/me/route";
import { setModelRunner, type ModelCall } from "@/lib/api/ai";
import { portfolio } from "@/lib/api/portfolio";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, cra: TestUser, outsider: TestUser;
let study: { id: string; code: string };
let trainingStudy: { id: string; code: string };
let artifact: string, artifactName: string;
const paths: string[] = [];
const extraStudies: string[] = [];
let ocrCalls = 0;

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

async function store(path: string, bytes: Uint8Array, type: string) {
  const { error } = await admin().storage.from("Documents").upload(path, bytes, { contentType: type, upsert: true });
  if (error) throw error;
  paths.push(path);
}

/** A document row with a stored file, as filing would leave it. */
async function docWithFile(name: string, bytes: Uint8Array, type: string) {
  const hash = sha(bytes);
  const path = `${org}/${study.code}/${hash}.${name.split(".").pop()}`;
  await store(path, bytes, type);
  const { data, error } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, artifact_num: artifact,
    artifact_name: artifactName, status: "Draft", file_path: path, file_name: name, file_type: type, file_hash: hash }]).select("id, document_number").single();
  if (error) throw error;
  return data as { id: string; document_number: string };
}

async function docx(title: string): Promise<Uint8Array> {
  const z = new JSZip();
  z.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
  z.file("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>');
  z.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Delegation log</w:t></w:r></w:p></w:body></w:document>');
  z.file("docProps/core.xml", `<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title></cp:coreProperties>`);
  return z.generateAsync({ type: "uint8array" });
}

beforeAll(async () => {
  org = await fx.org("p23");
  lead = await fx.user("p23-lead", { orgId: org, role: "TMF Lead" });
  cra = await fx.user("p23-cra", { orgId: org, role: "CRA" });
  outsider = await fx.user("p23-out", { orgId: await fx.org("p23-b"), role: "System Administrator" });
  study = await fx.study(org, "P23");
  trainingStudy = await fx.study(org, "P23T");
  await fx.member(org, study.code, cra, "CRA");
  await fx.member(org, trainingStudy.code, cra, "CRA");
  const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: study.code });
  if (error) throw error;
  const { data } = await admin().from("tmf_config").select("artifact_num, artifact_name").eq("study_id", study.code).eq("type", "artifact").eq("is_enabled", true).order("artifact_num").limit(1).single();
  artifact = data!.artifact_num;
  artifactName = data!.artifact_name;
  setModelRunner(async <T,>(c: ModelCall<T>) => {
    ocrCalls++;
    expect(c.instructions).toMatch(/Transcribe/);
    return { model: "claude-test-ocr", output: { pages: [{ page: 1, text: "Monitoring visit report quokka" }] } as T };
  });
});

afterAll(async () => {
  setModelRunner(null);
  const a = admin();
  await a.from("document_renditions").delete().eq("org_id", org);
  await a.from("document_text_pages").delete().eq("org_id", org);
  await a.from("document_text").delete().eq("org_id", org);
  await a.from("intake_items").delete().eq("org_id", org);
  await a.from("document_file_versions").delete().eq("org_id", org);
  await a.from("documents").delete().eq("org_id", org);
  await a.from("document_templates").delete().eq("org_id", org);
  await a.from("artifact_field_rules").delete().eq("org_id", org);
  await a.from("ai_settings").delete().eq("org_id", org);
  if (extraStudies.length) await a.from("studies").delete().in("id", extraStudies);
  const { data: derived } = await a.storage.from("Documents").list(`${org}/${study.code}/derived`);
  for (const f of derived ?? []) paths.push(`${org}/${study.code}/derived/${f.name}`);
  const { data: copies } = await a.storage.from("Documents").list(`${org}/${study.code}`);
  for (const f of copies ?? []) if (f.id) paths.push(`${org}/${study.code}/${f.name}`);
  if (paths.length) await a.storage.from("Documents").remove(paths);
  await fx.cleanup();
});

describe("document IDs (IDX-05)", () => {
  const sponsor = () => `test${fx.runId}p23`.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase();

  it("every new document gets sponsor-study-site-artifact-sequence", async () => {
    const a = await docWithFile("one.pdf", new TextEncoder().encode(`%PDF-1.4 one ${fx.runId}`), "application/pdf");
    const b = await docWithFile("two.pdf", new TextEncoder().encode(`%PDF-1.4 two ${fx.runId}`), "application/pdf");
    expect(a.document_number).toBe(`${sponsor()}-${study.code}-TMF-${artifact}-0001`);
    expect(b.document_number).toBe(`${sponsor()}-${study.code}-TMF-${artifact}-0002`);
  });

  it("the ID never changes, not even for the server", async () => {
    const { data } = await admin().from("documents").select("id").eq("org_id", org).limit(1).single();
    const user = await lead.db.from("documents").update({ document_number: "X-1" }).eq("id", data!.id).select();
    expect(user.error?.message ?? (user.data?.length ? "" : "no rows")).toMatch(/cannot be changed|no rows/);
    const svc = await admin().from("documents").update({ document_number: "X-1" }).eq("id", data!.id);
    expect(svc.error?.message).toMatch(/cannot be changed/);
  });

  it("the Navigator ID column shows it", async () => {
    const { data } = await lead.db.from("navigator_items").select("doc_ref").eq("org_id", org).eq("study_code", study.code).eq("kind", "document");
    expect(data!.length).toBeGreaterThan(0);
    for (const r of data!) expect(r.doc_ref).toMatch(new RegExp(`^${sponsor()}-`));
  });
});

describe("title patterns (IDX-06) and the Template Center (STG-06)", () => {
  let pdfTemplate: { id: string; row_version: number };
  let docxTemplate: { id: string };

  it("a title pattern is saved with the field rules", async () => {
    const r = await call(rules.PUT, { token: lead.token, method: "PUT", body: { artifact_num: artifact, required_fields: [], custom_fields: [],
      title_pattern: "{artifact} - {study} - v{version}", change_reason: "Consistent titles" } });
    expect(r.status).toBe(201);
    expect(r.body.title_pattern).toBe("{artifact} - {study} - v{version}");
  });

  it("administrators add templates; the server re-hashes the file", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([300, 300]);
    const bytes = await pdf.save();
    const hash = sha(bytes);
    const path = `${org}/templates/${hash}.pdf`;
    const up = await lead.db.storage.from("Documents").upload(path, bytes, { contentType: "application/pdf" });
    expect(up.error).toBeNull();
    paths.push(path);
    const body = { artifact_num: artifact, name: "Monitoring report form", version_label: "1.0", file_path: path, file_name: "monitoring.pdf",
      file_type: "application/pdf", file_size_bytes: bytes.length, file_hash: hash, change_reason: "Standard form" };
    expect((await call(templates.POST, { token: cra.token, method: "POST", body })).status).toBe(403);
    expect((await call(templates.POST, { token: lead.token, method: "POST", body: { ...body, file_hash: "a".repeat(64) } })).status).toBe(400);
    expect((await call(templates.POST, { token: lead.token, method: "POST", body: { ...body, file_name: "form.exe" } })).status).toBe(400);
    const r = await call(templates.POST, { token: lead.token, method: "POST", body });
    expect(r.status).toBe(201);
    pdfTemplate = r.body;

    const d = await docx("Original title");
    const dh = sha(d);
    const dpath = `${org}/templates/${dh}.docx`;
    await lead.db.storage.from("Documents").upload(dpath, d);
    paths.push(dpath);
    const r2 = await call(templates.POST, { token: lead.token, method: "POST", body: { ...body, name: "Delegation log", file_path: dpath, file_name: "delegation.docx",
      file_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", file_size_bytes: d.length, file_hash: dh } });
    expect(r2.status).toBe(201);
    docxTemplate = r2.body;

    const { data } = await admin().from("audit_trail").select("action").eq("org_id", org).eq("action", "document_templates.insert");
    expect(data).toHaveLength(2);
    // Everyone in the organisation can list and download templates.
    expect((await call(templates.GET, { token: cra.token })).body.data).toHaveLength(2);
    expect((await call(templateDownload.POST, { token: cra.token, method: "POST", params: { templateId: pdfTemplate.id } })).body.url).toMatch(/^https?:/);
    expect((await call(templateDownload.POST, { token: outsider.token, method: "POST", params: { templateId: pdfTemplate.id } })).status).toBe(404);
  });

  it("a template's file can't be changed", async () => {
    const { error } = await lead.db.from("document_templates").update({ file_hash: "b".repeat(64) }).eq("id", pdfTemplate.id);
    expect(error?.message).toMatch(/cannot be changed/);
  });

  it("Add from template makes a verified intake item with its own file, artifact and suggested title", async () => {
    const one = await call(fromTemplate.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { template_id: pdfTemplate.id } });
    const two = await call(fromTemplate.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { template_id: pdfTemplate.id } });
    expect(one.status).toBe(201);
    expect(two.status).toBe(201);
    for (const i of [one.body, two.body]) {
      expect(i).toMatchObject({ source: "template", template_id: pdfTemplate.id, verification_status: "verified", artifact_num: artifact,
        title: `${artifactName} - ${study.code} - v1.0`, version_label: "1.0", status: "received", created_by: cra.id });
    }
    expect(one.body.file_hash).not.toBe(two.body.file_hash);
    const { data: blob } = await admin().storage.from("Documents").download(one.body.file_path);
    const copy = await PDFDocument.load(new Uint8Array(await blob!.arrayBuffer()));
    expect(copy.getTitle()).toBe(`${artifactName} - ${study.code} - v1.0`);
    expect(copy.getKeywords()).toMatch(new RegExp(`trial360-template:${pdfTemplate.id}`));

    const w = await call(fromTemplate.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { template_id: docxTemplate.id } });
    expect(w.status).toBe(201);
    const { data: wb } = await admin().storage.from("Documents").download(w.body.file_path);
    const core = await (await JSZip.loadAsync(await wb!.arrayBuffer())).file("docProps/core.xml")!.async("string");
    expect(core).toContain(`<dc:title>${artifactName} - ${study.code} - v1.0</dc:title>`);
    expect(core).toContain("<cp:keywords>trial360-template:");
  });

  it("users can't fake a template item, and outsiders can't use the template", async () => {
    const { data } = await admin().from("intake_items").select("file_path, file_hash").eq("org_id", org).eq("source", "template").limit(1).single();
    const direct = await cra.db.from("intake_items").insert([{ study_id: study.id, file_path: data!.file_path.replace(/[0-9a-f]{64}/, "c".repeat(64)),
      file_name: "x.pdf", file_hash: "c".repeat(64), source: "template", template_id: pdfTemplate.id }]).select("source, template_id").single();
    if (!direct.error) {
      expect(direct.data).toMatchObject({ source: "upload", template_id: null });
      await admin().from("intake_items").delete().eq("file_hash", "c".repeat(64));
    }
    const other = await call(fromTemplate.POST, { token: outsider.token, method: "POST", params: { studyId: study.id }, body: { template_id: pdfTemplate.id } });
    expect(other.status).toBe(404);
  });

  it("a retired template can't be used; templates are never deleted", async () => {
    const r = await call(template.PATCH, { token: lead.token, method: "PATCH", params: { templateId: pdfTemplate.id }, body: { status: "retired", row_version: pdfTemplate.row_version, change_reason: "Superseded" } });
    expect(r.status).toBe(200);
    const use = await call(fromTemplate.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { template_id: pdfTemplate.id } });
    expect(use.status).toBe(400);
    expect(use.body.error.message).toMatch(/retired/);
    const del = await lead.db.from("document_templates").delete().eq("id", pdfTemplate.id).select();
    expect(del.error || del.data?.length === 0).toBeTruthy();
  });
});

describe("derived files (DI-04)", () => {
  let image: { id: string }, scan: { id: string }, word: { id: string };

  it("an image gets a PDF rendition; OCR is skipped when the organisation switched it off", async () => {
    await admin().from("ai_settings").insert([{ org_id: org, feature: "ocr", enabled: false, change_reason: "test" }]);
    image = await docWithFile("scan.png", PNG, "image/png");
    const r = await call(renditions.POST, { token: lead.token, method: "POST", params: { documentId: image.id } });
    expect(r.status).toBe(202);
    const list = await call(renditions.GET, { token: cra.token, params: { documentId: image.id } });
    const byKind = Object.fromEntries(list.body.data.map((x: { kind: string }) => [x.kind, x]));
    expect(byKind.pdf_rendition).toMatchObject({ status: "done", pages: 1, current: true });
    expect(byKind.ocr_text).toMatchObject({ status: "skipped" });
    expect(ocrCalls).toBe(0);
    const { data: row } = await admin().from("document_renditions").select("file_path, file_hash, source_hash").eq("document_id", image.id).eq("kind", "pdf_rendition").single();
    const { data: blob } = await admin().storage.from("Documents").download(row!.file_path);
    const bytes = new Uint8Array(await blob!.arrayBuffer());
    expect(sha(bytes)).toBe(row!.file_hash);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    // The original is untouched.
    const { data: doc } = await admin().from("documents").select("file_hash").eq("id", image.id).single();
    expect(doc!.file_hash).toBe(row!.source_hash);
  });

  it("OCR is on by default: a scan without a text layer is transcribed and becomes searchable", async () => {
    const { error: cleared } = await admin().from("ai_settings").delete().eq("org_id", org).eq("feature", "ocr");   // back to the default
    expect(cleared).toBeNull();
    const pdf = await PDFDocument.create();
    pdf.addPage([300, 300]);
    scan = await docWithFile("scanned.pdf", await pdf.save(), "application/pdf");
    await call(renditions.POST, { token: lead.token, method: "POST", params: { documentId: scan.id } });
    expect(ocrCalls).toBe(1);
    const { data: text } = await admin().from("document_text").select("status, content").eq("document_id", scan.id).single();
    expect(text).toMatchObject({ status: "ocr", content: "Monitoring visit report quokka" });
    const { data: hits } = await cra.db.rpc("search_document_text", { p_study: study.id, p_query: "quokka", p_limit: 10 });
    expect(hits.map((h: { document_id: string }) => h.document_id)).toContain(scan.id);
    const list = await call(renditions.GET, { token: lead.token, params: { documentId: scan.id } });
    expect(list.body.data[0]).toMatchObject({ kind: "ocr_text", status: "done", generator: expect.stringMatching(/claude-test-ocr ocr-v1/) });
  });

  it("Office files are recorded as unsupported (the original stays the record)", async () => {
    word = await docWithFile("letter.docx", await docx("Letter"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    await call(renditions.POST, { token: lead.token, method: "POST", params: { documentId: word.id } });
    const list = await call(renditions.GET, { token: lead.token, params: { documentId: word.id } });
    expect(list.body.data).toEqual([expect.objectContaining({ kind: "pdf_rendition", status: "unsupported" })]);
  });

  it("downloads are logged; outsiders and direct writes are refused", async () => {
    const list = await call(renditions.GET, { token: cra.token, params: { documentId: image.id } });
    const pdfRow = list.body.data.find((x: { kind: string }) => x.kind === "pdf_rendition");
    const r = await call(renditionDownload.POST, { token: cra.token, method: "POST", params: { documentId: image.id, renditionId: pdfRow.id } });
    expect(r.status).toBe(200);
    expect(r.body.file_name).toMatch(/\(PDF rendition\)\.pdf$/);
    const { data } = await admin().from("audit_trail").select("action").eq("org_id", org).eq("action", "Derived file downloaded");
    expect(data).toHaveLength(1);
    expect((await call(renditionDownload.POST, { token: outsider.token, method: "POST", params: { documentId: image.id, renditionId: pdfRow.id } })).status).toBe(404);
    expect((await call(renditions.GET, { token: outsider.token, params: { documentId: image.id } })).status).toBe(404);
    const { error } = await lead.db.from("document_renditions").insert([{ org_id: org, document_id: image.id, source_hash: "d".repeat(64), kind: "ocr_text", status: "skipped", generator: "x" }]);
    expect(error).not.toBeNull();
  });
});

describe("training environment (PLT-05)", () => {
  it("a study with documents can't switch; an empty one can, with a reason, and it's audited", async () => {
    const busy = await call(studyTraining.PUT, { token: lead.token, method: "PUT", params: { studyId: study.id }, body: { is_training: true, reason: "Practice" } });
    expect(busy.status).toBe(400);
    expect(busy.body.error.message).toMatch(/documents/);
    const ok = await call(studyTraining.PUT, { token: lead.token, method: "PUT", params: { studyId: trainingStudy.id }, body: { is_training: true, reason: "Onboarding practice" } });
    expect(ok.status).toBe(200);
    const { data: audit } = await admin().from("audit_trail").select("new_value").eq("org_id", org).eq("action", "Study environment changed");
    expect(audit![0].new_value).toBe("Training: Onboarding practice");
    const direct = await lead.db.from("studies").update({ is_training: false }).eq("id", trainingStudy.id);
    expect(direct.error?.message).toMatch(/Training study/);
    const { data: banner } = await lead.db.rpc("study_banner_state", { p_study: trainingStudy.id });
    expect(banner.training).toBe(true);
  });

  it("only an administrator sets a user to training only, never for themselves", async () => {
    expect((await call(userTraining.PUT, { token: cra.token, method: "PUT", params: { userId: lead.id }, body: { training_only: true, reason: "x training" } })).status).toBe(403);
    const self = await call(userTraining.PUT, { token: lead.token, method: "PUT", params: { userId: lead.id }, body: { training_only: true, reason: "Try myself" } });
    expect(self.status).toBe(400);
    const direct = await cra.db.from("user_roles").update({ training_only: true }).eq("user_id", cra.id).select();
    expect(direct.error?.message ?? "").toMatch(/Training only/);
    const r = await call(userTraining.PUT, { token: lead.token, method: "PUT", params: { userId: cra.id }, body: { training_only: true, reason: "New starter in training" } });
    expect(r.status).toBe(200);
    const { data: audit } = await admin().from("audit_trail").select("action, new_value").eq("org_id", org).in("action", ["User environment changed", "User role changed"]);
    expect(audit).toEqual([expect.objectContaining({ action: "User environment changed", new_value: "Training only: New starter in training" })]);
    expect((await call(me.GET, { token: cra.token })).body.training_only).toBe(true);
  });

  it("a training-only user reaches training studies only, and their new studies are training studies", async () => {
    expect((await cra.db.rpc("can_access_study_id", { p_study_id: study.id })).data).toBe(false);
    expect((await cra.db.rpc("can_access_study_id", { p_study_id: trainingStudy.id })).data).toBe(true);
    const { data: visible } = await cra.db.from("studies").select("id").eq("org_id", org);
    expect(visible!.map((s) => s.id)).toEqual([trainingStudy.id]);
    const { data: made, error } = await cra.db.from("studies").insert([{ org_id: org, study_id: `S-${fx.runId}-P23C`, status: "Startup", user_id: cra.id }]).select("id, is_training").single();
    expect(error).toBeNull();
    extraStudies.push(made!.id);
    expect(made!.is_training).toBe(true);
  });

  it("training studies are left out of the portfolio and can't host inspections", async () => {
    const p = await portfolio(lead.db, org);
    expect(p.studies.map((s) => s.id)).toContain(study.id);
    expect(p.studies.map((s) => s.id)).not.toContain(trainingStudy.id);
    const { error } = await lead.db.rpc("create_inspection_session", { p: { study_id: trainingStudy.id, inspector_name: "I", inspector_org: "Agency", purpose: "Test",
      ends_at: new Date(Date.now() + 86400000).toISOString() }, p_token_hash: "a".repeat(64), p_code_hash: "b".repeat(64) });
    expect(error?.message).toMatch(/training study/);
  });
});
