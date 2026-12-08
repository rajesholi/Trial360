// Participant360 server helpers (Part 45, docs/part45-plan.md). Participant360 only: it reads participants and
// studies through its own database functions and writes nothing outside its own tables (agent-isolation rule).
import { ApiError, conflict, forbidden, gone, invalidRequest, notFound } from "./http";
import { escapeHtml } from "../email";

export type P360Lang = "en" | "es";

/** Database error keys raised by the p360_* functions, mapped to the API error the browser sees. */
const DB_ERRORS: Record<string, () => ApiError> = {
  not_found: () => notFound(),
  unknown: () => notFound("This link is not valid. Ask your study team for a new one."),
  gone: () => gone("This link has already been used or has expired. Ask your study team for a new one."),
  not_enrolled: () => conflict("Only participants who are Enrolled or Active can be invited."),
  // Fix 19: Site360 participant status changes.
  use_withdrawal: () => invalidRequest("Use Record withdrawal to withdraw a participant, so the kind of withdrawal is recorded."),
  bad_status_change: () => conflict("That status change isn't allowed from the participant's current status. Refresh the page and try again."),
  no_email: () => invalidRequest("Add the participant's email address in Site360 before inviting them."),
  already_active: () => conflict("This participant already has an active account. They can use \"Forgot password\" on the sign-in page."),
  account_disabled: () => conflict("This participant's account is disabled."),
  login_in_use: () => conflict("This email is already linked to another participant. Contact your study team."),
  bad_token: () => invalidRequest("Invalid invite token."),
  participation_ended: () => conflict("Your participation in this study has ended, so no more entries can be saved."),
  already_submitted: () => conflict("You have already completed this entry."),
  window_closed: () => conflict("The time to complete this entry has passed."),
  not_open: () => conflict("This entry is not open yet."),
  bad_payload: () => invalidRequest("The answers could not be read. Please try again."),
  missing_answer: () => invalidRequest("Please answer every required question."),
  out_of_range: () => invalidRequest("One of the answers is outside the allowed range."),
  // Part 46: answers and the questionnaire library.
  answer_not_expected: () => invalidRequest("An answer was given to a question that should be skipped. Please go back and check your answers."),
  bad_answer: () => invalidRequest("One of the answers is not in the expected form."),
  forbidden: () => forbidden("Your role can't do this. Questionnaires are built by Site Coordinators and Investigators, and published only by an Investigator or PI."),
  bad_questionnaire: () => invalidRequest("The questionnaire can't be saved."),
  bad_name: () => invalidRequest("Give the questionnaire a name (up to 200 characters)."),
  version_frozen: () => conflict("This version is published or closed, so it can't be changed. Start a new version instead."),
  draft_exists: () => conflict("This questionnaire already has a draft. Finish or discard it first."),
  reason_required: () => invalidRequest("Give a reason."),
  copyright_missing: () => invalidRequest("Add the copyright owner (or \"Own / public domain\") before publishing."),
  licence_expired: () => conflict("The licence for this questionnaire has expired. Update the licence details before publishing."),
  no_questions: () => invalidRequest("Add at least one question before publishing."),
  translation_missing: () => invalidRequest("Spanish is switched on for this questionnaire, but some questions have no Spanish text."),
  not_published: () => conflict("Only a published version can be retired."),
  // Part 47: schedules.
  version_not_published: () => conflict("Choose a published questionnaire version from your library."),
  bad_timezone: () => invalidRequest("Choose a valid time zone."),
  bad_schedule: () => invalidRequest("The schedule is not valid. Check the number of windows, the days and the hours open."),
  schedule_locked: () => conflict("This schedule is active or closed, so it can't be changed. End it and set up a new one."),
  not_active: () => conflict("Only an active schedule can be ended."),
  // Part 48: follow-up.
  forbidden_followup: () => forbidden("Your role can't record follow-ups. Site Coordinators, Investigators and PIs can."),
  forbidden_pi_review: () => forbidden("Only an Investigator or PI can record a PI review."),
  not_missing: () => conflict("This entry isn't missed (it may have been completed offline since). Refresh the page."),
  already_followed_up: () => conflict("Someone has already recorded a follow-up for this entry. Refresh the page."),
  bad_followup: () => invalidRequest("Choose a reason and how you contacted the participant."),
  note_required: () => invalidRequest("Add a note (at least 3 characters)."),
  // Part 49: site entry and suggested deviations.
  forbidden_site_entry: () => forbidden("Your role can't enter answers for participants. Site Coordinators, Investigators and PIs can."),
  bad_site_entry: () => invalidRequest("Choose how the participant gave their answers."),
  answered_outside_window: () => invalidRequest("The time the participant answered must be inside the entry's window, and not in the future."),
  forbidden_deviation: () => forbidden("Your role can't review deviations. Site Coordinators, Investigators and PIs can."),
  not_suggested: () => conflict("This deviation has already been reviewed. Refresh the page."),
  bad_decision: () => invalidRequest("Choose confirm or dismiss."),
  // Part 50: safety alerts.
  forbidden_alert_setup: () => forbidden("Only an Investigator or PI can change alert settings and rules."),
  bad_alert_settings: () => invalidRequest("Choose an owner and a different backup from this site's staff, and hours between 1 and 24 (escalation) and 1 and 168 (deadline)."),
  bad_alert_rule: () => invalidRequest("The rule doesn't suit the question: use a number for number questions, yes or no for yes/no questions, and one of the listed answers for choice questions."),
  rule_retired: () => conflict("This rule is already retired."),
  // Part 57: participant settings of a questionnaire version.
  bad_view_period: () => invalidRequest("The view period must be 0 to 90 days."),
  // Part 58: personal reminder timing.
  reminders_not_on: () => conflict("Switch email reminders on for this study first."),
  // Part 56: AI pre-visit brief.
  forbidden_ai_setting: () => forbidden("Only an Investigator or PI can switch AI on or off."),
  terms_not_confirmed: () => invalidRequest("Confirm that the AI provider terms are in place before switching AI on."),
  ai_off: () => conflict("AI is switched off for your site. An Investigator or PI can switch it on."),
  forbidden_alert: () => forbidden("Your role can't work on alerts. Site Coordinators, Investigators and PIs can."),
  alert_closed: () => conflict("This alert is already closed. Refresh the page."),
  already_acknowledged: () => conflict("Someone has already acknowledged this alert. Refresh the page."),
  bad_outcome: () => invalidRequest("Choose the outcome."),
  // Part 51: corrections.
  forbidden_correction: () => forbidden("Your role can't raise corrections. Site Coordinators, Investigators and PIs can."),
  correction_pending: () => conflict("There is already a correction waiting for a decision on this entry."),
  bad_noticed_on: () => invalidRequest("The date the mistake was noticed can't be before the entry or in the future."),
  bad_correction: () => invalidRequest("Choose the question to correct and the correct answer."),
  no_change: () => invalidRequest("The correct answer is the same as the current one."),
  correction_too_late: () => conflict("The time to report a mistake on this entry has passed. Contact your study team."),
  source_required: () => invalidRequest("Add the source: when you spoke with the participant and what they said (at least 10 characters)."),
  late_reason_required: () => invalidRequest("This entry is past the study's time limit for corrections. Say why it wasn't raised sooner."),
  forbidden_correction_decision: () => forbidden("Only an Investigator or PI can decide on corrections."),
  own_correction: () => forbidden("You raised this correction, so another Investigator or PI must decide on it."),
  correction_decided: () => conflict("This correction has already been decided. Refresh the page."),
  bad_correction_days: () => invalidRequest("Choose between 1 and 60 days."),
  // Part 52: reminders.
  forbidden_reminder_settings: () => forbidden("Only an Investigator or PI can change reminder settings."),
  bad_reminder_settings: () => invalidRequest("Check the reminder settings: closing reminder 0 to 24 hours, daily limit 1 to 10, quiet hours as HH:MM."),
  reminder_approval_required: () => invalidRequest("Add the ethics or IRB approval reference (at least 3 characters) and its date (not in the future) before switching reminders on."),
};

