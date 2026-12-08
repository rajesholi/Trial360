// Part 32e (D141, D142; 21 CFR 11.300(b), (d)): password checks, account lockout and password age. Every password
// check made by the server (sign-in, signature, signing identity, password change) is recorded; consecutive failures
// reach the organisation's limit → the account is banned in Supabase Auth for the lockout period (so direct sign-in
// attempts are refused too), the lock is recorded and audited, and the organisation's administrators are told.
import { createClient } from "@supabase/supabase-js";
import { emailLayout, escapeHtml, sendEmail } from "../email";
import { hasPermission, type Role } from "../permissions";
import type { RequestContext } from "./auth";
import { writeAudit } from "./audit";
import { ApiError } from "./http";
import { notify } from "./notify";
import { serviceClient } from "./service";

export type AttemptKind = "sign_in" | "signature" | "signing_identity" | "password_change";
export type Policy = { max_failed_attempts: number; lockout_minutes: number; password_max_age_days: number | null; org_id: string | null };

/**
 * Checks a password. Only a definite "wrong e-mail or password" answer is a failed attempt (ok: false); anything else
 * (rate limit, unconfirmed e-mail, provider outage) throws, so it never counts towards a lockout.
 */
export async function passwordMatches(email: string, password: string): Promise<{ ok: boolean; userId?: string; tokens?: { access_token: string; refresh_token: string } }> {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "invalid_credentials") return { ok: false };
    if (error.status === 429) throw new ApiError("rate_limited", "Too many sign-in attempts from this network. Wait a minute and try again.");
    if (error.code === "email_not_confirmed") throw new ApiError("invalid_request", "Confirm your e-mail address first");
    throw new Error(`Password check failed: ${error.message}`);
  }
  if (!data.session) throw new Error("Password check returned no session");
  return { ok: true, userId: data.user.id, tokens: { access_token: data.session.access_token, refresh_token: data.session.refresh_token } };
}

/** Ends a session created only to check a password (signature and identity checks). */
export async function endCheckSession(tokens: { access_token: string; refresh_token: string }) {
  await serviceClient().auth.admin.signOut(tokens.access_token, "local");
}

export async function securityPolicy(userId: string): Promise<Policy> {
  const { data, error } = await serviceClient().rpc("effective_security_policy", { p_user: userId });
  if (error) throw new Error(`Security policy could not be read: ${error.message}`);
  const row = (data ?? [])[0] as Policy | undefined;
  return row ?? { max_failed_attempts: 5, lockout_minutes: 30, password_max_age_days: null, org_id: null };
}

export async function lockedUntil(userId: string): Promise<string | null> {
  const { data, error } = await serviceClient().rpc("account_locked_until", { p_user: userId });
  if (error) throw new Error(`Lock state could not be read: ${error.message}`);
  return (data as string | null) ?? null;
}

/** Audit entry written by the server for events without a signed-in user (failed sign-in, lockout). */
export async function serviceAudit(e: { userId: string | null; userEmail: string; orgId: string | null; action: string; field?: string; oldValue?: string | null; newValue?: string | null; reason?: string | null }) {
  if (!e.orgId) return;   // the audit chain is per organisation; a user without one has nothing to audit against
  const { error } = await serviceClient().from("audit_trail").insert([{
    user_id: e.userId, user_email: e.userEmail, org_id: e.orgId, action: e.action, field_changed: e.field ?? null,
    old_value: e.oldValue ?? null, new_value: e.newValue ?? null, signature_reason: e.reason ?? null,
  }]);
  if (error) throw new Error(`Audit write failed: ${error.message}`);
}

/** Records one password check; on a failure that reaches the limit, locks the account. Returns the lock end if locked. */
export async function recordAttempt(user: { id: string; email: string }, kind: AttemptKind, success: boolean): Promise<string | null> {
  const svc = serviceClient();
  const { error } = await svc.from("auth_attempts").insert([{ user_id: user.id, kind, success }]);
  if (error) throw new Error(`Could not record the password check: ${error.message}`);
  if (success) return null;

  const [{ data: count, error: cErr }, policy] = await Promise.all([svc.rpc("auth_failure_count", { p_user: user.id }), securityPolicy(user.id)]);
  if (cErr) throw new Error(`Failure count could not be read: ${cErr.message}`);
  if ((count as number) < policy.max_failed_attempts) return null;
  return lockAccount(user, policy, count as number);
}

