// Client demo evidence (due diligence KO-1, KO-4, KO-6) on DEV. Builds a study of EVIDENCE_DOCS Final documents spread
// over every zone of TMF RM 3.3.1, then times and checks: the full ZIP export, the signed archive package, and an EMS
// export loaded into a second organisation and accepted, comparing every field record by record.
//   EVIDENCE=1 [EVIDENCE_DOCS=150] [EVIDENCE_KB=200] npx vitest run --project evidence
// Results: docs/trust/evidence/demo-evidence-<date>.json (numbers only; no client data).
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import JSZip from "jszip";
import { validateXML } from "xmllint-wasm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as exportsRoute from "@/app/api/v1/studies/[studyId]/exports/route";
import * as archiveRoute from "@/app/api/v1/studies/[studyId]/archive-packages/route";
import * as download from "@/app/api/v1/exports/[jobId]/download/route";
import * as batches from "@/app/api/v1/studies/[studyId]/imports/route";
import * as batch from "@/app/api/v1/imports/[batchId]/route";
import * as ems from "@/app/api/v1/imports/[batchId]/ems/route";
import * as verify from "@/app/api/v1/imports/[batchId]/verify/route";
import * as dryRun from "@/app/api/v1/imports/[batchId]/dry-run/route";
import * as reconcile from "@/app/api/v1/imports/[batchId]/reconcile/route";
import * as accept from "@/app/api/v1/imports/[batchId]/accept/route";
import { validateExchange } from "@/lib/api/ems";
import { Fixtures, admin, call, type TestUser } from "../integration/fixtures";

const RUN = process.env.EVIDENCE === "1";
const N = Number(process.env.EVIDENCE_DOCS ?? 150);
const KB = Number(process.env.EVIDENCE_KB ?? 200);
const XSD = readFileSync("docs/standards/etmf-ems/TmfReferenceModelExchange.xsd", "utf8");
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const fx = new Fixtures();
const paths: string[] = [];
const evidence: Record<string, unknown> = { run_at: new Date().toISOString(), environment: "DEV", documents: N, file_kb: KB };
let orgA: string, orgB: string, leadA: TestUser, leadB: TestUser;
let studyA: { id: string; code: string }, studyB: { id: string; code: string };
type Seeded = { hash: string; artifact_num: string; title: string; version: string; effective_date: string | null; expiry_date: string | null; site: string | null; country: string | null };
const seeded: Seeded[] = [];

async function geography(org: string, study: string) {
  const a = admin();
  const { data: party } = await a.from("parties").insert([{ org_id: org, party_type: "site", name: `Evidence site ${fx.runId}` }]).select("id").single();
  const country = (await a.from("study_countries").insert([{ org_id: org, study_id: study, country_code: "DE" }]).select("id").single()).data!.id as string;
  const site = (await a.from("study_sites").insert([{ org_id: org, study_id: study, study_country_id: country, site_number: "201", site_party_id: party!.id, display_name: "Berlin", status: "ongoing" }]).select("id").single()).data!.id as string;
  return { country, site };
}

/** A PDF of about KB kilobytes whose body does not compress, so sizes and timings are realistic. */
function pdf(i: number) {
  return new TextEncoder().encode(`%PDF-1.4\n% evidence ${fx.runId} ${i}\n% ${randomBytes(Math.floor(KB * 1024 * 0.75)).toString("base64")}\n%%EOF\n`);
}

async function poll(jobId: string) {
  for (;;) {
    const { data } = await admin().from("export_jobs").select("status, error, started_at, finished_at, file_count, file_size").eq("id", jobId).single();
    if (data && (data.status === "done" || data.status === "failed")) return data;
    await new Promise((r) => setTimeout(r, 1000));
  }
}
const seconds = (j: { started_at: string; finished_at: string }) => (Date.parse(j.finished_at) - Date.parse(j.started_at)) / 1000;

/** Fix 11: downloads every part of a package, in order; the last part holds manifest.json and the records. */
async function loadParts(jobId: string): Promise<JSZip[]> {
  const { data } = await admin().from("export_jobs").select("part_count").eq("id", jobId).single();
  const out: JSZip[] = [];
  for (let part = 1; part <= (data?.part_count ?? 1); part++) {
    const dl = await call(download.POST, { token: leadA.token, method: "POST", params: { jobId }, body: { part } });
    out.push(await JSZip.loadAsync(await (await fetch(dl.body.url)).arrayBuffer()));
  }
  return out;
}

