import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { dbError, isoDate } from "@/lib/api/db";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import {
  DELEGATION_TASK_CODES, delegationStatus, delegationWarnings, type DelegationRow,
} from "@/lib/site360Delegation";

// Part 64a: the delegation log of one study at the caller's site.
// GET  ?study=<uuid> → delegations with status and warnings, the study team (people who can be delegated to), and what
//      the caller may do. POST adds a delegation (unsigned); the database function checks site, study, role and person.
const WRITE_ROLES = ["Site Coordinator", "Investigator", "Regulatory", "System Administrator"];
const COLUMNS = "id, staff_user_id, staff_name, staff_email, role, task_codes, other_task, effective_date, expiry_date, signed_at, signed_by_email, created_at, created_by_email, ended_at, ended_by_email, end_reason";

export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const study = z.string().uuid().safeParse(new URL(req.url).searchParams.get("study"));
  if (!study.success) throw invalidRequest("Choose a study");

  const { data: site } = await ctx.db.from("sites").select("id").eq("org_id", ctx.orgId).limit(1).maybeSingle();
  if (!site) throw notFound("That study is not one of this site's studies");
  const { data: link, error: lErr } = await ctx.db.from("site_studies").select("id").eq("site_id", site.id).eq("study_id", study.data).maybeSingle();
  if (lErr) throw dbError(lErr);
  if (!link) throw notFound("That study is not one of this site's studies");

  const [dels, team, users, training, pi] = await Promise.all([
    ctx.db.from("staff_delegations").select(COLUMNS).eq("study_id", study.data).order("created_at", { ascending: true }),
    ctx.db.from("study_members").select("user_id, full_name, email, role, is_active").eq("study_id", study.data),
    ctx.db.from("user_roles").select("user_id, is_active").eq("org_id", ctx.orgId),
    ctx.db.from("isf_training_records").select("user_id, valid_until, revoked_at").eq("study_id", study.data),
    ctx.db.rpc("site360_is_study_pi", { p_org: ctx.orgId, p_study: study.data }),
  ]);
  for (const r of [dels, team, users, training, pi]) if (r.error) throw dbError(r.error);

  // The site's calendar date (server clock, UTC date): the same "today" the database uses for current_date.
  const today = new Date().toISOString().slice(0, 10);
  const activeUsers = new Set((users.data ?? []).filter((u) => u.is_active !== false).map((u) => String(u.user_id)));
  const onTeam = new Set((team.data ?? []).filter((m) => m.is_active !== false).map((m) => String(m.user_id)));
  const trained = new Set((training.data ?? [])
    .filter((t) => !t.revoked_at && (!t.valid_until || t.valid_until >= today)).map((t) => String(t.user_id)));

  const delegations = ((dels.data ?? []) as DelegationRow[]).map((d) => ({
    ...d,
    status: delegationStatus(d, today),
    warnings: delegationWarnings(d, {
      activeUser: activeUsers.has(d.staff_user_id), onTeam: onTeam.has(d.staff_user_id), currentTraining: trained.has(d.staff_user_id),
    }, today),
  }));

  return Response.json({
    today,
    can_edit: WRITE_ROLES.includes(ctx.role),
    can_sign: pi.data === true,
    delegations,
    team: (team.data ?? []).filter((m) => m.is_active !== false && activeUsers.has(String(m.user_id)))
      .map((m) => ({ user_id: m.user_id, full_name: m.full_name, email: m.email, role: m.role })),
  });
});

const addSchema = z.object({
  study: z.string().uuid(),
  staff_user_id: z.string().uuid(),
  task_codes: z.array(z.enum(DELEGATION_TASK_CODES)).min(1, "Choose at least one task").max(DELEGATION_TASK_CODES.length),
  other_task: z.string().trim().max(200).default(""),
  role: z.string().trim().max(100).default(""),
  effective_date: isoDate,
  expiry_date: isoDate.nullish(),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, addSchema);
  const { data, error } = await ctx.db.rpc("site360_delegation_add", {
    p_study: body.study, p_staff: body.staff_user_id, p_tasks: body.task_codes, p_other: body.other_task,
    p_role: body.role, p_effective: body.effective_date, p_expiry: body.expiry_date ?? null,
  });
  if (error) throw site360DbError(error);
  return Response.json(data, { status: 201 });
});
