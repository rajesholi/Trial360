// Part 11b/11c — ZIP export and archive packages (M16 EXP-02..04, Section 6 RET-04/05).
// A job is created as the user; this runs after the response (next/server `after`). Documents and
// files are read AS THE USER (RLS and storage policies apply), so a package never holds more than
// the requester may see. The finished ZIP goes to the private "exports" bucket via the service
// role, and the job is marked done with its size, file count and SHA-256.
import { createHash } from "node:crypto";
import JSZip from "jszip";
import type { RequestContext } from "./auth";
import { emailLayout, escapeHtml, sendEmail } from "../email";
import { notify } from "./notify";
import { DOC_COLS, placement } from "./reports";
import { people } from "./qc";
import { serviceClient } from "./service";
import { buildXlsx, type Cell } from "../xlsx";

export const MAX_FILES = 2000;
// Every stored object must fit the project's Storage upload limit (Supabase default 50 MB; set STORAGE_UPLOAD_LIMIT_MB
// to the dashboard value). EMS packages are one object (F11-D8): MAX_BYTES keeps 5 % for the ZIP's own metadata.
const STORAGE_LIMIT_MB = Number(process.env.STORAGE_UPLOAD_LIMIT_MB) || 50;
export const MAX_BYTES = Math.floor(Math.min(750, STORAGE_LIMIT_MB * 0.95) * 1024 * 1024);
// Fix 11 (F11-D1): ZIP, archive and transfer packages are split into parts of at most PART_BYTES of file content.
const DEFAULT_PART_BYTES = Math.floor(Math.min(500, STORAGE_LIMIT_MB * 0.9) * 1024 * 1024);
let partBytesLimit = DEFAULT_PART_BYTES;
/** Tests only: force a small part size so a few small files make a multi-part package. */
export function setPartBytes(n: number | null) { partBytesLimit = n ?? DEFAULT_PART_BYTES; }
export const partBytes = () => partBytesLimit;
export const EXPORT_DAYS = 7;
const FETCH_PARALLEL = 8;

