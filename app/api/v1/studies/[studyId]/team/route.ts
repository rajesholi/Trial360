import { z } from "zod";
import { writeAudit } from "@/lib/api/audit";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { ALL_STUDY_ROLES, STUDY_ROLES, memberStatus } from "@/lib/api/cro";
import { dbError, loadStudy } from "@/lib/api/db";
import { conflict, handle, invalidRequest, parseBody } from "@/lib/api/http";
import { createInvitation, ilikeExact } from "@/lib/api/invitations";
import { serviceClient } from "@/lib/api/service";
import { escapeHtml } from "@/lib/email";
import { ROLES } from "@/lib/permissions";
import { TAKEN_EMAIL_MESSAGE } from "@/lib/api/existingAccount";

type Params = { params: Promise<{ studyId: string }> };

// Part 35 (docs/part35-plan.md D158–D161): the study team. Leadership (the all-study roles) is added at platform level
// and listed here read-only; everyone else is invited to, or added to, one study at a time. CRO members are managed on
// the CRO tab (Part 17); the members route next door is the Part 25 site-access list.

export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "invite_users");
  const study = await loadStudy(ctx, (await params).studyId);
  const [members, invites, leaders] = await Promise.all([
    ctx.db.from("study_members").select("id, user_id, email, full_name, role, expires_at, is_active, added_by, added_at, deactivated_at, deactivation_reason")
      .eq("org_id", study.org_id).eq("study_id", study.study_id).is("party_id", null).order("added_at", { ascending: false }),
    serviceClient().from("user_invitations").select("id, email, full_name, role, expires_at, created_at")
      .eq("org_id", study.org_id).eq("study_code", study.study_id).is("party_id", null).eq("status", "pending").gt("expires_at", new Date().toISOString()),
    ctx.db.from("user_roles").select("user_id, email, full_name, role").eq("org_id", study.org_id).eq("is_active", true).in("role", [...ALL_STUDY_ROLES]).order("email"),
  ]);
  for (const r of [members, invites, leaders]) if (r.error) throw dbError(r.error);
  return Response.json({
    members: (members.data ?? []).map((m) => ({ ...m, status: memberStatus(m) })),
    invitations: invites.data ?? [],
    leadership: leaders.data ?? [],
    roles: STUDY_ROLES,
  });
});

const schema = z.object({
  email: z.string().trim().toLowerCase().email(),
  full_name: z.string().trim().max(200).default(""),
  role: z.enum(ROLES),
});

// Invites someone new to this study only, or adds an existing organisation user to it (D160).
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "invite_users");
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  if (ALL_STUDY_ROLES.includes(body.role)) {
    throw invalidRequest(`${body.role} sees every study. Invite leadership from User management at platform level.`);
  }

  const svc = serviceClient();
  const { data: existing } = await svc.from("user_roles").select("user_id, org_id, role, full_name, email, is_active").ilike("email", ilikeExact(body.email)).maybeSingle();
  if (existing && existing.org_id !== ctx.orgId) throw conflict(TAKEN_EMAIL_MESSAGE);

  if (existing) {
    if (ALL_STUDY_ROLES.includes(existing.role)) throw conflict(`${existing.email} is a ${existing.role} and already sees every study`);
    if (!existing.is_active) throw conflict(`${existing.email}'s account is deactivated. Reactivate it in User management first.`);
    // One role per person (D163): the membership carries their organisation role.
    const row = { org_id: ctx.orgId, study_id: study.study_id, user_id: existing.user_id, email: existing.email, full_name: existing.full_name || existing.email,
      role: existing.role, added_by: ctx.user.email, party_id: null, expires_at: null, is_active: true, deactivation_reason: null };
    const { data: current } = await ctx.db.from("study_members").select("id, is_active").eq("org_id", ctx.orgId).eq("study_id", study.study_id).eq("user_id", existing.user_id).maybeSingle();
    if (current?.is_active) throw conflict(`${existing.email} is already a member of ${study.study_id}`);
    const { data: member, error } = current
      ? await ctx.db.from("study_members").update(row).eq("id", current.id).select().single()
      : await ctx.db.from("study_members").insert([row]).select().single();
    if (error) throw dbError(error);
    await writeAudit(ctx, { action: "Study member added", studyId: study.study_id, field: "study_members", newValue: `${existing.email} (${existing.role})` });
    return Response.json({ kind: "member", member, note: existing.role !== body.role ? `Kept their organisation role, ${existing.role}.` : null }, { status: 201 });
  }

  const { data: org } = await svc.from("organizations").select("name").eq("id", ctx.orgId).maybeSingle();
  const { invitation, emailed, inviteUrl } = await createInvitation({
    origin: new URL(req.url).origin, orgId: ctx.orgId, orgName: org?.name ?? null, product: "TMF360",
    inviterId: ctx.user.id, inviterEmail: ctx.user.email ?? "", email: body.email, fullName: body.full_name, role: body.role,
    studyCode: study.study_id,
    extraHtml: `<p style="color:#374151;font-size:14px;line-height:1.6">You will have access to study <strong>${escapeHtml(study.study_id)}</strong>.</p>`,
  });
  await writeAudit(ctx, { action: "User invited", studyId: study.study_id, field: "role", newValue: `${body.email} as ${body.role} for study ${study.study_id}` });
  return Response.json({ kind: "invitation", invitation, emailed, inviteUrl }, { status: 201 });
});
