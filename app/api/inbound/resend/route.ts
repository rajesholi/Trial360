import { processMessage } from "@/lib/api/inbound";
import { fetchReceivedEmail, verifySvixSignature } from "@/lib/api/resend-inbound";

export const maxDuration = 300;   // Fix 1: room for classifying the attachments after the response

// Part 32d (D139): Resend's `email.received` webhook for the study intake addresses (STG-02/03). Only Resend can call
// it (signature checked against RESEND_WEBHOOK_SECRET); other event types are acknowledged and ignored.
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySvixSignature(raw, req.headers, process.env.RESEND_WEBHOOK_SECRET)) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }
  let event: { type?: string; data?: { email_id?: string } };
  try {
    event = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid event" }, { status: 400 });
  }
  if (event.type !== "email.received") return Response.json({ ignored: event.type ?? "unknown" });
  if (!event.data?.email_id) return Response.json({ error: "Missing email id" }, { status: 400 });
  try {
    const message = await fetchReceivedEmail(event.data.email_id);
    return Response.json({ results: await processMessage(message) });
  } catch (e) {
    console.error("Resend inbound email failed:", e);
    // 500 lets Resend retry; processMessage skips messages it has already logged.
    return Response.json({ error: "Processing failed" }, { status: 500 });
  }
}
