import { z } from "zod";
import { ApiError, conflict, gone, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { findExistingAccount, messageForInvitee } from "@/lib/api/existingAccount";
import { recordPasswordChange } from "@/lib/api/lockout";
import { serviceClient } from "@/lib/api/service";
import { alertAdmins } from "@/lib/api/adminAlerts";
import { linkOrigin } from "@/lib/siteUrl";

// Invite-only sign-up links, one table per product (TMF360: signup_tokens, Site360: site360_signup_tokens),
// each behind its own database functions. Only the function names differ; the tables are never shared.
export type SignupProduct = "tmf360" | "site360";
const FUNCTIONS: Record<SignupProduct, { check: string; use: string; finish: string; revoke: string }> = {
  tmf360: { check: "check_signup_token", use: "use_signup_token", finish: "finish_signup_token", revoke: "revoke_signup_token" },
  site360: { check: "check_site360_signup_token", use: "use_site360_signup_token", finish: "finish_site360_signup_token", revoke: "revoke_site360_signup_token" },
};

export const PASSWORD_RULE = z.string()
  .min(12, "Use at least 12 characters").max(72)
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/[0-9]/, "Include at least one number");

const schema = z.object({
  token: z.string().min(20).max(200),
  full_name: z.string().trim().min(1, "Enter your full name").max(200),
  // Used only when the sign-up link was made without an email.
  email: z.string().trim().toLowerCase().email().or(z.literal("")).default(""),
  password: PASSWORD_RULE,
});

/**
 * Turns a valid sign-up link into an account. The invited email always wins over what the browser sends,
 * and the link is spent before the account exists, so one link makes at most one account.
 */
export async function signUpWithLink(req: Request, product: SignupProduct): Promise<Response> {
  const body = await parseBody(req, schema);
  const fn = FUNCTIONS[product];
  const svc = serviceClient();

  const { data: rows, error: checkErr } = await svc.rpc(fn.check, { p_token: body.token });
  if (checkErr) throw checkErr;
  const link = rows?.[0] as { status: "valid" | "used" | "expired" | "revoked"; email: string | null } | undefined;
  if (!link) throw notFound("This sign-up link is not valid.");
  if (link.status === "revoked") throw gone("This sign-up link was cancelled.");
  if (link.status === "used") throw gone("This sign-up link has already been used.");
  if (link.status === "expired") throw gone("This sign-up link has expired.");

  const email = (link.email || body.email).toLowerCase();
  if (!email) throw invalidRequest("Enter your work email.");

  // Fix 14: an email that already has a login can't get a second one. Say why before the link is spent, and offer
  // "Log in" only when logging in would actually get them into this product.
  const existing = await findExistingAccount(email);
  if (existing.kind !== "none") {
    const m = messageForInvitee(existing, product);
    throw new ApiError("conflict", m.text, { login: m.canLogIn });
  }

  const { data: spent, error: spendErr } = await svc.rpc(fn.use, { p_token: body.token });
  if (spendErr) throw spendErr;
  if (!spent) throw gone("This sign-up link has already been used.");
  const release = () => svc.rpc(fn.finish, { p_token: body.token, p_user: null });

  const { data: created, error: createErr } = await svc.auth.admin.createUser({
    email,
    password: body.password,
    email_confirm: true,
    user_metadata: { full_name: body.full_name },
  });
  if (createErr || !created.user) {
    await release();
    if (createErr?.message?.toLowerCase().includes("already")) {
      // Made between the check above and now: explain it the same way.
      const m = messageForInvitee(await findExistingAccount(email), product);
      throw new ApiError("conflict", m.text, { login: m.canLogIn });
    }
    throw createErr ?? new Error("Could not create account");
  }

  const { error: finishErr } = await svc.rpc(fn.finish, { p_token: body.token, p_user: created.user.id });
  if (finishErr) throw finishErr;
  // The user chose this password; password expiry counts from here.
  await recordPasswordChange(created.user.id, "invitation");

  // Part 43 E: tell the team (never fails the sign-up).
  await alertAdmins(
    `New ${product === "tmf360" ? "TMF360" : "Site360"} account: ${email}`,
    "Someone created an account with a sign-up link. Their next step is setting up their organisation.",
    [["Product", product === "tmf360" ? "TMF360" : "Site360"], ["Email", email], ["Name", body.full_name]],
    { path: product === "tmf360" ? "/admin" : "/site360/admin", label: "Open the Admin Portal" },
    linkOrigin(req),
  );

  return Response.json({ ok: true, email });
}

/** Stops an unused link from working; the database stamps the time. Caller must be a platform admin. */
export async function revokeLink(product: SignupProduct, id: string, by: string): Promise<Response> {
  const { data, error } = await serviceClient().rpc(FUNCTIONS[product].revoke, { p_id: id, p_by: by });
  if (error) throw error;
  if (!data) throw conflict("This link was already used, revoked or expired.");
  return Response.json({ ok: true });
}
