import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { rowVersion } from "@/lib/api/db";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { siteForStudy } from "@/lib/api/sourceDocs";
import { VISIT_WRITE_ROLES } from "@/lib/api/visits";

// Part 70 (D244 to D247): the Site Activation checklist. GET lists the study's items at the caller's site in order.
// POST adds one item or the standard checklist (empty list only); PATCH edits an item or changes its status (done with
// initials, reopen / not applicable / restore with a reason). The database functions check the site and role, stamp
// the person and server time and write the Site360 audit trail.

export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const study = z.string().uuid().safeParse(new URL(req.url).searchParams.get("study"));
  if (!study.success) throw invalidRequest("Choose a study");
  const site = await siteForStudy(ctx, study.data);
  if (!site) throw notFound("That study is not one of this site's studies");
  const { data, error } = await ctx.db.from("site_activation_items").select("*").eq("study_id", study.data).eq("site_id", site.id)
    .order("position", { ascending: true, nullsFirst: false }).order("created_at");
  if (error) throw site360DbError(error);
  return Response.json({ items: data ?? [], can: { write: VISIT_WRITE_ROLES.includes(ctx.role) } });
});

const createSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("item"), study: z.string().uuid(), item_name: z.string().trim().min(3, "Describe the checklist item (at least 3 characters)").max(1000) }).strict(),
  z.object({ kind: z.literal("standard"), study: z.string().uuid() }).strict(),
]);

const initials = z.string().trim().max(10).default("");
const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), id: z.string().uuid(), row_version: rowVersion, item_name: z.string().trim().min(3).max(1000),
    reviewer_initials: initials, notes: z.string().trim().max(2000).default(""), reason: z.string().trim().max(1000).default("") }).strict(),
  z.object({ action: z.literal("status"), id: z.string().uuid(), row_version: rowVersion, status: z.enum(["Open", "Closed", "N/A"]),
    initials, text: z.string().trim().max(2000).default("") }).strict(),
]);

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, createSchema);
  if (body.kind === "standard") {
    const { data, error } = await ctx.db.rpc("site360_act_add_standard", { p_study: body.study });
    if (error) throw site360DbError(error);
    return Response.json({ added: data }, { status: 201 });
  }
  const { data, error } = await ctx.db.rpc("site360_act_add", { p_study: body.study, p_name: body.item_name });
  if (error) throw site360DbError(error);
  return Response.json(data, { status: 201 });
});

export const PATCH = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, patchSchema);
  const res = body.action === "edit"
    ? await ctx.db.rpc("site360_act_edit", { p_item: body.id, p_name: body.item_name, p_initials: body.reviewer_initials, p_notes: body.notes,
        p_row_version: body.row_version, p_reason: body.reason })
    : await ctx.db.rpc("site360_act_set_status", { p_item: body.id, p_status: body.status, p_initials: body.initials, p_text: body.text,
        p_row_version: body.row_version });
  if (res.error) throw site360DbError(res.error);
  return Response.json(res.data);
});
