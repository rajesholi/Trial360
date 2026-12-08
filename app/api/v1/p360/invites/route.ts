import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { newInviteToken } from "@/lib/api/invitations";
import { inviteEmail, maskEmail, originOf, p360DbError } from "@/lib/api/p360";
import { sendEmail } from "@/lib/email";

const schema = z.object({
  participant_id: z.string().uuid(),
  language: z.enum(["en", "es"]).optional(),
});

// Site staff: invite an Enrolled or Active participant to Participant360 (Part 45, P45-1). The database function
// checks the caller can work with this participant, records the invite and writes the audit entry.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { token, hash } = newInviteToken();

  const { data, error } = await ctx.db.rpc("p360_prepare_invite", {
    p_participant: body.participant_id, p_token_hash: hash, p_language: body.language ?? "en",
  });
  if (error) throw p360DbError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    { participant_code: string; full_name: string | null; email: string; language: "en" | "es"; expires_at: string } | undefined;
  if (!row) throw new Error("Invite was not recorded");

  const link = `${originOf(req)}/participant360/activate?token=${encodeURIComponent(token)}`;
  const firstName = (row.full_name ?? "").trim().split(/\s+/)[0] ?? "";
  const mail = inviteEmail({ lang: row.language, firstName, link, expiresAt: row.expires_at });
  const sent = await sendEmail(row.email, mail.subject, mail.html);

  return Response.json({
    ok: true,
    email_sent: sent,
    sent_to: maskEmail(row.email),
    expires_at: row.expires_at,
    // Only when the email could not be sent, so the coordinator can hand the link over in person.
    link: sent ? undefined : link,
  });
});