describe.skipIf(!RUN)("client demo evidence (KO-1, KO-4, KO-6)", () => {
  beforeAll(async () => {
    orgA = await fx.org("evidence-sponsor");
    orgB = await fx.org("evidence-receiver");
    leadA = await fx.user("evidence-lead-a", { orgId: orgA, role: "TMF Lead" });
    leadB = await fx.user("evidence-lead-b", { orgId: orgB, role: "TMF Lead" });
    studyA = await fx.study(orgA, "EVA");
    studyB = await fx.study(orgB, "EVB");
    for (const [u, s] of [[leadA, studyA], [leadB, studyB]] as const) {
      const { error } = await u.db.rpc("seed_study_tmf_config", { p_study_code: s.code });
      if (error) throw error;
    }
    const geoA = await geography(orgA, studyA.id);
    await geography(orgB, studyB.id);

    // Zone by zone in turn, then the next artifact within the zone, so every zone is filled.
    const { data: arts } = await admin().from("tmf_config").select("artifact_num, artifact_name").eq("study_id", studyA.code).eq("type", "artifact").eq("is_enabled", true).order("artifact_num");
    const byZone = new Map<string, { artifact_num: string; artifact_name: string }[]>();
    for (const a of arts!.filter((x) => /^\d{2}\.\d{2}\.\d{2}$/.test(x.artifact_num))) byZone.set(a.artifact_num.slice(0, 2), [...(byZone.get(a.artifact_num.slice(0, 2)) ?? []), a]);
    const zones = [...byZone.values()];
    const pool = Array.from({ length: N }, (_, i) => { const z = zones[i % zones.length]; return z[Math.floor(i / zones.length) % z.length]; });
    const t0 = Date.now();
    for (let start = 0; start < N; start += 10) {
      await Promise.all(Array.from({ length: Math.min(10, N - start) }, async (_, k) => {
        const i = start + k;
        const art = pool[i % pool.length];
        const bytes = pdf(i);
        const path = `${orgA}/${fx.runId}/evidence-${i}.pdf`;
        const up = await admin().storage.from("Documents").upload(path, bytes, { contentType: "application/pdf" });
        if (up.error) throw up.error;
        paths.push(path);
        const atSite = art.artifact_num.startsWith("05.") || art.artifact_num.startsWith("09.");
        const atCountry = !atSite && art.artifact_num.startsWith("04.");
        const row: Seeded = { hash: sha(bytes), artifact_num: art.artifact_num, title: `${art.artifact_name} ${i}`, version: i % 3 === 0 ? "2.0" : "1.0",
          effective_date: i % 2 === 0 ? `2026-0${1 + (i % 9)}-15` : null, expiry_date: i % 5 === 0 ? "2028-12-31" : null,
          site: atSite ? "201" : null, country: atSite || atCountry ? "DE" : null };
        const { error } = await admin().from("documents").insert([{ org_id: orgA, user_id: leadA.id, study_id: studyA.code, status: "Approved", approved_at: new Date().toISOString(),
          approved_by: leadA.email, artifact_num: art.artifact_num, artifact_name: art.artifact_name, custom_file_name: row.title, version: row.version,
          effective_date: row.effective_date, expiry_date: row.expiry_date, study_site_id: atSite ? geoA.site : null, study_country_id: atCountry ? geoA.country : null,
          file_path: path, file_name: `evidence-${i}.pdf`, file_type: "application/pdf", file_hash: row.hash }]);
        if (error) throw error;
        seeded.push(row);
      }));
    }
    evidence.seed_seconds = (Date.now() - t0) / 1000;
    evidence.zones_used = new Set(seeded.map((s) => s.artifact_num.slice(0, 2))).size;
    evidence.artifacts_used = new Set(seeded.map((s) => s.artifact_num)).size;
  });

  afterAll(async () => {
    const a = admin();
    for (let i = 0; i < paths.length; i += 100) await a.storage.from("Documents").remove(paths.slice(i, i + 100));
    for (const org of [orgA, orgB].filter(Boolean)) {
      const { data: jobs } = await a.from("export_jobs").select("file_path").eq("org_id", org);
      const { data: jobParts } = await a.from("export_job_parts").select("file_path").eq("org_id", org);
      const files = [...new Set([...(jobs ?? []), ...(jobParts ?? [])].map((j) => j.file_path).filter(Boolean) as string[])];
      if (files.length) await a.storage.from("exports").remove(files);
      const { data: docs } = await a.from("documents").select("file_path").eq("org_id", org);
      const more = (docs ?? []).map((d) => d.file_path).filter((p): p is string => !!p && !paths.includes(p));
      for (let i = 0; i < more.length; i += 100) await a.storage.from("Documents").remove(more.slice(i, i + 100));
    }
    await fx.cleanup();
    if (RUN) {
      mkdirSync("docs/trust/evidence", { recursive: true });
      const out = `docs/trust/evidence/demo-evidence-${new Date().toISOString().slice(0, 10)}.json`;
      writeFileSync(out, JSON.stringify(evidence, null, 2) + "\n");
      console.log(`Evidence written to ${out}`);
    }
  });

  it("KO-1: the study runs on TMF RM 3.3.1 and the export folders follow its numbering", async () => {
    const { data: s } = await admin().from("studies").select("taxonomy_version_id").eq("id", studyA.id).single();
    const { data: v } = await admin().from("taxonomy_versions").select("model, version").eq("id", s!.taxonomy_version_id).single();
    const count = async (t: string) => (await admin().from(t).select("*", { count: "exact", head: true }).eq("version_id", s!.taxonomy_version_id)).count;
    const ko1 = { model: v!.model, version: v!.version, zones: await count("taxonomy_zones"), sections: await count("taxonomy_sections"),
      artifacts: await count("taxonomy_artifacts"), zones_in_demo_study: evidence.zones_used, artifacts_in_demo_study: evidence.artifacts_used };
    evidence.ko1 = ko1;
    expect(v!.version).toBe("3.3.1");
    expect(ko1.zones).toBe(11);
  });

  it("KO-4: full ZIP export of every Final document, timed and byte-checked", async () => {
    const t0 = Date.now();
    const r = await call(exportsRoute.POST, { token: leadA.token, method: "POST", params: { studyId: studyA.id }, body: { scope: "final" } });
    expect(r.status).toBe(202);
    const job = await poll(r.body.id);
    expect(job.status, job.error ?? "").toBe("done");
    const wall = (Date.now() - t0) / 1000;
    const parts = await loadParts(r.body.id);
    const zip = parts[parts.length - 1];
    const files = parts.flatMap((p) => Object.keys(p.files).filter((n) => n.endsWith(".pdf")).map((n) => ({ n, p })));
    const hashes = new Set<string>();
    let badFolders = 0;
    for (const { n, p } of files) {
      hashes.add(sha(await p.file(n)!.async("uint8array")));
      // study / NN zone / NN.NN section / NN.NN.NN artifact / file
      const [, z, sec, art] = n.split("/");
      if (!/^\d{2} /.test(z) || !/^\d{2}\.\d{2} /.test(sec) || !/^\d{2}\.\d{2}\.\d{2} /.test(art) || !art.startsWith(sec.slice(0, 5)) || !sec.startsWith(z.slice(0, 2))) badFolders++;
    }
    const missing = seeded.filter((s) => !hashes.has(s.hash)).length;
    const mb = job.file_size / 1048576;
    evidence.ko4_zip = { files: files.length, expected: N, missing, bytes_identical: missing === 0, folders_not_in_rm_structure: badFolders,
      has_metadata_xlsx: !!zip.file(`${studyA.code}/metadata.xlsx`), zip_parts: parts.length, zip_mb: Number(mb.toFixed(1)), server_seconds: seconds(job), wall_seconds: wall,
      docs_per_second: Number((N / seconds(job)).toFixed(2)), mb_per_second: Number((N * KB / 1024 / seconds(job)).toFixed(2)) };
    expect(files).toHaveLength(N);
    expect(missing).toBe(0);
    expect(badFolders).toBe(0);
  });

  // An end-of-study archive needs a closed study; the transfer package (exit to another vendor) has the same contents.
  it("KO-4: signed transfer package with every version, audit trail, signatures and a SHA-256 manifest", async () => {
    const t0 = Date.now();
    const r = await call(archiveRoute.POST, { token: leadA.token, method: "POST", params: { studyId: studyA.id },
      body: { kind: "transfer", recipient: "Receiving eTMF vendor", reason: "Due diligence exit demonstration", password: leadA.password } });
    expect(r.status, JSON.stringify(r.body)).toBe(202);
    const job = await poll(r.body.id);
    expect(job.status, job.error ?? "").toBe("done");
    const parts = await loadParts(r.body.id);
    const zip = parts[parts.length - 1];
    const manifest = JSON.parse(await zip.file(`${studyA.code}/manifest.json`)!.async("string")) as { files: { path: string; sha256: string; part?: number }[]; audit_entries: number; approval: unknown };
    let manifestMismatches = 0;
    for (const f of manifest.files) if (sha(await parts[(f.part ?? 1) - 1].file(f.path)!.async("uint8array")) !== f.sha256) manifestMismatches++;
    evidence.ko4_transfer = { files: manifest.files.length, manifest_mismatches: manifestMismatches, audit_entries: manifest.audit_entries, signed_approval: !!manifest.approval,
      contents: ["metadata.xlsx", "audit-trail.xlsx", "signatures.xlsx", "manifest.json", "TRANSFER-RECORD.txt"].filter((f) => zip.file(`${studyA.code}/${f}`)),
      zip_parts: parts.length, zip_mb: Number((job.file_size / 1048576).toFixed(1)), server_seconds: seconds(job), wall_seconds: (Date.now() - t0) / 1000 };
    expect(manifest.files.length).toBe(N);
    expect(manifestMismatches).toBe(0);
    expect(manifest.approval).toBeTruthy();
  });

  it("KO-6: EMS export validates against the XSD; loaded into another organisation every record and field arrives", async () => {
    const t0 = Date.now();
    const r = await call(exportsRoute.POST, { token: leadA.token, method: "POST", params: { studyId: studyA.id }, body: { format: "ems", specification_id: "DD-DEMO-1", event_id: "TRANSFER" } });
    expect(r.status).toBe(202);
    const job = await poll(r.body.id);
    expect(job.status, job.error ?? "").toBe("done");
    const exportSeconds = seconds(job);
    const dl = await call(download.POST, { token: leadA.token, method: "POST", params: { jobId: r.body.id } });
    const pkg = new Uint8Array(await (await fetch(dl.body.url)).arrayBuffer());
    const zip = await JSZip.loadAsync(pkg);
    const xml = await zip.file(Object.keys(zip.files).find((n) => n.endsWith("/exchange.xml"))!)!.async("string");
    const xsd = await validateXML({ xml: [{ fileName: "exchange.xml", contents: xml }], schema: [{ fileName: "TmfReferenceModelExchange.xsd", contents: XSD }] });
    const objects = (xml.match(/<OBJECT>/g) ?? []).length;

    // Receiving organisation: isolated batch → verify → dry run → reconcile → signed acceptance.
    const t1 = Date.now();
    const b = await call(batches.POST, { token: leadB.token, method: "POST", params: { studyId: studyB.id }, body: { name: "Due diligence EMS round trip", source_system: "Other eTMF (EMS)" } });
    const batchId = b.body.id as string;
    const prefix = (await call(batch.GET, { token: leadB.token, params: { batchId } })).body.staging_prefix as string;
    const staged = `${prefix}package.zip`;
    const up = await leadB.db.storage.from("Documents").upload(staged, pkg, { contentType: "application/zip" });
    if (up.error) throw up.error;
    paths.push(staged);
    // Seconds per request, to show which single request comes closest to the 300 s function limit.
    const stepSeconds: Record<string, number[]> = {};
    const step = async (route: { POST: (r: Request, c: { params: Promise<{ batchId: string }> }) => Promise<Response> }, body?: unknown) => {
      const name = route === ems ? "load package" : route === verify ? "verify" : route === dryRun ? "dry run" : route === reconcile ? "reconcile" : "signed acceptance";
      const s = Date.now();
      const res = await call(route.POST, { token: leadB.token, method: "POST", params: { batchId }, body });
      (stepSeconds[name] ??= []).push((Date.now() - s) / 1000);
      return res;
    };
    evidence.ko6_request_seconds = stepSeconds;
    const loaded = await step(ems, { file_path: staged });
    expect(loaded.status, JSON.stringify(loaded.body)).toBe(201);
    // The server re-hashes up to 100 files per call; the page repeats until none remain.
    for (let left = 1; left > 0;) {
      const v = await step(verify);
      expect(v.status, JSON.stringify(v.body)).toBe(200);
      left = v.body.remaining;
    }
    const dr = await step(dryRun);
    expect(dr.status, JSON.stringify(dr.body)).toBe(200);
    const items = (await call(batch.GET, { token: leadB.token, params: { batchId } })).body.items as { exceptions: string[]; raw: Record<string, string> }[];
    const exceptions: Record<string, number> = {};
    for (const i of items) for (const e of i.exceptions) exceptions[`${e} [${i.raw.ems_artifact_number}]`] = (exceptions[`${e} [${i.raw.ems_artifact_number}]`] ?? 0) + 1;
    evidence.ko6_dry_run_exceptions = exceptions;
    const rec = await step(reconcile);
    expect(rec.status, JSON.stringify({ body: rec.body, exceptions })).toBe(200);
    const acc = await step(accept, { password: leadB.password });
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);

    // Field-by-field comparison, matched on the file's SHA-256.
    const { data: got } = await admin().from("documents").select("file_hash, status, artifact_num, custom_file_name, version, effective_date, expiry_date, study_site_id, study_country_id, provenance")
      .eq("org_id", orgB).is("deleted_at", null);
    const { data: sitesB } = await admin().from("study_sites").select("id, site_number, study_country_id").eq("study_id", studyB.id);
    const { data: countriesB } = await admin().from("study_countries").select("id, country_code").eq("study_id", studyB.id);
    const siteNo = new Map((sitesB ?? []).map((s) => [s.id, s.site_number as string]));
    const siteCountry = new Map((sitesB ?? []).map((s) => [s.id, s.study_country_id as string]));
    const cc = new Map((countriesB ?? []).map((c) => [c.id, c.country_code as string]));
    const byHash = new Map((got ?? []).map((d) => [(d.file_hash as string).toLowerCase(), d]));
    const fields = ["record", "file bytes (SHA-256)", "status Final", "artifact", "title", "version", "effective date", "expiry date", "site", "country", "provenance"] as const;
    const lost: Record<string, number> = Object.fromEntries(fields.map((f) => [f, 0]));
    const examples: Record<string, string> = {};
    for (const s of seeded) {
      const d = byHash.get(s.hash);
      if (!d) { lost.record++; continue; }
      const country = d.study_country_id ? cc.get(d.study_country_id) : d.study_site_id ? cc.get(siteCountry.get(d.study_site_id)!) : null;
      const checks: [typeof fields[number], unknown, unknown][] = [
        ["status Final", d.status, "Approved"], ["artifact", d.artifact_num, s.artifact_num], ["title", d.custom_file_name, s.title], ["version", d.version, s.version],
        ["effective date", d.effective_date, s.effective_date], ["expiry date", d.expiry_date, s.expiry_date],
        ["site", d.study_site_id ? siteNo.get(d.study_site_id) : null, s.site], ["country", country ?? null, s.country],
        ["provenance", !!d.provenance, true],
      ];
      for (const [f, actual, want] of checks) if ((actual ?? null) !== (want ?? null)) { lost[f]++; examples[f] ??= `sent ${JSON.stringify(want)}, received ${JSON.stringify(actual)}`; }
    }
    evidence.ko6_ems = { objects_exported: objects, xsd_errors: xsd.errors.length, rule_errors: validateExchange(xml).length, export_server_seconds: exportSeconds,
      import_to_filed_seconds: (Date.now() - t1) / 1000, total_seconds: (Date.now() - t0) / 1000, records_filed: acc.body.filed, skipped_on_import: loaded.body.skipped.length,
      fields_lost: lost, examples };
    expect(xsd.errors).toEqual([]);
    expect(objects).toBe(N);
    expect(acc.body.filed).toBe(N);
    expect(lost, JSON.stringify(examples)).toEqual(Object.fromEntries(fields.map((f) => [f, 0])));
  });

  it("audit trail hash chain is intact for both organisations", async () => {
    const out: Record<string, number> = {};
    for (const [k, org] of [["sponsor", orgA], ["receiver", orgB]] as const) {
      const { data, error } = await admin().rpc("verify_audit_chain", { p_org_id: org });
      if (error) throw error;
      out[`${k}_rows`] = data!.length;
      out[`${k}_broken`] = data!.filter((x: { is_valid: boolean }) => !x.is_valid).length;
    }
    evidence.audit_chain = out;
    expect(out.sponsor_broken + out.receiver_broken).toBe(0);
  });
});
