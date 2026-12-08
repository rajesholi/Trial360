import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

const uuid = z.string().uuid();

// Part 53: Reports tab. GET ?study=<uuid>: KPIs, the last 20 exports and the participants (for certified copies).
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const study = new URL(req.url).searchParams.get("study");
  if (!study || !uuid.safeParse(study).success) throw invalidRequest("Choose a study.");
  const [kpis, exports, people] = await Promise.all([
    ctx.db.rpc("p360_kpis", { p_study: study }),
    ctx.db.rpc("p360_export_list", { p_study: study }),
    ctx.db.rpc("p360_followup_overview", { p_study: study }),
  ]);
  for (const r of [kpis, exports, people]) if (r.error) throw p360DbError(r.error);
  const participants = ((people.data ?? []) as { participant_id: string; participant_code: string; status: string; closed: number; completed: number }[])
    .map((p) => ({ participant_id: p.participant_id, participant_code: p.participant_code, status: p.status, closed: p.closed, completed: p.completed }));
  return Response.json({ kpis: kpis.data, exports: exports.data ?? [], participants });
});
