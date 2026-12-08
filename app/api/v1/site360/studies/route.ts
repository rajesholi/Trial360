import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { dbError } from "@/lib/api/db";
import { conflict, forbidden, handle, invalidRequest, parseBody } from "@/lib/api/http";
import { SITE_MANAGER_ROLES } from "@/lib/permissions";
import { SITE360_STUDY_PHASES, SITE360_STUDY_STATUSES } from "@/lib/site360Study";

// Part 61 (D204): Site360 studies are created only from the Studies page, by site managers. The study is added to
// the caller's site organisation and linked to its site. Who created it is recorded on both rows
// (studies.user_id, site_studies.created_by); the times come from the database clock.
const schema = z.object({
  study_id: z.string().trim().min(1, "Enter the study ID").max(40, "Use at most 40 characters")
    .regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/, "Use letters, numbers, spaces and . _ / - only"),
  protocol: z.string().trim().max(300).default(""),
  sponsor: z.string().trim().max(200).default(""),
  phase: z.enum(SITE360_STUDY_PHASES),
  status: z.enum(SITE360_STUDY_STATUSES),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const { data: org, error: orgErr } = await ctx.db.from("organizations").select("type").eq("id", ctx.orgId).maybeSingle();
  if (orgErr) throw dbError(orgErr);
  if (org?.type !== "Site") throw forbidden("Site360 studies can only be added by a site organisation");
  if (!SITE_MANAGER_ROLES.includes(ctx.role)) throw forbidden("Only site coordinators and administrators can add studies");
  const body = await parseBody(req, schema);

  const { data: site, error: siteErr } = await ctx.db.from("sites").select("id").eq("org_id", ctx.orgId).limit(1).maybeSingle();
  if (siteErr) throw dbError(siteErr);
  if (!site) throw invalidRequest("Your organisation has no site yet");

  // The code is unique per organisation (index studies_org_code). A study left without its site link by an earlier
  // failed request is linked now instead of being refused.
  const { data: existing, error: exErr } = await ctx.db.from("studies").select("id").eq("org_id", ctx.orgId).eq("study_id", body.study_id).maybeSingle();
  if (exErr) throw dbError(exErr);
  let studyUuid = existing?.id as string | undefined;
  if (studyUuid) {
    const { data: link } = await ctx.db.from("site_studies").select("id").eq("site_id", site.id).eq("study_id", studyUuid).maybeSingle();
    if (link) throw conflict(`A study with the ID ${body.study_id} already exists`);
  } else {
    const { data: study, error } = await ctx.db.from("studies").insert({
      org_id: ctx.orgId, user_id: ctx.user.id, study_id: body.study_id,
      protocol: body.protocol || null, sponsor: body.sponsor || null, phase: body.phase, status: body.status,
    }).select("id").single();
    if (error) {
      if (error.code === "23505") throw conflict(`A study with the ID ${body.study_id} already exists`);
      throw dbError(error);
    }
    studyUuid = study.id as string;
  }

  const { error: linkErr } = await ctx.db.from("site_studies").insert({
    org_id: ctx.orgId, site_id: site.id, study_id: studyUuid, status: body.status,
    activation_date: new Date().toISOString().slice(0, 10), created_by: ctx.user.id,
  });
  if (linkErr) throw dbError(linkErr);

  return Response.json({ id: studyUuid, study_id: body.study_id }, { status: 201 });
});
