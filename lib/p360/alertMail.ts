// Part 50: sends Participant360 safety-alert emails from the outbox (p360_notifications). Server only (service role).
// The email says which study and participant code need attention, the level and the deadline. It never contains the
// answers, names or any other health data (docs/part50-plan.md, P50-5).
import { serviceClient } from "@/lib/api/service";
import { emailLayout, escapeHtml, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/siteUrl";

type Claimed = {
  id: string; kind: "new" | "escalated"; recipient_email: string; attempts: number; study_code: string; participant_code: string;
  level: "urgent" | "review"; label: string; due_at: string; escalated: boolean;
};

export function alertEmail(n: Pick<Claimed, "kind" | "study_code" | "participant_code" | "level" | "due_at">, origin = SITE_URL) {
  const urgent = n.level === "urgent";
  const subject = `${n.kind === "escalated" ? "Escalated: " : ""}${urgent ? "Urgent" : "Review"} safety alert, study ${n.study_code}`;
  const due = new Date(n.due_at).toUTCString();
  const html = emailLayout(subject, `
    <p style="color:#374151;font-size:14px;line-height:1.6">A diary answer from participant <strong>${escapeHtml(n.participant_code)}</strong>
    in study <strong>${escapeHtml(n.study_code)}</strong> met a ${urgent ? "<strong>urgent</strong>" : "review"} safety rule.</p>
    ${n.kind === "escalated" ? `<p style="color:#B4232C;font-size:14px;line-height:1.6">Nobody has acknowledged it yet, so it has been escalated to you.</p>` : ""}
    <p style="color:#374151;font-size:14px;line-height:1.6">Please review it and record the outcome by ${escapeHtml(due)}.</p>
    <p><a href="${origin}/site360/participant360/alerts" style="display:inline-block;background:#C9470A;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:700">Open safety alerts</a></p>
    <p style="color:#6B7280;font-size:12px;line-height:1.5">For privacy, this email does not include the answers. Sign in to Site360 to see them.</p>`);
  return { subject, html };
}

/** Sends up to `limit` pending alert emails. Never throws: failures are recorded on the notification and retried. */
export async function sendPendingAlertEmails(limit = 50): Promise<{ sent: number; failed: number }> {
  let sent = 0, failed = 0;
  try {
    const svc = serviceClient();
    const { data, error } = await svc.rpc("p360_claim_notifications", { p_limit: limit });
    if (error) { console.error("Alert email claim failed:", error.message); return { sent, failed }; }
    for (const n of (data ?? []) as Claimed[]) {
      const mail = alertEmail(n);
      const ok = await sendEmail(n.recipient_email, mail.subject, mail.html);
      await svc.rpc("p360_mark_notification", { p_id: n.id, p_sent: ok, p_error: ok ? null : "Email could not be sent" });
      if (ok) sent++; else failed++;
    }
  } catch (e) {
    console.error("Alert email sending failed:", e instanceof Error ? e.message : e);
  }
  return { sent, failed };
}
