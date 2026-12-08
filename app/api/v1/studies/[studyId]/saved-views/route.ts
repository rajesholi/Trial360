import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, loadStudy } from "@/lib/api/db";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { viewSchema } from "@/lib/api/savedViews";

const schema = z.object({ name: z.string().trim().min(1).max(80), view: viewSchema }).strict();

// Saved views (NAV-09, Part 29): the caller's own views for this study. Nobody else can read them.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const study = await loadStudy(ctx, (await params).studyId);
  const { data, error } = await ctx.db.from("navigator_saved_views").select("id, name, view, updated_at")
    .eq("study_id", study.id).eq("user_id", ctx.user.id).is("removed_at", null).order("name");
  if (error) throw dbError(error);
  return Response.json({ data: data ?? [] });
});

export const POST = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.from("navigator_saved_views")
    .insert([{ org_id: study.org_id, study_id: study.id, user_id: ctx.user.id, name: body.name, view: body.view }]).select("id, name, view, updated_at").single();
  if (error) throw error.code === "23505" ? invalidRequest("You already have a view with that name") : dbError(error);
  return Response.json(data, { status: 201 });
});
