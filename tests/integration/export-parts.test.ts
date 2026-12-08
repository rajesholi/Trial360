// Fix 11 (docs/fix11-multipart-plan.md; EXP-02, EXP-03, EXP-04, RET-04, RET-05, AZB-04): ZIP, archive and transfer packages split into parts no larger than the
// part size. Every part is a valid ZIP, every file is in exactly one part, hashes match, each part download is
// audited, other organisations can't see parts, rows are append-only, a failed job removes the parts it stored.
import { createHash, randomBytes } from "node:crypto";
import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as exportsRoute from "@/app/api/v1/studies/[studyId]/exports/route";
import * as packages from "@/app/api/v1/studies/[studyId]/archive-packages/route";
import * as download from "@/app/api/v1/exports/[jobId]/download/route";
import { setPartBytes } from "@/lib/api/exporter";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
const KB = 1024;
let org: string;
let lead: TestUser, outsider: TestUser;
let study: { id: string; code: string };
const paths: string[] = [];
const hashes = new Map<string, string>();   // custom_file_name -> sha256
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function seedDoc(name: string, artifact: string, sizeKb: number) {
  // Random bytes do not compress, so part sizes are predictable.
  const bytes = new Uint8Array(Buffer.concat([Buffer.from("%PDF-1.4\n"), randomBytes(sizeKb * KB)]));
  const path = `${org}/${fx.runId}/${name}.pdf`;
  const up = await admin().storage.from("Documents").upload(path, bytes, { contentType: "application/pdf" });
  if (up.error) throw up.error;
  paths.push(path);
  hashes.set(name, sha(bytes));
  const { error } = await admin().from("documents").insert([{
    org_id: org, user_id: lead.id, study_id: study.code, status: "Approved", approved_at: new Date().toISOString(), approved_by: "seed@example.test",
    custom_file_name: name, artifact_num: artifact, artifact_name: `Artifact ${artifact}`, file_path: path, file_name: `${name}.pdf`, file_type: "application/pdf", file_hash: sha(bytes),
  }]);
  if (error) throw error;
}

async function jobRow(id: string) {
  const { data } = await admin().from("export_jobs").select("*").eq("id", id).single();
  return data!;
}

async function downloadPart(u: TestUser, jobId: string, part: number) {
  const r = await call(download.POST, { token: u.token, method: "POST", params: { jobId }, body: { part } });
  return r;
}

beforeAll(async () => {
  org = await fx.org("parts");
  lead = await fx.user("parts-lead", { orgId: org, role: "TMF Lead" });
  outsider = await fx.user("parts-out", { orgId: await fx.org("parts-b"), role: "System Administrator" });
  study = await fx.study(org, "PRT");
  await seedDoc("doc-a", "01.01.01", 40);
  await seedDoc("doc-b", "01.01.02", 40);
  await seedDoc("doc-c", "02.01.02", 40);
  await seedDoc("doc-d", "02.01.04", 40);
  await seedDoc("doc-e", "03.01.01", 40);
});

