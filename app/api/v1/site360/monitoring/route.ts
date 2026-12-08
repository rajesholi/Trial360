import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { isoDate, reason, rowVersion } from "@/lib/api/db";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { siteForStudy } from "@/lib/api/sourceDocs";
import { studyTeam } from "@/lib/api/studyTeam";
import { VISIT_WRITE_ROLES } from "@/lib/api/visits";
import { MONITORING_VISIT_TYPES } from "@/lib/site360/monitoring";

// Part 62b (D241 to D243): monitoring visits and their action items. GET lists the study's visits and items at the
// caller's site, with the study team an item can be assigned to. POST schedules a visit or adds an item; PATCH edits,
// changes a visit's status (confirm, complete with findings, finalise the report, cancel) or closes / reopens an item.
// The database functions check the site and role, stamp the person and server time and write the Site360 audit trail.

export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const study = z.string().uuid().safeParse(new URL(req.url).searchParams.get("study"));
  if (!study.success) throw invalidRequest("Choose a study");
  const site = await siteForStudy(ctx, study.data);
  if (!site) throw notFound("That study is not one of this site's studies");
  const [visitsR, itemsR, team] = await Promise.all([
    ctx.db.from("monitoring_visits").select("*").eq("study_id", study.data).eq("site_id", site.id)
      .order("scheduled_date", { ascending: false }).order("created_at", { ascending: false }),
    ctx.db.from("monitoring_action_items").select("*").eq("study_id", study.data).eq("site_id", site.id).order("created_at"),
    studyTeam(ctx, study.data),
  ]);
  for (const r of [visitsR, itemsR]) if (r.error) throw site360DbError(r.error);
  return Response.json({ visits: visitsR.data ?? [], items: itemsR.data ?? [], team, can: { write: VISIT_WRITE_ROLES.includes(ctx.role) } });
});

const visitFields = {
  study: z.string().uuid(),
  visit_type: z.enum(MONITORING_VISIT_TYPES),
  scheduled_date: isoDate,
  cra_name: z.string().trim().max(200).default(""),
  cra_email: z.string().trim().max(254).default(""),
  notes: z.string().trim().max(4000).default(""),
};
const itemFields = {
  description: z.string().trim().min(3, "Describe the action item (at least 3 characters)").max(2000),
  priority: z.enum(["High", "Medium", "Low"]),
  due_date: isoDate.nullish(),
  assigned_to: z.string().uuid().nullish(),
};

const createSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("visit"), ...visitFields }).strict(),
  z.object({ kind: z.literal("item"), visit_id: z.string().uuid(), ...itemFields }).strict(),
]);

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit_visit"), id: z.string().uuid(), row_version: rowVersion, reason: z.string().trim().max(2000).default(""), ...visitFields }).strict(),
  z.object({ action: z.literal("visit_status"), id: z.string().uuid(), row_version: rowVersion,
    status: z.enum(["Confirmed", "Completed", "Report Finalized", "Cancelled"]), date: isoDate.nullish(), text: z.string().trim().max(8000).default("") }).strict(),
  z.object({ action: z.literal("edit_item"), id: z.string().uuid(), row_version: rowVersion, reason, ...itemFields }).strict(),
  z.object({ action: z.literal("item_status"), id: z.string().uuid(), row_version: rowVersion, status: z.enum(["Open", "Closed"]),
    text: z.string().trim().min(3, "Add a note of at least 3 characters").max(2000) }).strict(),
]);

type Visit = { study: string; visit_type: string; scheduled_date: string; cra_name: string; cra_email: string; notes: string };
const visitArgs = (id: string | null, b: Visit, version: number | null, why: string | null) => ({
  p_visit: id, p_study: b.study, p_type: b.visit_type, p_date: b.scheduled_date, p_cra_name: b.cra_name, p_cra_email: b.cra_email,
  p_notes: b.notes, p_row_version: version, p_reason: why,
});
type Item = { description: string; priority: string; due_date?: string | null; assigned_to?: string | null };
const itemArgs = (id: string | null, visit: string | null, b: Item, version: number | null, why: string | null) => ({
  p_item: id, p_visit: visit, p_description: b.description, p_priority: b.priority, p_due: b.due_date ?? null,
  p_assignee: b.assigned_to ?? null, p_row_version: version, p_reason: why,
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, createSchema);
  const { data, error } = body.kind === "visit"
    ? await ctx.db.rpc("site360_mv_save", visitArgs(null, body, null, null))
    : await ctx.db.rpc("site360_mai_save", itemArgs(null, body.visit_id, body, null, null));
  if (error) throw site360DbError(error);
  return Response.json(data, { status: 201 });
});

export const PATCH = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, patchSchema);
  const res = body.action === "edit_visit"
    ? await ctx.db.rpc("site360_mv_save", visitArgs(body.id, body, body.row_version, body.reason))
    : body.action === "visit_status"
      ? await ctx.db.rpc("site360_mv_set_status", { p_visit: body.id, p_status: body.status, p_date: body.date ?? null, p_text: body.text, p_row_version: body.row_version })
      : body.action === "edit_item"
        ? await ctx.db.rpc("site360_mai_save", itemArgs(body.id, null, body, body.row_version, body.reason))
        : await ctx.db.rpc("site360_mai_set_status", { p_item: body.id, p_status: body.status, p_text: body.text, p_row_version: body.row_version });
  if (res.error) throw site360DbError(res.error);
  return Response.json(res.data);
});