/** 21 MB, 20.5 MB, 151 KB. */
export function byteText(bytes: number): string {
  const mb = bytes / 1048576;
  return mb >= 1 ? `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}

/**
 * F11-D2: a document (all its versions and renditions) is never split. Returns true when it must start a new part
 * because the current part already holds files and it would not fit; throws when it can never fit in any part.
 */
export function startsNewPart(partContentBytes: number, partFileCount: number, docBytes: number, limit: number, label = "A document"): boolean {
  if (docBytes > limit) throw new Error(`${label} is ${byteText(docBytes)}, larger than the ${byteText(limit)} part size: ask the administrator to raise the storage upload limit`);
  return partFileCount > 0 && partContentBytes + docBytes > limit;
}

export type ExportJob = {
  id: string; org_id: string; study_id: string; kind: "zip" | "archive" | "transfer" | "ems"; status: string;
  options: { scope?: "final" | "current"; label?: string; recipient?: string; reason?: string; specification_id?: string; event_id?: string; include_superseded?: boolean }; requested_by: string;
};

type Doc = { id: string; artifact_num: string | null; artifact_name: string | null; custom_file_name: string | null; status: string | null;
  study_country_id: string | null; study_site_id: string | null; created_at: string; approved_at: string | null; effective_date: string | null;
  expiry_date: string | null; owner: string | null; file_name: string | null; version: string | null; file_hash: string | null; file_path: string | null;
  taxonomy_artifacts: { version_id: string; zone_num: string; section_num: string } | null };

/** Safe, readable path segment for any OS. */
export function segment(s: string, max = 80): string {
  const clean = s.replace(/[\u0000-\u001f<>:"/\\|?*]+/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
  return (clean || "untitled").slice(0, max).trim();
}

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export type ManifestEntry = { path: string; sha256: string; bytes: number; part?: number; rendition_of?: string; conformance?: string; validation?: string };
export type StoredPart = { part_no: number; file_path: string; file_size: number; file_count: number; file_hash: string };
type Extra = { path: string; data: Uint8Array | string };

/**
 * The package being written: the open (last) part, the parts already stored, and the package-level files ("extras",
 * F11-D3) that go in the last part. A package of one part has the layout it had before Fix 11 (ZIP exports now also
 * carry manifest.json).
 */
export type PackageContents = {
  /** The open part. Files are added here; extras are added only when the package is completed. */
  zip: JSZip; partNo: number; partContentBytes: number; partEntries: ManifestEntry[];
  stored: StoredPart[]; extras: Extra[];
  /** Totals over all parts. */
  files: number; bytes: number; manifest: ManifestEntry[];
  root: string; study: { study_id: string; protocol: string | null };
};

const extraBytes = (e: Extra) => (typeof e.data === "string" ? Buffer.byteLength(e.data) : e.data.length);
const partPath = (job: ExportJob, n: number) => `${job.org_id}/${job.id}-part-${n}.zip`;

/** Stores the open part (F11-D4) and opens the next one. Earlier parts carry a README and their own manifest. */
async function storePart(job: ExportJob, pkg: PackageContents, last: boolean): Promise<StoredPart> {
  const n = pkg.partNo;
  if (!last || n > 1) {
    pkg.zip.file(`${pkg.root}/manifest-part-${n}.json`, JSON.stringify({ job_id: job.id, study: pkg.study.study_id, part: n, files: pkg.partEntries }, null, 2));
  }
  if (!last) {
    pkg.zip.file(`${pkg.root}/README.txt`, [
      `Part ${n} of a multi-part ${job.kind} package - study ${pkg.study.study_id} (package job ${job.id}).`,
      "Each part is a complete ZIP with the same folder layout (zone / section / artifact) and its own manifest-part-<n>.json.",
      "The LAST part also holds manifest.json (every file of every part with its SHA-256 and part number), metadata.xlsx and the package records.",
      "The SHA-256 of each part is recorded in TMF360 (Reports & exports).",
    ].join("\r\n"));
  }
  const bytes = await pkg.zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 1 } });
  const svc = serviceClient();
  const path = partPath(job, n);
  const up = await svc.storage.from("exports").upload(path, bytes, { contentType: "application/zip", upsert: false });
  if (up.error) throw new Error(`Could not store part ${n} of the package: ${up.error.message}`);
  const part: StoredPart = { part_no: n, file_path: path, file_size: bytes.length, file_count: pkg.partEntries.length, file_hash: sha(bytes) };
  const { error } = await svc.from("export_job_parts").insert([{ org_id: job.org_id, job_id: job.id, ...part }]);
  if (error) throw new Error(`Could not record part ${n} of the package: ${error.message}`);
  await svc.from("export_jobs").update({ part_count: n }).eq("id", job.id);   // progress: parts stored so far
  pkg.stored.push(part);
  // The next part starts empty; the stored part's buffers can be freed.
  pkg.zip = new JSZip();
  pkg.partNo = n + 1;
  pkg.partContentBytes = 0;
  pkg.partEntries = [];
  return part;
}

/** Removes the stored parts of a job that failed part-way (their rows stay, stamped removed). */
async function discardParts(job: ExportJob) {
  const svc = serviceClient();
  const { data } = await svc.from("export_job_parts").select("id, file_path").eq("job_id", job.id).is("removed_at", null);
  for (const p of data ?? []) {
    const { error } = await svc.storage.from("exports").remove([p.file_path as string]);
    if (!error) await svc.from("export_job_parts").update({ removed_at: new Date().toISOString() }).eq("id", p.id);
  }
}

/**
 * Builds the package (F11-D1..D3). `allVersions` adds every earlier file version (archive); otherwise each
 * document's current file only (EXP-02). Parts that fill up are stored as it goes; the last part stays open in
 * `zip` for the caller to complete with completePackage(). metadata.xlsx is queued as an extra.
 */
export async function buildPackage(ctx: RequestContext, job: ExportJob, opts: { allVersions: boolean }): Promise<PackageContents> {
  const { data: study, error: sErr } = await ctx.db.from("studies").select("study_id, protocol").eq("id", job.study_id).single();
  if (sErr || !study) throw new Error("The study could not be read");
  let q = ctx.db.from("documents").select(DOC_COLS).eq("org_id", job.org_id).eq("study_id", study.study_id).is("deleted_at", null).not("file_path", "is", null);
  if (job.kind === "zip") {
    q = q.is("archived_at", null);
    q = job.options.scope === "final" ? q.eq("status", "Approved") : q.neq("status", "Archived");
  }
  const { data: rows, error } = await q.order("artifact_num").limit(MAX_FILES + 1);
  if (error) throw new Error(`Documents could not be read: ${error.message}`);
  const docs = (rows ?? []) as unknown as Doc[];
  if (docs.length > MAX_FILES) throw new Error(`More than ${MAX_FILES} documents: narrow the export (for example Final only)`);

  const [place, countries, sites] = await Promise.all([
    placement(ctx),
    ctx.db.from("study_countries").select("id, country_code").eq("study_id", job.study_id),
    ctx.db.from("study_sites").select("id, site_number, display_name").eq("study_id", job.study_id),
  ]);
  const country = new Map((countries.data ?? []).map((c) => [c.id, c.country_code as string]));
  // CCP-05 (Part 27): each file's certification, matched by document and file hash.
  const { data: certs } = await ctx.db.from("certified_copies").select("document_id, file_hash, certified_at, signature_events(signer_name, meaning)").eq("study_id", job.study_id);
  type Cert = { document_id: string; file_hash: string; certified_at: string; signature_events: { signer_name: string; meaning: string } | null };
  const cert = new Map(((certs ?? []) as unknown as Cert[]).map((c) => [`${c.document_id}:${c.file_hash.toLowerCase()}`, c]));
  const site = new Map((sites.data ?? []).map((s) => [s.id, `${s.site_number} ${s.display_name}`]));
  // Part 33d (D152): PDF/A-2b renditions travel next to their original, keyed by document and source file hash.
  const { data: pdfas } = await ctx.db.from("document_renditions").select("document_id, source_hash, file_path, file_hash, conformance, validation")
    .in("document_id", docs.map((d) => d.id)).eq("kind", "pdfa").eq("status", "done");
  const pdfa = new Map((pdfas ?? []).map((r) => [`${r.document_id}:${(r.source_hash as string).toLowerCase()}`, r]));

  const root = segment(study.study_id);
  const pkg: PackageContents = { zip: new JSZip(), partNo: 1, partContentBytes: 0, partEntries: [], stored: [], extras: [],
    files: 0, bytes: 0, manifest: [], root, study };
  // Paths are unique across the whole package, so a file keeps the same path whichever part it lands in.
  const used = new Set<string>();
  const meta: Cell[][] = [];
  const limit = partBytesLimit;

  const unique = (p: string) => {
    let candidate = p, n = 2;
    const dot = p.lastIndexOf(".");
    while (used.has(candidate.toLowerCase())) candidate = dot > p.lastIndexOf("/") ? `${p.slice(0, dot)} (${n++})${p.slice(dot)}` : `${p} (${n++})`;
    used.add(candidate.toLowerCase());
    return candidate;
  };

  type Version = { version_no: number | null; file_path: string; file_name: string | null; file_hash: string | null; current: boolean };
  // Files are fetched FETCH_PARALLEL documents at a time (one by one was ~2 documents/s on DEV); the package is still
  // assembled in document order, so paths, the manifest and the byte limit behave as before.
  const fetchDoc = async (d: Doc) => {
    const title = (d.custom_file_name || "").trim() || d.artifact_name || "document";
    let versions: Version[] = [{ version_no: null, file_path: d.file_path!, file_name: d.file_name, file_hash: d.file_hash, current: true }];
    if (opts.allVersions) {
      const { data: vs } = await ctx.db.from("document_file_versions").select("version_no, file_path, file_name, file_hash").eq("document_id", d.id).order("version_no");
      if (vs?.length) {
        const latest = Math.max(...vs.map((v) => v.version_no));
        versions = vs.map((v) => ({ ...v, current: v.version_no === latest }));
      }
    }
    const bufs = await Promise.all(versions.map(async (v) => {
      const { data: blob, error: dErr } = await ctx.db.storage.from("Documents").download(v.file_path);
      if (dErr || !blob) throw new Error(`File missing for "${title}" (${d.artifact_num})`);
      return new Uint8Array(await blob.arrayBuffer());
    }));
    // PDF/A renditions travel with their version, so the whole document's size is known before it is placed.
    const rends = await Promise.all(versions.map(async (v) => {
      const rend = v.file_hash ? pdfa.get(`${d.id}:${v.file_hash.toLowerCase()}`) : undefined;
      if (!rend?.file_path) return null;
      const { data: pb } = await serviceClient().storage.from("Documents").download(rend.file_path as string);   // visible document, derived file
      return pb ? { rend, buf: new Uint8Array(await pb.arrayBuffer()) } : null;
    }));
    return { title, versions, bufs, rends };
  };

  let fetched: Awaited<ReturnType<typeof fetchDoc>>[] = [];
  for (const [i, d] of docs.entries()) {
    if (i % FETCH_PARALLEL === 0) fetched = await Promise.all(docs.slice(i, i + FETCH_PARALLEL).map(fetchDoc));
    const p = place(d);
    const folder = [root, segment(`${p.zone} ${p.zone_name}`), segment(`${p.section} ${p.section_name}`), segment(`${d.artifact_num ?? ""} ${d.artifact_name ?? ""}`)].join("/");
    const { title, versions, bufs, rends } = fetched[i % FETCH_PARALLEL];
    const docBytes = bufs.reduce((s, b) => s + b.length, 0) + rends.reduce((s, r) => s + (r?.buf.length ?? 0), 0);
    if (startsNewPart(pkg.partContentBytes, pkg.partEntries.length, docBytes, limit, `"${title}" (${d.artifact_num ?? "no artifact"})`)) await storePart(job, pkg, false);
    const add = (entry: ManifestEntry, buf: Uint8Array) => {
      pkg.zip.file(entry.path, buf, { binary: true });
      const e = { ...entry, part: pkg.partNo };
      pkg.partEntries.push(e);
      pkg.manifest.push(e);
      pkg.partContentBytes += buf.length;
      pkg.bytes += buf.length;
    };
    for (const [vi, v] of versions.entries()) {
      const buf = bufs[vi];
      const ext = (v.file_name ?? "").match(/\.[A-Za-z0-9]{1,8}$/)?.[0] ?? "";
      const label = opts.allVersions ? `${title} - file v${v.version_no ?? 1}${v.current ? " (current)" : ""}` : `${title}${d.version ? ` v${d.version}` : ""}`;
      const path = unique(`${folder}/${segment(label, 120)}${ext}`);
      const hash = sha(buf);
      add({ path, sha256: hash, bytes: buf.length }, buf);
      const r = rends[vi];
      if (r) {
        const ppath = unique(`${folder}/${segment(label, 110)} (PDF-A).pdf`);
        add({ path: ppath, sha256: sha(r.buf), bytes: r.buf.length, rendition_of: path, conformance: r.rend.conformance as string, validation: r.rend.validation as string }, r.buf);
      }
      meta.push([path, title, d.artifact_num, `${p.zone} ${p.zone_name}`.trim(), `${p.section} ${p.section_name}`.trim(), d.status === "Approved" ? "Final" : d.status,
        d.version, v.version_no ?? "", v.current, d.effective_date, d.expiry_date, d.owner, d.study_country_id ? country.get(d.study_country_id) ?? "" : "",
        d.study_site_id ? site.get(d.study_site_id) ?? "" : "", new Date(d.created_at.match(/Z|[+-]\d\d:?\d\d$/) ? d.created_at : `${d.created_at}Z`),
        d.approved_at ?? "", hash, v.file_hash ? (v.file_hash.toLowerCase() === hash ? "Yes" : "NO - differs from stored hash") : "No stored hash", d.id,
        ...((c) => c ? ["Yes", c.signature_events?.signer_name ?? "", new Date(c.certified_at), c.signature_events?.meaning ?? ""] : ["No", "", "", ""])(cert.get(`${d.id}:${hash}`)),
        pkg.partNo]);
    }
  }

  pkg.extras.push({ path: `${root}/metadata.xlsx`, data: await buildXlsx([{
    name: "Documents",
    columns: ["Path in package", "Title", "Artifact", "Zone", "Section", "Status", "Version", "File version", "Current file", "Effective date", "Expiry date",
      "Owner", "Country", "Site", "Filed (UTC)", "Final", "SHA-256", "Matches stored hash", "Document ID",
      "Certified copy", "Certified by", "Certified (UTC)", "Certification meaning", "Part"],
    rows: meta,
  }]) });
  pkg.files = pkg.manifest.length;
  return pkg;
}

/**
 * Completes a package (F11-D3): the extras and the full manifest.json go in the last part. If they would push the open
 * part over the part size, that part is stored first and the extras get a part of their own. Marks the job done.
 * `manifestFields` are the package-level fields of manifest.json (its `parts` and `files` lists are added here).
 * One part: the job's file_hash is that ZIP's SHA-256, as before Fix 11. Several parts: it is the SHA-256 of manifest.json.
 */
export async function completePackage(job: ExportJob, pkg: PackageContents, manifestFields: Record<string, unknown>) {
  const extrasBytes = pkg.extras.reduce((s, e) => s + extraBytes(e), 0);
  // Room for the manifest itself (about 200 bytes per file).
  const manifestEstimate = 1024 + pkg.manifest.length * 200;
  if (pkg.partEntries.length && pkg.partContentBytes + extrasBytes + manifestEstimate > partBytesLimit) await storePart(job, pkg, false);
  const multi = pkg.partNo > 1;
  // Paths of extras only ever exist once; files keep the part they were stored in.
  const manifestText = JSON.stringify({
    ...manifestFields,
    parts: multi ? {
      count: pkg.partNo,
      note: "Each part is a complete ZIP. Earlier parts' SHA-256 are listed here; this last part's SHA-256 is recorded in TMF360 with the package.",
      stored: pkg.stored.map((p) => ({ part: p.part_no, files: p.file_count, bytes: p.file_size, sha256: p.file_hash })),
    } : undefined,
    files: pkg.manifest,
  }, null, 2);
  for (const e of pkg.extras) pkg.zip.file(e.path, e.data);
  pkg.zip.file(`${pkg.root}/manifest.json`, manifestText);
  await storePart(job, pkg, true);
  const first = pkg.stored[0];
  const total = pkg.stored.reduce((s, p) => s + p.file_size, 0);
  const { error } = await serviceClient().from("export_jobs").update({
    status: "done", file_path: first.file_path, file_size: total, file_count: pkg.files, part_count: pkg.stored.length,
    file_hash: pkg.stored.length === 1 ? first.file_hash : sha(new TextEncoder().encode(manifestText)),
    finished_at: new Date().toISOString(), expires_at: new Date(Date.now() + EXPORT_DAYS * 86400000).toISOString(),
  }).eq("id", job.id);
  if (error) throw new Error(`Could not mark the export done: ${error.message}`);
  return { parts: pkg.stored.length, bytes: total };
}

const sizeText = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const partsText = (parts: number) => (parts > 1 ? ` in ${parts} ZIP parts` : "");

/** EMS packages stay one object (F11-D8). */
export async function finishExport(job: ExportJob, zipBytes: Uint8Array, files: number) {
  const svc = serviceClient();
  const path = `${job.org_id}/${job.id}.zip`;
  const up = await svc.storage.from("exports").upload(path, zipBytes, { contentType: "application/zip", upsert: false });
  if (up.error) throw new Error(`Could not store the package: ${up.error.message}`);
  const { error } = await svc.from("export_jobs").update({
    status: "done", file_path: path, file_size: zipBytes.length, file_count: files, file_hash: sha(zipBytes),
    finished_at: new Date().toISOString(), expires_at: new Date(Date.now() + EXPORT_DAYS * 86400000).toISOString(),
  }).eq("id", job.id);
  if (error) throw new Error(`Could not mark the export done: ${error.message}`);
}

export async function notifyExport(ctx: RequestContext, job: ExportJob, ok: boolean, detail: string) {
  const what = job.kind === "zip" ? "TMF export" : job.kind === "archive" ? "archive package" : job.kind === "ems" ? "TMF exchange package" : "transfer package";
  // In-app notice for the requester (Part 27, PLT-03).
  await notify([{ org_id: job.org_id, user_id: ctx.user.id, kind: ok ? "export_ready" : "export_failed", title: ok ? `Your ${what} is ready` : `Your ${what} failed`,
    body: detail.slice(0, 2000), study_id: job.study_id, panel: "reports" }]).catch(() => undefined);
  if (!ctx.user.email) return;
  await sendEmail(ctx.user.email, ok ? `Your ${what} is ready` : `Your ${what} failed`, emailLayout(ok ? `Your ${what} is ready` : `Your ${what} failed`,
    `<p style="color:#374151;font-size:14px">${escapeHtml(detail)}</p><p style="color:#374151;font-size:14px">Open TMF360 &rarr; Reports &amp; exports to download it. The download link works for ${EXPORT_DAYS} days and every download is recorded.</p>`));
}

/** Runs a ZIP export job to completion (EXP-02/04). Never throws: failures are stored on the job. */
export async function runZipExport(ctx: RequestContext, job: ExportJob) {
  const svc = serviceClient();
  await svc.from("export_jobs").update({ status: "running", started_at: new Date().toISOString(), part_count: 0 }).eq("id", job.id);
  try {
    const pkg = await buildPackage(ctx, job, { allVersions: false });
    const generated = new Date().toISOString();
    pkg.extras.push({ path: `${pkg.root}/README.txt`, data: [
      `TMF export - study ${pkg.study.study_id}${pkg.study.protocol ? ` (${pkg.study.protocol})` : ""}`,
      `Generated: ${generated} by ${ctx.user.email ?? ctx.user.id}`,
      `Scope: ${job.options.scope === "final" ? "Final documents" : "all current documents"}, current file of each document.`,
      "Folders follow the taxonomy version each document is classified under: zone / section / artifact.",
      "metadata.xlsx lists every file with its metadata and SHA-256; a mismatch with the stored hash is flagged.",
      "manifest.json lists every file with its SHA-256. A large study arrives as several ZIP parts; this README is in the last part.",
    ].join("\r\n") });
    const done = await completePackage(job, pkg, { package: "zip", study: pkg.study.study_id, protocol: pkg.study.protocol, job_id: job.id,
      generated_at: generated, generated_by: ctx.user.email ?? ctx.user.id, scope: job.options.scope ?? "current" });
    await notifyExport(ctx, job, true, `${pkg.files} files from study ${pkg.study.study_id}${partsText(done.parts)} (${sizeText(done.bytes)}).`);
  } catch (e) {
    const message = (e as Error).message.slice(0, 500);
    await discardParts(job).catch(() => {});
    await svc.from("export_jobs").update({ status: "failed", error: message, finished_at: new Date().toISOString() }).eq("id", job.id);
    await notifyExport(ctx, job, false, message).catch(() => {});
  }
}

/**
 * Runs an archive or transfer package (RET-04/05): every file version of every document (including
 * archived ones), metadata, metadata history, the study's audit trail, signatures and QC decisions,
 * a manifest of SHA-256 hashes, and for a transfer the signed transfer record. Never throws.
 */
export async function runArchiveExport(ctx: RequestContext, job: ExportJob) {
  const svc = serviceClient();
  await svc.from("export_jobs").update({ status: "running", started_at: new Date().toISOString(), part_count: 0 }).eq("id", job.id);
  try {
    const pkg = await buildPackage(ctx, job, { allVersions: true });
    const root = pkg.root;
    const { data: docs } = await ctx.db.from("documents").select("id").eq("org_id", job.org_id).eq("study_id", pkg.study.study_id);
    const ids = (docs ?? []).map((d) => d.id as string);
    const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
    const byDocs = async (table: string, cols: string, order: string) => {
      const out: Record<string, unknown>[] = [];
      for (const part of chunks(ids, 200)) {
        const { data, error } = await ctx.db.from(table).select(cols).in("document_id", part).order(order);
        if (error) throw new Error(`${table} could not be read: ${error.message}`);
        out.push(...((data ?? []) as unknown as Record<string, unknown>[]));
      }
      return out;
    };
    const [auditRes, sigDocs, sigStudy, decisions, metaVersions, who] = await Promise.all([
      ctx.db.from("audit_trail").select("sequence_no, created_at, user_email, action, document_id, document_name, field_changed, old_value, new_value, signature_reason, record_hash, prev_hash")
        .eq("org_id", job.org_id).eq("study_id", pkg.study.study_id).order("sequence_no").limit(200000),
      byDocs("signature_events", "id, kind, action, meaning, signer_name, signer_email, document_id, file_hash, signed_at", "signed_at"),
      ctx.db.from("signature_events").select("id, kind, action, meaning, signer_name, signer_email, signed_at").eq("study_id", job.study_id).order("signed_at"),
      byDocs("qc_decisions", "document_id, outcome, reason_codes, comment, decided_by, decided_at", "decided_at"),
      byDocs("document_metadata_versions", "*", "document_id"),
      people(ctx),
    ]);
    if (auditRes.error) throw new Error(`The audit trail could not be read: ${auditRes.error.message}`);
    const val = (v: unknown): Cell => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : (v as Cell));
    const metaCols = metaVersions.length ? Object.keys(metaVersions[0]) : ["document_id"];
    pkg.extras.push({ path: `${root}/audit-trail.xlsx`, data: await buildXlsx([{ name: "Audit trail",
      columns: ["Sequence", "Time (UTC)", "User", "Action", "Document ID", "Document", "Field / record", "Old value", "New value", "Reason", "Record hash", "Previous hash"],
      rows: (auditRes.data ?? []).map((a) => [a.sequence_no, new Date(a.created_at), a.user_email, a.action, a.document_id, a.document_name, a.field_changed, a.old_value, a.new_value, a.signature_reason, a.record_hash, a.prev_hash]) }]) });
    pkg.extras.push({ path: `${root}/signatures.xlsx`, data: await buildXlsx([
      { name: "Document signatures", columns: ["Signed (UTC)", "Signer", "Email", "Meaning", "Kind", "Action", "Document ID", "File SHA-256"],
        rows: sigDocs.map((s) => [new Date(s.signed_at as string), val(s.signer_name), val(s.signer_email), val(s.meaning), val(s.kind), val(s.action), val(s.document_id), val(s.file_hash)]) },
      { name: "Study signatures", columns: ["Signed (UTC)", "Signer", "Email", "Meaning", "Kind", "Action"],
        rows: (sigStudy.data ?? []).map((s) => [new Date(s.signed_at), s.signer_name, s.signer_email, s.meaning, s.kind, s.action]) },
      { name: "QC decisions", columns: ["Decided (UTC)", "Document ID", "Outcome", "Reasons", "Comment", "Reviewer"],
        rows: decisions.map((q) => [new Date(q.decided_at as string), val(q.document_id), val(q.outcome), ((q.reason_codes as string[]) ?? []).join("; "), val(q.comment), who.get(q.decided_by as string)?.name ?? "Former member"]) },
      { name: "Metadata history", columns: metaCols, rows: metaVersions.map((m) => metaCols.map((c) => val(m[c]))) },
    ]) });
    const sig = (sigStudy.data ?? []).find((s) => s.id === (job.options as { signature_event_id?: string }).signature_event_id);
    if (job.kind === "transfer") {
      pkg.extras.push({ path: `${root}/TRANSFER-RECORD.txt`, data: [
        `TRANSFER RECORD - study ${pkg.study.study_id}${pkg.study.protocol ? ` (${pkg.study.protocol})` : ""}`,
        `Recipient: ${job.options.recipient}`, `Reason: ${job.options.reason}`,
        `Approved by electronic signature: ${sig ? `${sig.signer_name} <${sig.signer_email}>, ${sig.signed_at}, meaning "${sig.meaning}"` : "see signatures.xlsx"}`,
        `Package job: ${job.id}`, `Files: ${pkg.files}`, "The SHA-256 of every file is in manifest.json; the package hash is recorded in TMF360.",
        "A large study arrives as several ZIP parts; this record, manifest.json and the spreadsheets are in the last part.",
      ].join("\r\n") });
    }
    const generated = new Date().toISOString();
    const done = await completePackage(job, pkg, {
      package: job.kind, study: pkg.study.study_id, protocol: pkg.study.protocol, job_id: job.id, generated_at: generated, generated_by: ctx.user.email ?? ctx.user.id,
      recipient: job.options.recipient ?? null, reason: job.options.reason ?? null,
      approval: sig ? { meaning: sig.meaning, signer: sig.signer_name, email: sig.signer_email, signed_at: sig.signed_at } : null,
      formats: pkg.manifest.some((m) => m.rendition_of)
        ? "Files are kept in their original format; a PDF/A-2b rendition is included next to each original that has one (marked \"(PDF-A)\", see rendition_of, conformance and validation per file). Spreadsheets are Office Open XML (.xlsx)."
        : "Files are kept in their original format (no PDF/A renditions in this package). Spreadsheets are Office Open XML (.xlsx).",
      structure: "study / zone / section / artifact / <title> - file v<n>; metadata.xlsx, audit-trail.xlsx, signatures.xlsx",
      audit_entries: auditRes.data?.length ?? 0, signatures: sigDocs.length + (sigStudy.data?.length ?? 0),
    });
    await notifyExport(ctx, job, true, `${pkg.files} file versions from study ${pkg.study.study_id} with audit trail, signatures and manifest${partsText(done.parts)} (${sizeText(done.bytes)}).`);
  } catch (e) {
    const message = (e as Error).message.slice(0, 500);
    await discardParts(job).catch(() => {});
    await svc.from("export_jobs").update({ status: "failed", error: message, finished_at: new Date().toISOString() }).eq("id", job.id);
    await notifyExport(ctx, job, false, message).catch(() => {});
  }
}

/** Requester names for job lists. */
export async function jobView(ctx: RequestContext, jobs: (ExportJob & Record<string, unknown>)[]) {
  const who = await people(ctx);
  const now = Date.now();
  return jobs.map((j) => ({
    ...j, file_path: undefined,
    requested_by_name: who.get(j.requested_by)?.name ?? "Former member",
    expired: j.status === "done" && !!j.expires_at && Date.parse(j.expires_at as string) <= now,
  }));
}
