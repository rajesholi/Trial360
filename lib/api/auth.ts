// Request authentication for /api/v1.
//
// The browser keeps its Supabase session locally and sends the access token as
// "Authorization: Bearer <token>". Every database call is then made with a client
// acting AS that user, so row-level security stays the final gatekeeper; the
// API adds its own checks on top, never instead.
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { hasPermission, type Permission, type Role } from "../permissions";
import { ApiError, forbidden, unauthenticated } from "./http";

export type RequestContext = {
  user: User;
  orgId: string;
  role: Role;
  /** Supabase client that runs every query as this user (RLS applies). */
  db: SupabaseClient;
  /** The sign-in session of the access token (Part 32e: identity is confirmed once per session for signing). */
  sessionId: string | null;
};

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}

/** Validates the bearer token and returns the user plus a client acting as them. */
async function authenticate(req: Request): Promise<{ user: User; db: SupabaseClient }> {
  const token = bearerToken(req);
  if (!token) throw unauthenticated();

  const db = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Validates the token with Supabase Auth (signature, expiry, revoked sessions).
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw unauthenticated("Session is invalid or expired");
  return { user: data.user, db };
}

/**
 * Platform operators listed in admin_users (the /admin and /site360/admin portals).
 * Part 44: they must use two-factor sign-in. The account needs a verified authenticator and this session must have
 * passed the code step (aal2); otherwise 403 with details.two_factor = "set_up" or "enter_code".
 */
export async function requirePlatformAdmin(req: Request): Promise<{ user: User; db: SupabaseClient }> {
  const auth = await authenticate(req);
  const { data: isAdmin, error } = await auth.db.rpc("is_platform_admin");
  if (error || !isAdmin) throw forbidden();
  const hasFactor = (auth.user.factors ?? []).some((f) => f.status === "verified" && f.factor_type === "totp");
  if (!hasFactor) throw new ApiError("forbidden", "Platform admins must set up two-factor sign-in first.", { two_factor: "set_up" });
  if (sessionAal(bearerToken(req)!) !== "aal2") throw new ApiError("forbidden", "Enter your two-factor code to continue.", { two_factor: "enter_code" });
  return auth;
}

/** A string claim of the (already verified) access token. */
export function tokenClaim(token: string, claim: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return typeof payload[claim] === "string" ? payload[claim] : null;
  } catch {
    return null;
  }
}

/** The session's authenticator assurance level from the (already verified) access token. */
export const sessionAal = (token: string) => tokenClaim(token, "aal");

/** Authentication methods of the session (e.g. "password", "recovery", "sso/saml"). */
export function sessionMethods(token: string): string[] {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return Array.isArray(payload.amr) ? payload.amr.map((m: { method?: string }) => m?.method).filter((m: unknown): m is string => typeof m === "string") : [];
  } catch {
    return [];
  }
}

/**
 * D145: true when the session was opened by a password-reset link. Supabase marks such a session "otp" (not
 * "recovery"), and Participant360 one-time codes are "otp" too, so an "otp" session counts only when a reset link was
 * sent to this user in the last hour and the session started after it was sent. amr timestamps are whole seconds.
 */
export function isRecoverySession(token: string, user: Pick<User, "recovery_sent_at">, now = Date.now()): boolean {
  let amr: { method?: string; timestamp?: number }[] = [];
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    if (Array.isArray(payload.amr)) amr = payload.amr;
  } catch {
    return false;
  }
  if (amr.some((m) => m?.method === "recovery")) return true;
  const sent = user.recovery_sent_at ? Date.parse(user.recovery_sent_at) : NaN;
  if (!Number.isFinite(sent) || now - sent > 3_600_000) return false;
  const sentSecond = Math.floor(sent / 1000);
  return amr.some((m) => m?.method === "otp" && typeof m.timestamp === "number" && m.timestamp >= sentSecond);
}

async function contextFor(req: Request, allowNoOrg: boolean): Promise<RequestContext> {
  const { user, db } = await authenticate(req);

  const { data: roleRow } = await db
    .from("user_roles")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  if (!roleRow?.org_id && !allowNoOrg) throw forbidden("No active role in any organisation");

  // Two-factor sign-in (PLT-01, Part 14d): a user with an enrolled factor, or anyone in an organisation
  // that requires it, must have completed the second factor in this session (assurance level 2).
  const hasFactor = (user.factors ?? []).some((f) => f.status === "verified");
  let required = hasFactor;
  if (!required && roleRow?.org_id) {
    const { data: sec } = await db.from("org_security_settings").select("require_mfa").eq("org_id", roleRow.org_id).maybeSingle();
    required = !!sec?.require_mfa;
  }
  if (required && sessionAal(bearerToken(req)!) !== "aal2") {
    throw forbidden(hasFactor ? "Enter your two-factor code to continue" : "Your organisation requires two-factor sign-in. Set it up in My profile.");
  }

  return { user, orgId: roleRow?.org_id ?? "", role: (roleRow?.role ?? "") as Role, db, sessionId: tokenClaim(bearerToken(req)!, "session_id") };
}

export async function requireUser(req: Request): Promise<RequestContext> {
  return contextFor(req, false);
}

/** A signed-in account that may not belong to an organisation yet (organisation and site setup). */
export async function requireAccount(req: Request): Promise<RequestContext> {
  return contextFor(req, true);
}

/**
 * Part 37a (D183): Sign360 signers may belong to no organisation in Trial360 (an investigator invited by a sponsor).
 * Such a user gets orgId "" and no role: they can act only on the Sign360 requests they are a signer of (RLS), and
 * every permission check fails for them.
 */
export async function requireSigner(req: Request): Promise<RequestContext> {
  return contextFor(req, true);
}

/**
 * Part 38 (D2): blog writers and editors may belong to no organisation. Platform admins are always editors. The
 * database (blog_role, RLS, blog_posts_guard) enforces the same rules again.
 */
export async function requireBlogAuthor(req: Request): Promise<RequestContext & { blogRole: "writer" | "editor" }> {
  const ctx = await requireSigner(req);
  const { data, error } = await ctx.db.rpc("blog_role");
  if (error || (data !== "writer" && data !== "editor")) throw forbidden("You are not a blog author. Ask an editor to add you.");
  return { ...ctx, blogRole: data };
}

export function requirePermission(ctx: RequestContext, permission: Permission) {
  if (!hasPermission(ctx.role, permission)) throw forbidden();
}
