import { z } from "zod";
import { conflict, gone, handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { hashToken } from "@/lib/api/invitations";
import { p360DbError, passwordProblem } from "@/lib/api/p360";
import { serviceClient } from "@/lib/api/service";

const schema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(1).max(72),
  language: z.enum(["en", "es"]).optional(),
  timezone: z.string().max(80).optional(),
});

// Public: turns a valid Participant360 invite into an active login with the password the participant chose.
// A new login is created for the invite's email. An existing login with that email (a participant from before
// Part 45) is reused and given the new password; a staff login is never reused.
export const POST = handle(async (req: Request) => {
  const { token, password, language, timezone } = await parseBody(req, schema);
  const problem = passwordProblem(password, language ?? "en");
  if (problem) throw invalidRequest(problem);

  const svc = serviceClient();
  const hash = hashToken(token);
  const { data: look, error: lookErr } = await svc.rpc("p360_invite_lookup", { p_token_hash: hash });
  if (lookErr) throw new Error(`Invite lookup failed: ${lookErr.message}`);
  const invite = (Array.isArray(look) ? look[0] : look) as { state: string; email: string | null } | undefined;
  if (!invite || invite.state === "unknown") throw notFound("This link is not valid. Ask your study team for a new one.");
  if (invite.state !== "valid" || !invite.email) {
    throw gone("This link has already been used or has expired. Ask your study team for a new one.");
  }

  const { data: existingRows, error: findErr } = await svc.rpc("p360_login_by_email", { p_email: invite.email });
  if (findErr) throw new Error(`Login lookup failed: ${findErr.message}`);
  const existing = (Array.isArray(existingRows) ? existingRows[0] : existingRows) as { auth_user_id: string; is_staff: boolean } | undefined;

  let userId: string;
  let created = false;
  if (existing?.auth_user_id) {
    if (existing.is_staff) {
      throw conflict("This email belongs to a staff account. Ask your study team to use a different email for your participant account.");
    }
    const { error } = await svc.auth.admin.updateUserById(existing.auth_user_id, { password, email_confirm: true });
    if (error) throw new Error(`Could not update the login: ${error.message}`);
    userId = existing.auth_user_id;
  } else {
    const { data, error } = await svc.auth.admin.createUser({
      email: invite.email, password, email_confirm: true, user_metadata: { portal: "participant360" },
    });
    if (error || !data.user) throw new Error(`Could not create the login: ${error?.message ?? "unknown"}`);
    userId = data.user.id;
    created = true;
  }

  const { error: acceptErr } = await svc.rpc("p360_accept_invite", { p_token_hash: hash, p_auth_user_id: userId });
  if (acceptErr) {
    // Undo a login made only for this attempt, so a retry starts clean.
    if (created) await svc.auth.admin.deleteUser(userId);
    throw p360DbError(acceptErr);
  }
  // Part 47 (P47-8): the phone's time zone; diary windows that haven't started move to it. A failure here never
  // blocks the account (the site's default time zone stays in use), but it is reported.
  if (timezone) {
    const { data: acct } = await svc.from("p360_accounts").select("participant_id").eq("auth_user_id", userId).maybeSingle();
    if (acct?.participant_id) {
      const { error: tzErr } = await svc.rpc("p360_set_timezone", { p_participant: acct.participant_id, p_tz: timezone });
      if (tzErr) console.error(`Participant360: time zone not saved for ${acct.participant_id}: ${tzErr.message}`);
    }
  }
  return Response.json({ ok: true, email: invite.email });
});
