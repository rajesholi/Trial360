// TMF360's door for documents signed in Sign360 (Part 37a, D185). Sign360 is its own module and never writes TMF360's
// tables; it hands the signed copy here. TMF360 stores its own copy under the study, registers a verified Document
// Intake item (source 'sign360') and audits the receipt — like the ingest API (Part 26). Filing stays a person's job.
import { createHash } from "node:crypto";
import { serviceClient } from "./service";

export type SignedCopy = {
  orgId: string; studyId: string; studyCode: string; bytes: Uint8Array; fileName: string; title: string;
  artifactNum: string | null; studySiteId: string | null; signers: string; requestId: string; sourceHash: string;
};

/** Returns the new intake item's id. */
export async function receiveSignedCopy(c: SignedCopy): Promise<string> {
  const svc = serviceClient();
  const hash = createHash("sha256").update(c.bytes).digest("hex");
  const path = `${c.orgId}/${c.studyCode}/${hash}.pdf`;
  const up = await svc.storage.from("Documents").upload(path, c.bytes, { contentType: "application/pdf", upsert: false });
  if (up.error && !/exists/i.test(up.error.message)) throw new Error(`TMF360 could not store the signed copy: ${up.error.message}`);
  const { data: stored } = await svc.storage.from("Documents").download(path);
  const storedHash = stored ? createHash("sha256").update(Buffer.from(await stored.arrayBuffer())).digest("hex") : null;
  const verification_status = !storedHash ? "missing" : storedHash === hash ? "verified" : "mismatch";

  const { data: item, error } = await svc.from("intake_items").insert([{
    org_id: c.orgId, study_id: c.studyId, file_path: path, file_name: c.fileName.slice(0, 300), file_type: "application/pdf",
    file_size_bytes: c.bytes.length, file_hash: hash, verification_status, source: "sign360", title: c.title, artifact_num: c.artifactNum,
    study_site_id: c.studySiteId, author: c.signers.slice(0, 500), notes: `Signed in Sign360 (request ${c.requestId}). Source SHA-256 ${c.sourceHash}.`,
  }]).select("id").single();
  if (error || !item) throw new Error(`TMF360 could not register the signed copy: ${error?.message}`);

  const { error: aErr } = await svc.from("audit_trail").insert([{ user_id: null, user_email: "sign360", org_id: c.orgId,
    action: "Signed document received from Sign360", study_id: c.studyCode, field_changed: `intake_items:${item.id}`,
    new_value: `${c.fileName} (sha256 ${hash}), Sign360 request ${c.requestId}`, document_name: c.title }]);
  if (aErr) throw new Error(`Audit write failed: ${aErr.message}`);
  return item.id as string;
}
