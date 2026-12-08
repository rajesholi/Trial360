import { z } from "zod";
import { requireUser, type RequestContext } from "@/lib/api/auth";
import { dbError, reason } from "@/lib/api/db";
import { conflict, forbidden, handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { SITE_MANAGER_ROLES } from "@/lib/permissions";
import { SITE360_STUDY_ROLES } from "@/lib/site360Study";

// Fix 21: the Site360 study team (study_members, keyed by the study uuid for Site360). Site managers add an existing
// site user to a study with a study role, or end a membership with a reason. Memberships are never deleted; the
// database audits every change (zz_access_audit) and keeps one row per person per study.

async function managerOfSite(ctx: RequestContext) {
  const { data: org, error } = await ctx.db.from("organizations").select("type").eq("id", ctx.orgId).maybeSingle();
  if (error) throw dbError(error);
  if (org?.type !== "Site") throw forbidden("The study team is managed in Site360 by a site organisation");
  if (!SITE_MANAGER_ROLES.includes(ctx.role)) throw forbidden("Only site coordinators and administrators can change the study team");
}

async function siteStudy(ctx: RequestContext, studyUuid: string) {
  const { data: site } = await ctx.db.from("sites").select("id").eq("org_id", ctx.orgId).limit(1).maybeSingle();
  if (!site) throw invalidRequest("Your organisation has no site yet");
  const { data: link, error } = await ctx.db.from("site_studies").select("id").eq("site_id", site.id).eq("study_id", studyUuid).maybeSingle();
  if (error) throw dbError(error);
  if (!link) throw notFound("That study is not one of this site's studies");
}

const addSchema = z.object({
  study: z.string().uuid(),
  user_id: z.string().uuid(),
  role: z.enum(SITE360_STUDY_ROLES),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  await managerOfSite(ctx);
  const body = await parseBody(req, addSchema);
  await siteStudy(ctx, body.study);

  const { data: person, error: pErr } = await ctx.db.from("user_roles").select("user_id, email, full_name, is_active")
    .eq("org_id", ctx.orgId).eq("user_id", body.user_id).maybeSingle();
  if (pErr) throw dbError(pErr);
  if (!person) throw invalidRequest("This person is not a user of your site");
  if (person.is_active === false) throw invalidRequest("This person's account is deactivated");

  const { data: me } = await ctx.db.from("user_roles").select("full_name, email").eq("user_id", ctx.user.id).eq("org_id", ctx.orgId).maybeSingle();
  const addedBy = me?.full_name || me?.email || ctx.user.email || "";

  const { data: existing, error: eErr } = await ctx.db.from("study_members").select("id, is_active")
    .eq("study_id", body.study).eq("user_id", body.user_id).maybeSingle();
  if (eErr) throw dbError(eErr);
  if (existing?.is_active) throw conflict(`${person.full_name || person.email} is already on this study's team`);

  const fields = { role: body.role, email: person.email, full_name: person.full_name, added_by: addedBy };
  const res = existing
    // A person whose membership ended is added back on the same row (one row per person per study).
    ? await ctx.db.from("study_members").update({ ...fields, is_active: true, deactivated_at: null, deactivation_reason: null }).eq("id", existing.id).select().single()
    : await ctx.db.from("study_members").insert({ ...fields, org_id: ctx.orgId, study_id: body.study, user_id: body.user_id, is_active: true }).select().single();
  if (res.error) throw dbError(res.error);
  return Response.json(res.data, { status: existing ? 200 : 201 });
});

const endSchema = z.object({ member_id: z.string().uuid(), reason });

export const PATCH = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  await managerOfSite(ctx);
  const body = await parseBody(req, endSchema);
  const { data: m, error } = await ctx.db.from("study_members").select("id, study_id, is_active").eq("id", body.member_id).eq("org_id", ctx.orgId).maybeSingle();
  if (error) throw dbError(error);
  if (!m) throw notFound();
  await siteStudy(ctx, m.study_id);
  if (m.is_active === false) throw invalidRequest("This membership has already ended");
  // Server clock: the database guard does not stamp Site360 memberships.
  const { data, error: uErr } = await ctx.db.from("study_members")
    .update({ is_active: false, deactivation_reason: body.reason, deactivated_at: new Date().toISOString() }).eq("id", m.id).select().single();
  if (uErr) throw dbError(uErr);
  return Response.json(data);
});