async function lockAccount(user: { id: string; email: string }, policy: Policy, failures: number): Promise<string> {
  const svc = serviceClient();
  const until = new Date(Date.now() + policy.lockout_minutes * 60_000).toISOString();
  const { error: banErr } = await svc.auth.admin.updateUserById(user.id, { ban_duration: `${policy.lockout_minutes}m` });
  if (banErr) throw new Error(`The account could not be locked: ${banErr.message}`);
  const { error } = await svc.from("account_lock_events").insert([{ user_id: user.id, org_id: policy.org_id, event: "locked", locked_until: until, failures }]);
  if (error) throw new Error(`The lock could not be recorded: ${error.message}`);
  await serviceAudit({ userId: user.id, userEmail: user.email, orgId: policy.org_id, action: "Account locked",
    field: "account", newValue: `locked until ${until}`, reason: `${failures} failed password attempts` });
  await tellAdministrators(user, policy, until, failures);
  return until;
}

async function tellAdministrators(user: { id: string; email: string }, policy: Policy, until: string, failures: number) {
  if (!policy.org_id) return;
  const { data: admins } = await serviceClient().from("user_roles").select("user_id, email, role").eq("org_id", policy.org_id).eq("is_active", true);
  const recipients = (admins ?? []).filter((a) => hasPermission(a.role as Role, "manage_roles") && a.user_id !== user.id);
  const title = `Account locked: ${user.email}`;
  const body = `${failures} failed password attempts. Locked until ${new Date(until).toUTCString()}. Unlock early from User Management if this was the user.`;
  await notify(recipients.map((a) => ({ org_id: policy.org_id!, user_id: a.user_id as string, kind: "account_locked" as const, title, body, panel: "users" })));
  await Promise.all(recipients.filter((a) => a.email).map((a) => sendEmail(a.email as string, title, emailLayout("An account was locked",
    `<p style="color:#374151;font-size:14px">${escapeHtml(body)}</p><p style="color:#374151;font-size:14px">If the attempts were not made by ${escapeHtml(user.email)}, treat this as a security incident.</p>`))));
}

/** Early unlock by an administrator of one of the user's organisations, with a reason. */
export async function unlockAccount(ctx: RequestContext, target: { id: string; email: string }, reason: string) {
  const svc = serviceClient();
  const { error: banErr } = await svc.auth.admin.updateUserById(target.id, { ban_duration: "none" });
  if (banErr) throw new Error(`The account could not be unlocked: ${banErr.message}`);
  const { error } = await svc.from("account_lock_events").insert([{ user_id: target.id, org_id: ctx.orgId, event: "unlocked", reason, actor_id: ctx.user.id }]);
  if (error) throw new Error(`The unlock could not be recorded: ${error.message}`);
  // The failure count starts again after the unlock event (auth_failure_count).
  await writeAudit(ctx, { action: "Account unlocked", field: "account", newValue: `for ${target.email}`, reason });
}

export async function recordPasswordChange(userId: string, method: "invitation" | "self_service" | "reset" | "expired_change") {
  const { error } = await serviceClient().from("user_password_changes").insert([{ user_id: userId, method }]);
  if (error) throw new Error(`Could not record the password change: ${error.message}`);
}

/** True when the organisation sets a maximum password age and the user's password is older. */
export async function passwordExpired(userId: string, policy: Policy): Promise<boolean> {
  if (!policy.password_max_age_days) return false;
  const { data, error } = await serviceClient().rpc("password_set_at", { p_user: userId });
  if (error) throw new Error(`Password age could not be read: ${error.message}`);
  if (!data) return false;
  return Date.now() - Date.parse(data as string) > policy.password_max_age_days * 86_400_000;
}

/**
 * D145 (21 CFR 11.200(a)(3)): a single-use recovery link to the user's own e-mail. No one else ever learns or sets the
 * password. Returns false only when sending failed; an unknown address is not revealed to the caller.
 */
export async function sendPasswordResetLink(email: string, origin: string, requestedBy: "user" | "administrator", app: "tmf360" | "sign360" | "blog" = "tmf360"): Promise<boolean> {
  const svc = serviceClient();
  const redirectTo = `${origin}/platform/reset-password${app === "tmf360" ? "" : `?app=${app}`}`;
  const { data, error } = await svc.auth.admin.generateLink({ type: "recovery", email, options: { redirectTo } });
  if (error || !data?.properties?.action_link) return true;   // unknown address: say nothing
  const intro = requestedBy === "administrator"
    ? "An administrator of your organisation asked TMF360 to send you a link to choose a new password."
    : "Someone (hopefully you) asked to reset your TMF360 password.";
  return sendEmail(email, "Choose a new TMF360 password", emailLayout("Choose a new password",
    `<p style="color:#374151;font-size:14px">${escapeHtml(intro)}</p>
     <p><a href="${escapeHtml(data.properties.action_link)}" style="background:#F97316;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:700;display:inline-block">Choose a new password</a></p>
     <p style="color:#6b7280;font-size:12px">The link works once and expires soon. If you did not ask for it, ignore this e-mail; your password stays the same.</p>`));
}
