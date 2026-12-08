import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, loadStudy, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { people } from "@/lib/api/qc";

type Params = { params: Promise<{ studyId: string }> };

// Designated certifiers of a study (Part 27, CCP-02) and whether only they may certify copies.
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  const [s, list] = await Promise.all([
    ctx.db.from("studies").select("certify_designated_only").eq("id", study.id).single(),
    ctx.db.from("study_certifiers").select("id, user_id, created_at, change_reason").eq("study_id", study.id).is("removed_at", null).order("created_at"),
  ]);
  if (s.error) throw dbError(s.error);
  if (list.error) throw dbError(list.error);
  const who = await people(ctx);
  return Response.json({
    designated_only: s.data.certify_designated_only,
    certifiers: (list.data ?? []).map((c) => ({ ...c, name: who.get(c.user_id)?.name ?? "Former member", email: who.get(c.user_id)?.email ?? null })),
    members: [...who.values()].map((p) => ({ user_id: p.user_id, name: p.name, role: p.role })),
  });
});

const schema = z.object({ user_id: z.string().uuid(), reason }).strict();

// Adds a designated certifier (audited by the database).
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "edit_study");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.from("study_certifiers").insert([{ study_id: study.id, user_id: body.user_id, change_reason: body.reason }]).select("id, user_id").single();
  if (error) throw dbError(error);
  return Response.json(data, { status: 201 });
});
