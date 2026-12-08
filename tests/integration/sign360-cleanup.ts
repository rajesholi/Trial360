// Removes everything a Sign360 test created in its organisations: requests and their rows (service role may delete),
// invitations, the PDFs Sign360 and TMF360 stored, intake items and notices. Call before fx.cleanup().
import { admin, type Fixtures } from "./fixtures";

export async function cleanupSign360(fx: Fixtures, orgIds: string[]) {
  const a = admin();
  const { data: reqs } = await a.from("sign_requests").select("id, source_path, final_path").in("org_id", orgIds);
  const ids = (reqs ?? []).map((r) => r.id);
  for (const r of reqs ?? []) for (const p of [r.source_path, r.final_path]) if (p) fx.trackFile("Documents", p);
  const { data: items } = await a.from("intake_items").select("file_path").in("org_id", orgIds);
  for (const i of items ?? []) fx.trackFile("Documents", i.file_path);
  if (ids.length) await a.from("sign_invitations").delete().in("request_id", ids);
  for (const t of ["sign_events", "sign_fields", "sign_signers", "sign_requests"]) await a.from(t).delete().in("org_id", orgIds);
  await a.from("intake_items").delete().in("org_id", orgIds);
  await a.from("user_notifications").delete().in("org_id", orgIds);
}
