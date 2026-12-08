import { serviceClient } from "@/lib/api/service";

const ilikeExact = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

// Fix 14: one email = one login = one organisation. TMF360 and Site360 never share an account (rule 2), so an email
// already used in one product can't be invited into the other. This works out what the existing login is, so the
// person sees why and what to do instead of a dead-end "Log in instead".
export type Product = "tmf360" | "site360";
export type ExistingAccount =
  | { kind: "none" }
  | { kind: "staff"; product: Product; orgId: string }
  | { kind: "admin" }        // platform admin login (no organisation)
  | { kind: "participant" }  // Participant360 login
  | { kind: "login" };       // a login with no organisation yet (e.g. sign-up finished, organisation set-up not)

export const PRODUCT_NAME: Record<Product, string> = { tmf360: "TMF360", site360: "Site360" };
const ALIAS_TIP = "A Gmail address with a plus works, for example name+site360@gmail.com.";

/** Server only (service role): what kind of login, if any, already uses this email. */
export async function findExistingAccount(email: string): Promise<ExistingAccount> {
  const svc = serviceClient();
  const { data: rows, error } = await svc.rpc("auth_user_by_email", { p_email: email });
  if (error) throw new Error(`Account lookup failed: ${error.message}`);
  const user = (Array.isArray(rows) ? rows[0] : rows) as { user_id: string } | undefined;
  if (!user) return { kind: "none" };

  const { data: roles, error: roleErr } = await svc.from("user_roles").select("org_id, is_active").eq("user_id", user.user_id);
  if (roleErr) throw new Error(`Account lookup failed: ${roleErr.message}`);
  const role = (roles ?? []).sort((a, b) => Number(b.is_active) - Number(a.is_active))[0] as { org_id: string } | undefined;
  if (role) {
    const { data: org } = await svc.from("organizations").select("type").eq("id", role.org_id).maybeSingle();
    return { kind: "staff", product: org?.type === "Site" ? "site360" : "tmf360", orgId: role.org_id };
  }

  const { data: adminRow } = await svc.from("admin_users").select("email").ilike("email", ilikeExact(email)).limit(1).maybeSingle();
  if (adminRow) return { kind: "admin" };
  const { data: p360 } = await svc.from("p360_accounts").select("id").eq("auth_user_id", user.user_id).limit(1).maybeSingle();
  if (p360) return { kind: "participant" };
  return { kind: "login" };
}

/**
 * Message for the person who opened a sign-up or invite link for `product` (their own email).
 * `canLogIn` is true only when logging in would actually get them into `product`.
 */
export function messageForInvitee(account: ExistingAccount, product: Product, orgId?: string): { text: string; canLogIn: boolean } {
  const name = PRODUCT_NAME[product];
  if (account.kind === "staff" && account.product !== product) {
    return { canLogIn: false, text: `This email is already used for a ${PRODUCT_NAME[account.product]} account. ${PRODUCT_NAME[account.product]} and ${name} need separate accounts, so ask the person who sent you this link to send it to a different email address. ${ALIAS_TIP}` };
  }
  if (account.kind === "staff" && orgId && account.orgId !== orgId) {
    return { canLogIn: false, text: `This email already belongs to an account in another organisation, and one email can belong to only one organisation. Ask the person who sent you this link to send it to a different email address. ${ALIAS_TIP}` };
  }
  if (account.kind === "staff" || account.kind === "login") {
    return { canLogIn: true, text: `An account with this email already exists. Log in to ${name} instead.` };
  }
  return { canLogIn: false, text: `This email is already used for another Trial360 OS account, so it can't be used here. Ask the person who sent you this link to send it to a different email address. ${ALIAS_TIP}` };
}

/**
 * Message for staff creating an invite or sign-up link. Platform admins may see which product holds the email;
 * organisation admins only learn that it is taken (never that the email belongs to a study participant).
 */
export function messageForInviter(account: ExistingAccount, audience: "platform" | "org"): string | null {
  if (account.kind === "none") return null;
  if (audience === "platform") {
    const what = account.kind === "staff" ? `a ${PRODUCT_NAME[account.product]} account`
      : account.kind === "admin" ? "a platform admin login"
      : account.kind === "participant" ? "a Participant360 participant login"
      : "a login that has no organisation yet";
    return `This email is already used for ${what}. One email can have only one account, so use a different email address. ${ALIAS_TIP}`;
  }
  return TAKEN_EMAIL_MESSAGE;
}

/** What an organisation admin sees when the email they invite already has a login elsewhere. */
export const TAKEN_EMAIL_MESSAGE = `This email already has a Trial360 OS account, so it can't be invited here. Use a different email address. ${ALIAS_TIP}`;
