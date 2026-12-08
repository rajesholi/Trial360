// Part 52: sends Participant360 reminder emails from the outbox (participant_notifications). Server only (service role).
// The email says only that an entry is ready (or closes soon) and links to the portal. It never names the study, the
// questionnaire, the condition or any answers (docs/part52-plan.md, P52-5). English or Spanish by the participant's language.
import { serviceClient } from "@/lib/api/service";
import { escapeHtml, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/siteUrl";

type Claimed = { id: string; kind: "ready" | "closing"; recipient_email: string; lang: string; window_end: string; time_zone: string };

const TEXT = {
  en: {
    subject: "You have a study entry to complete",
    ready: "You have a new entry to complete in your study portal.",
    closing: (t: string) => `You still have an entry to complete in your study portal. It closes at ${t}.`,
    button: "Open my portal",
    footer: "Replies to this email are not read. To stop reminders, switch them off in Settings in your portal. If you have questions, contact your study team.",
    heading: "Your study portal",
  },
  es: {
    subject: "Tiene una entrada del estudio por completar",
    ready: "Tiene una nueva entrada por completar en su portal del estudio.",
    closing: (t: string) => `Todavía tiene una entrada por completar en su portal del estudio. Se cierra a las ${t}.`,
    button: "Abrir mi portal",
    footer: "Las respuestas a este correo no se leen. Para dejar de recibir recordatorios, desactívelos en Ajustes en su portal. Si tiene preguntas, comuníquese con su equipo del estudio.",
    heading: "Su portal del estudio",
  },
};

function closingTime(iso: string, tz: string, lang: "en" | "es"): string {
  try {
    return new Intl.DateTimeFormat(lang === "es" ? "es" : "en-US", { hour: "numeric", minute: "2-digit", timeZone: tz, timeZoneName: "short" }).format(new Date(iso));
  } catch {
    return new Date(iso).toUTCString();
  }
}

export function reminderEmail(n: Pick<Claimed, "kind" | "lang" | "window_end" | "time_zone">, origin = SITE_URL) {
  const lang = n.lang === "es" ? "es" : "en";
  const t = TEXT[lang];
  const line = n.kind === "closing" ? t.closing(closingTime(n.window_end, n.time_zone, lang)) : t.ready;
  const html = `<div style="font-family:'Reddit Sans',Arial,sans-serif;max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E3E6EE;border-radius:16px;overflow:hidden">
  <div style="background:#1C2748;padding:20px 28px"><div style="color:#FFFFFF;font-size:17px;font-weight:700">${escapeHtml(t.heading)}</div></div>
  <div style="padding:24px 28px">
    <p style="color:#1F2B4D;font-size:16px;line-height:1.6;margin:0 0 18px">${escapeHtml(line)}</p>
    <p style="margin:0 0 22px"><a href="${origin}/participant360" style="display:inline-block;background:#C9470A;color:#FFFFFF;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:700;font-size:15px">${escapeHtml(t.button)}</a></p>
    <p style="color:#5F6784;font-size:12.5px;line-height:1.5;margin:0">${escapeHtml(t.footer)}</p>
  </div></div>`;
  return { subject: t.subject, html };
}

/** Sends up to `limit` due reminders. Never throws: failures are recorded on the outbox row and retried. */
export async function sendDueReminders(limit = 100): Promise<{ sent: number; failed: number }> {
  let sent = 0, failed = 0;
  try {
    const svc = serviceClient();
    const { data, error } = await svc.rpc("p360_claim_reminders", { p_limit: limit });
    if (error) { console.error("Reminder claim failed:", error.message); return { sent, failed }; }
    for (const n of (data ?? []) as Claimed[]) {
      const mail = reminderEmail(n);
      const ok = await sendEmail(n.recipient_email, mail.subject, mail.html);
      await svc.rpc("p360_mark_reminder", { p_id: n.id, p_sent: ok, p_error: ok ? null : "Email could not be sent" });
      if (ok) sent++; else failed++;
    }
  } catch (e) {
    console.error("Reminder sending failed:", e instanceof Error ? e.message : e);
  }
  return { sent, failed };
}
