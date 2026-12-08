// Part 32d (D139): Resend receiving → Part 14e intake email. Resend posts an `email.received` event signed the Svix
// way (headers svix-id / svix-timestamp / svix-signature, HMAC-SHA256 over "<id>.<timestamp>.<raw body>" with the
// base64 key after "whsec_"). The event carries only the email id; the message and its attachments (temporary
// download URLs) are fetched from the Resend API and handed to processMessage unchanged.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { InboundMessage } from "./inbound";

const API = "https://api.resend.com";

export function verifySvixSignature(rawBody: string, headers: Headers, secret: string | undefined, now = Date.now()): boolean {
  const id = headers.get("svix-id"), ts = headers.get("svix-timestamp"), sigs = headers.get("svix-signature");
  if (!secret || !id || !ts || !sigs) return false;
  const seconds = Number(ts);
  if (!Number.isFinite(seconds) || Math.abs(now - seconds * 1000) > 5 * 60 * 1000) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest();
  return sigs.split(" ").some((s) => {
    const [version, value] = s.split(",");
    if (version !== "v1" || !value) return false;
    const got = Buffer.from(value, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

type ReceivedEmail = { from: string; to: string[] | string; subject?: string | null; message_id?: string | null };
type ReceivedAttachment = { filename: string; content_type?: string | null; content_disposition?: string | null; download_url: string };

async function resendGet<T>(path: string, fetcher: typeof fetch): Promise<T> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set");
  const res = await fetcher(`${API}${path}`, { headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`Resend ${path} answered ${res.status}`);
  return res.json() as Promise<T>;
}

/** Fetches one received email and its attachments as the intake message format of Part 14e. */
export async function fetchReceivedEmail(emailId: string, fetcher: typeof fetch = fetch): Promise<InboundMessage> {
  if (!/^[0-9a-f-]{36}$/i.test(emailId)) throw new Error("Unexpected email id");
  const [email, atts] = await Promise.all([
    resendGet<ReceivedEmail>(`/emails/receiving/${emailId}`, fetcher),
    resendGet<{ data: ReceivedAttachment[] }>(`/emails/receiving/${emailId}/attachments`, fetcher),
  ]);
  return {
    message_id: email.message_id ?? emailId,
    from: email.from,
    to: email.to,
    subject: email.subject ?? undefined,
    // Inline images (logos, signatures in the e-mail body) are not documents.
    attachments: (atts.data ?? []).filter((a) => a.content_disposition !== "inline")
      .map((a) => ({ filename: a.filename, content_type: a.content_type ?? undefined, url: a.download_url })),
  };
}