afterAll(async () => {
  setPartBytes(null);
  await admin().storage.from("Documents").remove(paths);
  const { data: parts } = await admin().from("export_job_parts").select("file_path").eq("org_id", org);
  const files = (parts ?? []).map((p) => p.file_path as string);
  if (files.length) await admin().storage.from("exports").remove(files);
  await admin().from("export_jobs").delete().eq("org_id", org);   // parts go with their job
  await admin().from("documents").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("multi-part ZIP export", () => {
  let jobId: string;

  it("splits the package into parts that each fit the part size", async () => {
    setPartBytes(100 * KB);   // two 40 KB documents per part
    const r = await call(exportsRoute.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { scope: "final" } });
    expect(r.status).toBe(202);
    jobId = r.body.id;
    const job = await jobRow(jobId);
    expect(job).toMatchObject({ status: "done", part_count: 3, file_count: 5 });
    const { data: parts } = await admin().from("export_job_parts").select("*").eq("job_id", jobId).order("part_no");
    expect(parts!.map((p) => p.part_no)).toEqual([1, 2, 3]);
    expect(parts!.map((p) => p.file_count)).toEqual([2, 2, 1]);
    expect(job.file_path).toBe(parts![0].file_path);
    expect(job.file_size).toBe(parts!.reduce((s, p) => s + Number(p.file_size), 0));
  });

  it("every part is a valid ZIP whose hash matches; every file is in exactly one part", async () => {
    const seen = new Map<string, number>();
    let manifest: { files: { path: string; sha256: string; part: number }[]; parts: { count: number; stored: { part: number; sha256: string }[] } } | null = null;
    const partHashes: string[] = [];
    for (const n of [1, 2, 3]) {
      const dl = await downloadPart(lead, jobId, n);
      expect(dl.status).toBe(200);
      expect(dl.body).toMatchObject({ part: n, parts: 3 });
      const raw = new Uint8Array(await (await fetch(dl.body.url)).arrayBuffer());
      expect(sha(raw)).toBe(dl.body.sha256);
      partHashes.push(dl.body.sha256);
      const zip = await JSZip.loadAsync(raw);
      const names = Object.keys(zip.files).filter((x) => !x.endsWith("/"));
      expect(names).toContain(`${study.code}/manifest-part-${n}.json`);
      const own = JSON.parse(await zip.file(`${study.code}/manifest-part-${n}.json`)!.async("string"));
      for (const f of own.files) {
        expect(sha(await zip.file(f.path)!.async("uint8array"))).toBe(f.sha256);
        seen.set(f.path, (seen.get(f.path) ?? 0) + 1);
      }
      if (n < 3) {
        expect(names).not.toContain(`${study.code}/manifest.json`);
        expect(names).toContain(`${study.code}/README.txt`);
      } else {
        for (const f of ["manifest.json", "metadata.xlsx", "README.txt"]) expect(names).toContain(`${study.code}/${f}`);
        const text = await zip.file(`${study.code}/manifest.json`)!.async("string");
        manifest = JSON.parse(text);
        // A multi-part job's hash is the SHA-256 of the full manifest.
        expect((await jobRow(jobId)).file_hash).toBe(sha(new TextEncoder().encode(text)));
      }
    }
    expect([...seen.values()].every((c) => c === 1)).toBe(true);
    expect(seen.size).toBe(5);
    expect(manifest!.files).toHaveLength(5);
    expect(new Set(manifest!.files.map((f) => f.sha256))).toEqual(new Set(hashes.values()));
    expect(manifest!.parts.count).toBe(3);
    expect(manifest!.parts.stored.map((p) => p.sha256)).toEqual(partHashes.slice(0, 2));
  });

  it("each part download is audited separately; a part that doesn't exist is refused", async () => {
    const { data } = await admin().from("audit_trail").select("new_value").eq("org_id", org).eq("action", "Export downloaded").eq("field_changed", `export_job:${jobId}`);
    const parts = (data ?? []).map((a) => /part (\d) of 3/.exec(a.new_value as string)?.[1]).sort();
    expect(parts).toEqual(["1", "2", "3"]);
    expect((await downloadPart(lead, jobId, 4)).status).toBe(404);
    expect((await downloadPart(lead, jobId, 0)).status).toBe(400);
  });

  it("another organisation sees neither the job nor its parts", async () => {
    expect((await downloadPart(outsider, jobId, 2)).status).toBe(404);
    const { data } = await outsider.db.from("export_job_parts").select("id").eq("job_id", jobId);
    expect(data ?? []).toHaveLength(0);
    const own = await lead.db.from("export_job_parts").select("part_no").eq("job_id", jobId);
    expect(own.data).toHaveLength(3);
  });

  it("part rows are append-only: users can't write them, the service role can only stamp removed_at once", async () => {
    await lead.db.from("export_job_parts").update({ file_hash: "0".repeat(64) }).eq("job_id", jobId);
    const ins = await lead.db.from("export_job_parts").insert([{ org_id: org, job_id: jobId, part_no: 9, file_path: "x", file_size: 1, file_count: 1, file_hash: "0".repeat(64) }]);
    expect(ins.error).not.toBeNull();
    const svc = admin();
    expect((await svc.from("export_job_parts").update({ file_hash: "0".repeat(64) }).eq("job_id", jobId).eq("part_no", 1)).error).not.toBeNull();
    expect((await svc.from("export_job_parts").delete().eq("job_id", jobId).eq("part_no", 1)).error).not.toBeNull();
    const { data } = await svc.from("export_job_parts").select("file_hash").eq("job_id", jobId).eq("part_no", 1).single();
    expect(data!.file_hash).not.toBe("0".repeat(64));
  });

  it("a removed part is gone for download", async () => {
    const svc = admin();
    const { error } = await svc.from("export_job_parts").update({ removed_at: new Date().toISOString() }).eq("job_id", jobId).eq("part_no", 2);
    expect(error).toBeNull();
    expect((await svc.from("export_job_parts").update({ removed_at: null }).eq("job_id", jobId).eq("part_no", 2)).error).not.toBeNull();
    expect((await downloadPart(lead, jobId, 2)).status).toBe(410);
  });

  it("a single-part package keeps the ZIP's own SHA-256 as the job hash", async () => {
    setPartBytes(null);
    const r = await call(exportsRoute.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { scope: "final" } });
    const job = await jobRow(r.body.id);
    expect(job).toMatchObject({ status: "done", part_count: 1, file_count: 5 });
    const dl = await downloadPart(lead, r.body.id, 1);
    const raw = new Uint8Array(await (await fetch(dl.body.url)).arrayBuffer());
    expect(sha(raw)).toBe(job.file_hash);
    const names = Object.keys((await JSZip.loadAsync(raw)).files);
    expect(names).not.toContain(`${study.code}/manifest-part-1.json`);
    expect(names).toContain(`${study.code}/manifest.json`);
  });
});

