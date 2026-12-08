import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { isoDate, rowVersion } from "@/lib/api/db";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { siteForStudy } from "@/lib/api/sourceDocs";
import { studyTeam } from "@/lib/api/studyTeam";
import { VISIT_WRITE_ROLES } from "@/lib/api/visits";

// Part 69d (D230 to D232): Site360 tasks. GET lists the study's tasks at the caller's site and the study team members a
// task can be assigned to. POST creates a task; PATCH edits one or changes its status (Completed, Open, Cancelled).
// The database functions check the site, role and that the assignee is on the study team, take the assignee's name
// from their account, stamp the person and server time and write the Site360 audit trail.

export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const study = z.string().uuid().safeParse(new URL(req.url).searchParams.get("study"));
  if (!study.success) throw invalidRequest("Choose a study");
  const site = await siteForStudy(ctx, study.data);
  if (!site) throw notFound("That study is not one of this site's studies");
  const [tasksR, team] = await Promise.all([
    ctx.db.from("site_tasks").select("id, title, description, priority, due_date, status, assigned_to, assigned_to_name, linked_panel, participant_id, occurrence_key, row_version, created_by, created_by_email, created_at, completed_at, updated_by_email, updated_at, cancelled_at, cancel_reason")
      .eq("study_id", study.data).eq("site_id", site.id).order("due_date", { ascending: true, nullsFirst: false }).order("created_at", { ascending: true }),
    studyTeam(ctx, study.data),
  ]);
  if (tasksR.error) throw site360DbError(tasksR.error);
  return Response.json({ tasks: tasksR.data ?? [], team, me: ctx.user.id, can: { write: VISIT_WRITE_ROLES.includes(ctx.role) } });
});

const fields = {
  study: z.string().uuid(),
  title: z.string().trim().min(3, "Give the task a title (at least 3 characters)").max(200),
  description: z.string().trim().max(2000).default(""),
  priority: z.enum(["High", "Medium", "Low"]),
  due_date: isoDate.nullish(),
  assigned_to: z.string().uuid().nullish(),
  participant_id: z.string().uuid().nullish(),
  occurrence_key: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/).nullish(),
  linked_panel: z.string().trim().max(60).default(""),
};
const createSchema = z.object(fields).strict();
const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), id: z.string().uuid(), row_version: rowVersion, reason: z.string().trim().max(1000).default(""), ...fields }).strict(),
  z.object({ action: z.literal("status"), id: z.string().uuid(), row_version: rowVersion, status: z.enum(["Open", "Completed", "Cancelled"]),
    reason: z.string().trim().max(1000).default("") }).strict(),
]);

type Fields = z.infer<typeof createSchema>;
const saveArgs = (id: string | null, b: Fields, version: number | null, why: string | null) => ({
  p_task: id, p_study: b.study, p_title: b.title, p_description: b.description, p_priority: b.priority, p_due: b.due_date ?? null,
  p_assignee: b.assigned_to ?? null, p_participant: b.participant_id ?? null, p_occurrence: b.occurrence_key ?? null,
  p_linked_panel: b.linked_panel, p_row_version: version, p_reason: why,
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, createSchema);
  const { data, error } = await ctx.db.rpc("site360_task_save", saveArgs(null, body, null, null));
  if (error) throw site360DbError(error);
  return Response.json(data, { status: 201 });
});

export const PATCH = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, patchSchema);
  const res = body.action === "edit"
    ? await ctx.db.rpc("site360_task_save", saveArgs(body.id, body, body.row_version, body.reason || null))
    : await ctx.db.rpc("site360_task_set_status", { p_task: body.id, p_status: body.status, p_reason: body.reason, p_row_version: body.row_version });
  if (res.error) throw site360DbError(res.error);
  return Response.json(res.data);
});