const WITH_DETAIL = new Set(["missing_answer", "out_of_range", "answer_not_expected", "bad_answer", "bad_questionnaire"]);

/** Turns a Supabase RPC error from a p360_* function into an ApiError; anything unexpected stays a 500. */
export function p360DbError(error: { message?: string; details?: string | null } | null): ApiError | Error {
  const key = (error?.message ?? "").trim();
  const make = DB_ERRORS[key];
  if (!make) return new Error(`Participant360 database error: ${key || "unknown"}`);
  const err = make();
  if (key === "bad_questionnaire" && error?.details) {
    return new ApiError(err.code, `${err.message} ${error.details}.`, { problems: [error.details] });
  }
  if (WITH_DETAIL.has(key) && error?.details) {
    return new ApiError(err.code, err.message, { question: error.details });
  }
  return err;
}

/** "jane.doe@example.com" → "j•••@example.com": enough for a person to recognise their own address. */
export function maskEmail(email: string | null | undefined): string {
  const value = (email ?? "").trim();
  const at = value.indexOf("@");
  if (at < 1) return "";
  return `${value[0]}•••${value.slice(at)}`;
}

/** Password rule for participant accounts: 10 to 72 characters, with at least one letter and one number. */
export function passwordProblem(password: string, lang: P360Lang = "en"): string | null {
  const es = lang === "es";
  if (password.length < 10) return es ? "Use al menos 10 caracteres." : "Use at least 10 characters.";
  if (password.length > 72) return es ? "Use 72 caracteres o menos." : "Use 72 characters or fewer.";
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return es ? "Incluya al menos una letra y un número." : "Include at least one letter and one number.";
  }
  return null;
}