describe("multi-part transfer package", () => {
  it("puts the records and the full manifest in the last part", async () => {
    setPartBytes(100 * KB);
    const r = await call(packages.POST, { token: lead.token, method: "POST", params: { studyId: study.id },
      body: { kind: "transfer", recipient: "Acme CRO Ltd", reason: "Test transfer in parts", password: lead.password } });
    expect(r.status).toBe(202);
    const job = await jobRow(r.body.id);
    expect(job.status).toBe("done");
    expect(job.part_count).toBeGreaterThan(1);
    const dl = await downloadPart(lead, r.body.id, job.part_count);
    const zip = await JSZip.loadAsync(await (await fetch(dl.body.url)).arrayBuffer());
    const names = Object.keys(zip.files);
    for (const f of ["manifest.json", "metadata.xlsx", "audit-trail.xlsx", "signatures.xlsx", "TRANSFER-RECORD.txt"]) expect(names).toContain(`${study.code}/${f}`);
    const manifest = JSON.parse(await zip.file(`${study.code}/manifest.json`)!.async("string"));
    expect(manifest).toMatchObject({ package: "transfer", recipient: "Acme CRO Ltd", parts: { count: job.part_count } });
    expect(manifest.files).toHaveLength(5);
  });
});

describe("a package that can't be built", () => {
  it("fails with a clear message and removes the parts it had stored", async () => {
    await seedDoc("doc-z-huge", "11.01.01", 150);   // sorts last; larger than the part size
    setPartBytes(100 * KB);
    const r = await call(exportsRoute.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { scope: "final" } });
    const job = await jobRow(r.body.id);
    expect(job.status).toBe("failed");
    expect(job.error).toBe('"doc-z-huge" (11.01.01) is 151 KB, larger than the 100 KB part size: ask the administrator to raise the storage upload limit');
    const { data: parts } = await admin().from("export_job_parts").select("file_path, removed_at").eq("job_id", r.body.id);
    expect(parts!.length).toBeGreaterThan(0);
    expect(parts!.every((p) => p.removed_at)).toBe(true);
    for (const p of parts!) {
      const { data } = await admin().storage.from("exports").download(p.file_path as string);
      expect(data).toBeNull();
    }
  });
});
