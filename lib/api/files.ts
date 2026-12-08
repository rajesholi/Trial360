// Server-side checks on stored document files.
import { createHash } from "node:crypto";
import { serviceClient } from "./service";

/** SHA-256 (hex) of a stored file in the Documents bucket, or null if it isn't there. */
export async function hashStoredFile(path: string): Promise<string | null> {
  const { data: blob } = await serviceClient().storage.from("Documents").download(path);
  if (!blob) return null;
  return createHash("sha256").update(Buffer.from(await blob.arrayBuffer())).digest("hex");
}

/** The hash in a "<sha256>.<ext>" file name, if the path has one. */
export function hashInPath(path: string): string | null {
  return /(?:^|\/)([0-9a-f]{64})\.[^/]*$/i.exec(path)?.[1]?.toLowerCase() ?? null;
}

export type FileCheck = "verified" | "mismatch" | "missing" | "baselined";
type Version = { id: string; document_id: string; version_no: number; file_path: string; file_hash: string | null };

/**
 * Re-hashes a stored file version on the server and records the result on it (service role).
 *   verified  — stored bytes match the recorded hash
 *   mismatch  — they don't (wrong or altered file)
 *   missing   — the file isn't in storage
 *   baselined — older file with no recorded hash; the server's hash is now the reference
 */
export async function checkFileVersion(version: Version): Promise<{ status: FileCheck; hash: string | null }> {
  let status: FileCheck;
  const hash = await hashStoredFile(version.file_path);
  if (!hash) {
    status = "missing";
  } else {
    // New uploads are named <sha256>.<ext>; the name is a second statement of the hash.
    const named = hashInPath(version.file_path);
    const expected = version.file_hash?.toLowerCase() ?? named;
    if (!expected) status = "baselined";
    else status = hash === expected && (!named || named === expected) ? "verified" : "mismatch";
  }
  const { error } = await serviceClient().from("document_file_versions")
    .update({ verification_status: status, verified_hash: hash, verified_at: new Date().toISOString() }).eq("id", version.id);
  if (error) throw new Error(`Could not record the integrity check: ${error.message}`);
  return { status, hash };
}

/**
 * Nightly integrity re-check (Part 24, DI-07): the current file of up to `limit` documents, oldest check first.
 * Failures are written to the audit trail as the system; the RUL-UNVERIFIED-FILE rule then raises a finding.
 */
export async function recheckFiles(limit = 200, documentIds?: string[]): Promise<{ checked: number; failed: number }> {
  const svc = serviceClient();
  let q = svc.from("documents").select("id, org_id, study_id, file_path, document_file_versions(id, document_id, version_no, file_path, file_hash, verified_at)")
    .is("deleted_at", null).not("file_path", "is", null).limit(5000);
  if (documentIds) q = q.in("id", documentIds);
  const { data } = await q;
  type Row = { id: string; org_id: string | null; study_id: string; file_path: string; document_file_versions: (Version & { verified_at: string | null })[] };
  const current = ((data ?? []) as unknown as Row[])
    .filter((d) => d.org_id)
    .map((d) => ({ d, v: d.document_file_versions.sort((a, b) => b.version_no - a.version_no)[0] }))
    .filter((x) => x.v)
    .sort((a, b) => (a.v.verified_at ?? "").localeCompare(b.v.verified_at ?? ""))
    .slice(0, limit);
  let failed = 0;
  for (const { d, v } of current) {
    const r = await checkFileVersion(v).catch(() => null);
    if (!r || (r.status !== "mismatch" && r.status !== "missing")) continue;
    failed++;
    await svc.from("audit_trail").insert([{ user_id: null, user_email: "system", org_id: d.org_id, action: "File integrity check failed",
      study_id: d.study_id, document_id: d.id, field_changed: "file", old_value: v.file_hash, new_value: `v${v.version_no} ${r.status} (scheduled check)${r.hash ? ` ${r.hash}` : ""}` }]);
  }
  return { checked: current.length, failed };
}
