// Part 43 Step E: email the platform operators when something happens they should act on (a demo request, a new
// account from a sign-up link, a new organisation or site workspace).
//
// Recipients: ADMIN_ALERT_EMAIL (comma-separated) when set, otherwise the team inbox (owner's choice, 2026-11-05).
// An alert never fails the client's request: every error is logged and swallowed.
import { emailLayout, escapeHtml, sendEmail } from "../email";

const TEAM_INBOX = "info@trial360os.com";

function recipients(): string[] {
  const fromEnv = (process.env.ADMIN_ALERT_EMAIL ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return fromEnv.length ? fromEnv : [TEAM_INBOX];
}

/** `rows` are label/value pairs (values are escaped here); `link` is an optional path on the site, e.g. "/admin". */
export async function alertAdmins(subject: string, intro: string, rows: [string, unknown][], link?: { path: string; label: string }, origin?: string) {
  try {
    const to = recipients();
    const table = rows
      .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "")
      .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#6B7280;font-size:13px;vertical-align:top">${escapeHtml(k)}</td><td style="padding:4px 0;color:#111827;font-size:13px">${escapeHtml(v)}</td></tr>`)
      .join("");
    const button = link && origin
      ? `<p style="margin:20px 0 0"><a href="${escapeHtml(origin + link.path)}" style="background:#F97316;color:#fff;text-decoration:none;padding:9px 16px;border-radius:8px;font-size:13px">${escapeHtml(link.label)}</a></p>`
      : "";
    const html = emailLayout(subject, `<p style="color:#374151;font-size:14px;margin:0 0 12px">${escapeHtml(intro)}</p><table>${table}</table>${button}`);
    await Promise.all(to.map((addr) => sendEmail(addr, subject, html)));
  } catch (e) {
    console.error("Admin alert failed:", e);
  }
}
