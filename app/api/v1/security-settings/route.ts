import { z } from "zod";
import { requirePermission, requireUser, sessionAal, bearerToken } from "@/lib/api/auth";
import { dbError, reason } from "@/lib/api/db";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";

const schema = z.object({
  require_mfa: z.boolean(),
  sso_domain: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Use an email domain such as example.com").nullable(),
  // PLT-06 (Part 24): sign out after this many idle minutes; null = off.
  idle_timeout_minutes: z.number().int().min(5).max(480).nullable().optional(),
  // Part 32e (21 CFR 11.300(b), (d)): account lockout and password expiry; null = no expiry.
  max_failed_attempts: z.number().int().min(3).max(10).optional(),
  lockout_minutes: z.number().int().min(5).max(1440).optional(),
  password_max_age_days: z.number().int().min(30).max(365).nullable().optional(),
  reason,
}).strict();

// PLT-01: the organisation's sign-in policy (two-factor requirement, SSO email domain).
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const { data, error } = await ctx.db.from("org_security_settings").select("require_mfa, sso_domain, idle_timeout_minutes, max_failed_attempts, lockout_minutes, password_max_age_days, updated_at").eq("org_id", ctx.orgId).maybeSingle();
  if (error) throw dbError(error);
  return Response.json({ require_mfa: data?.require_mfa ?? false, sso_domain: data?.sso_domain ?? null, idle_timeout_minutes: data?.idle_timeout_minutes ?? null,
    max_failed_attempts: data?.max_failed_attempts ?? 5, lockout_minutes: data?.lockout_minutes ?? 30, password_max_age_days: data?.password_max_age_days ?? null, session_aal: sessionAal(bearerToken(req)!) });
});

export const PUT = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "manage_roles");
  const b = await parseBody(req, schema);
  // Switching the requirement on from a one-factor session would lock the administrator out.
  if (b.require_mfa && sessionAal(bearerToken(req)!) !== "aal2") throw invalidRequest("Set up two-factor sign-in for yourself first, then sign in with it, before requiring it for everyone");
  const { data: existing } = await ctx.db.from("org_security_settings").select("org_id").eq("org_id", ctx.orgId).maybeSingle();
  const row = { require_mfa: b.require_mfa, sso_domain: b.sso_domain, change_reason: b.reason,
    ...(b.idle_timeout_minutes !== undefined ? { idle_timeout_minutes: b.idle_timeout_minutes } : {}),
    ...(b.max_failed_attempts !== undefined ? { max_failed_attempts: b.max_failed_attempts } : {}),
    ...(b.lockout_minutes !== undefined ? { lockout_minutes: b.lockout_minutes } : {}),
    ...(b.password_max_age_days !== undefined ? { password_max_age_days: b.password_max_age_days } : {}) };
  const { error } = existing
    ? await ctx.db.from("org_security_settings").update(row).eq("org_id", ctx.orgId)
    : await ctx.db.from("org_security_settings").insert([{ org_id: ctx.orgId, ...row }]);
  if (error) throw dbError(error);
  return Response.json({ ok: true });
});