const INVITE_TEXT = {
  en: {
    subject: "Set up your study portal account",
    title: "Your study portal is ready",
    hello: (name: string) => (name ? `Hello ${name},` : "Hello,"),
    body: "Your study team has invited you to Participant360, where you complete your study diary and see what is due.",
    button: "Set up my account",
    expiry: (date: string) => `This link works once and expires on ${date}.`,
    ignore: "If you were not expecting this email, you can ignore it. Contact your study team with any questions.",
  },
  es: {
    subject: "Configure su cuenta del portal del estudio",
    title: "Su portal del estudio está listo",
    hello: (name: string) => (name ? `Hola ${name}:` : "Hola:"),
    body: "Su equipo del estudio le invitó a Participant360, donde completa su diario del estudio y ve lo que tiene pendiente.",
    button: "Configurar mi cuenta",
    expiry: (date: string) => `Este enlace funciona una sola vez y vence el ${date}.`,
    ignore: "Si no esperaba este correo, puede ignorarlo. Comuníquese con su equipo del estudio si tiene preguntas.",
  },
} as const;

/** The invite email (subject + HTML). All values are escaped here. */
export function inviteEmail(opts: { lang: P360Lang; firstName: string; link: string; expiresAt: string }) {
  const t = INVITE_TEXT[opts.lang];
  const date = new Date(opts.expiresAt).toLocaleDateString(opts.lang === "es" ? "es-US" : "en-US",
    { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  const p = "color:#1F2933;font-size:15px;line-height:1.6;margin:0 0 14px";
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;background:#fff;border:1px solid #E5EDF6;border-radius:16px;overflow:hidden">
  <div style="background:#062B63;padding:22px 32px"><div style="color:#fff;font-size:18px;font-weight:700">Participant360</div></div>
  <div style="padding:28px 32px">
    <h1 style="color:#062B63;font-size:20px;margin:0 0 16px">${escapeHtml(t.title)}</h1>
    <p style="${p}">${escapeHtml(t.hello(opts.firstName))}</p>
    <p style="${p}">${escapeHtml(t.body)}</p>
    <p style="margin:22px 0"><a href="${escapeHtml(opts.link)}" style="background:#062B63;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:700;font-size:15px;display:inline-block">${escapeHtml(t.button)}</a></p>
    <p style="${p}">${escapeHtml(t.expiry(date))}</p>
    <p style="color:#55719C;font-size:13px;line-height:1.6;margin:0">${escapeHtml(t.ignore)}</p>
  </div>
</div>`;
  return { subject: t.subject, html };
}

/** The site's own address for links in emails (works on preview deployments and locally). */
export function originOf(req: Request): string {
  return process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
}
