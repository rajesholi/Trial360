import { requireApiKey } from "@/lib/api/apikey";
import { idParam } from "@/lib/api/db";
import { handle, notFound } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";

// Status of an ingested item (Part 26, MIG-10): received / indexed / filed / rejected, and the filed document's ID.
// Only items of the key's organisation are visible.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ itemId: string }> }) => {
  const key = await requireApiKey(req);
  const id = idParam((await params).itemId);
  const { data } = await serviceClient().from("intake_items")
    .select("id, status, verification_status, duplicate_status, duplicate_reason, rejected_reason, filed_document_id, external_id, created_at")
    .eq("id", id).eq("org_id", key.orgId).maybeSingle();
  if (!data) throw notFound();
  let doc: { document_number: string | null; status: string | null } | null = null;
  if (data.filed_document_id) {
    const { data: d } = await serviceClient().from("documents").select("document_number, status").eq("id", data.filed_document_id).maybeSingle();
    doc = d;
  }
  const { filed_document_id, ...rest } = data;
  return Response.json({ ...rest, document_id: filed_document_id, document_number: doc?.document_number ?? null, document_status: doc?.status ?? null });
});
