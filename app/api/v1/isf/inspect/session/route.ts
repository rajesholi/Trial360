import { handle } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { requireVisitor, visitorView } from "../../_lib/inspect";

// Visitor login (ISF-D25): checks the link token and access code and records the login. Returns only what this
// visitor may know about their own link, the study and the site.
export const POST = handle(async (req: Request) => {
  const s = await requireVisitor(req, true);
  const db = serviceClient();
  const [study, site] = await Promise.all([
    db.from("studies").select("study_id, protocol").eq("id", s.study_id).maybeSingle(),
    db.from("sites").select("site_name, site_code, pi_name").eq("id", s.site_id).maybeSingle(),
  ]);
  return Response.json({
    session: visitorView(s),
    study: { code: study.data?.study_id ?? "", protocol: study.data?.protocol ?? null },
    site: { name: site.data?.site_name ?? "", code: site.data?.site_code ?? null, pi: site.data?.pi_name ?? null },
  });
});
