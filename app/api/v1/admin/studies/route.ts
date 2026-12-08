import { allRows, orgNames, requireAdminConsole, utc } from "@/lib/api/admin";
import { handle } from "@/lib/api/http";

type StudyRow = { id: string; study_id: string | null; protocol: string | null; phase: string | null; status: string | null; sponsor: string | null; org_id: string | null; created_at: string };

// Platform admins only (Part 43 A): every study across organisations, with the org name.
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const [studies, names] = await Promise.all([
    allRows<StudyRow>((f, t) => db.from("studies").select("id,study_id,protocol,phase,status,sponsor,org_id,created_at")
      .order("created_at", { ascending: false }).order("id").range(f, t)),
    orgNames(db),
  ]);
  return Response.json({
    studies: studies.map((s) => ({ ...s, created_at: utc(s.created_at), org_name: s.org_id ? names.get(s.org_id) ?? null : null })),
  });
});
