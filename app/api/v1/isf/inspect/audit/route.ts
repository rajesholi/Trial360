import { forbidden, handle } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { logVisit, requireVisitor } from "../../_lib/inspect";

// The ISF audit trail for the visitor, only when the link includes it: entries about in-scope records or about no record.
export const POST = handle(async (req: Request) => {
  const s = await requireVisitor(req);
  if (!s.include_audit) throw forbidden("The ISF audit trail is not included in this link");
  const { data, error } = await serviceClient().rpc("isf_inspection_audit_trail", { p_session: s.id });
  if (error) throw new Error(`The audit trail could not be read: ${error.message}`);
  await logVisit(s, "audit_view", null);
  return Response.json({ data: data ?? [] });
});
