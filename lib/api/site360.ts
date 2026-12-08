// Part 62: Site360 database functions raise short keys; this turns them into the API's error model with plain words.
import { ApiError, conflict, forbidden, invalidRequest, notFound } from "@/lib/api/http";

const MESSAGES: Record<string, () => ApiError> = {
  not_found: () => notFound(),
  forbidden: () => forbidden("Your role can view this but not record changes"),
  reason_required: () => invalidRequest("Give a reason of at least 3 characters"),
  item_name_required: () => invalidRequest("Enter the product name"),
  item_retired: () => invalidRequest("This item is retired; nothing more can be recorded for it"),
  bad_event_date: () => invalidRequest("Enter the date it happened (today or earlier)"),
  bad_quantity: () => invalidRequest("Enter a quantity above zero"),
  bad_type: () => invalidRequest("Choose what happened"),
  participant_required: () => invalidRequest("Choose the participant"),
  participant_not_in_study: () => invalidRequest("That participant is not in this study at your site"),
  participant_not_allowed: () => invalidRequest("Only dispensing and returns name a participant"),
  item_expired: () => invalidRequest("This lot had expired on that date and cannot be dispensed"),
  balance_negative: () => invalidRequest("That is more than the site has on hand"),
  // Part 64a: delegation log
  staff_not_at_site: () => invalidRequest("This person is not an active user of your site"),
  staff_not_on_team: () => invalidRequest("Add this person to the study team first"),
  bad_tasks: () => invalidRequest("Choose at least one task from the list"),
  other_task_required: () => invalidRequest("Describe the other task (at least 3 characters)"),
  bad_dates: () => invalidRequest("Enter a start date, and an end date on or after it"),
  delegation_exists: () => invalidRequest("This person already has a delegation for this study. End it first, then add the new one"),
  pi_only: () => forbidden("Only the study's PI can sign the delegation log"),
  proof_expired: () => forbidden("Your password confirmation has expired or was already used. Enter your password again"),
  delegation_ended: () => invalidRequest("This delegation has already ended"),
  already_signed: () => invalidRequest("This delegation is already signed"),
  // Part 65b: consent and withdrawal
  form_not_approved: () => invalidRequest("Choose an Approved consent form from this study's ISF (Blank Forms)"),
  signed_date_invalid: () => invalidRequest("Enter the date the consent was signed (today or earlier)"),
  signed_before_form: () => invalidRequest("That date is before this form version took effect. Check the form and the date"),
  consent_by_required: () => invalidRequest("Enter the name of the person who took consent"),
  bad_participant: () => invalidRequest("Check the participant details"),
  code_in_use: () => conflict("Another participant at this site already has that code"),
  participant_ended: () => conflict("This participant's participation has ended, so re-consent can't be requested"),
  bad_withdrawal: () => conflict("That kind of withdrawal isn't possible from the participant's current status. Refresh the page"),
  use_withdrawal: () => invalidRequest("Use Record withdrawal to withdraw a participant"),
  // Part 65c: participant logs
  forbidden_log: () => forbidden("Only site staff (Site Coordinator, Investigator, PI, Regulatory, System Administrator) can view, print or export participant logs"),
  bad_export: () => invalidRequest("The export could not be recorded"),
  // Part 65d: edit participant details
  bad_email: () => invalidRequest("Enter a valid email address"),
  email_locked: () => conflict("The email can't change: this participant already has a Participant360 login. Ask them to keep using it, or contact support"),
  no_change: () => invalidRequest("Nothing was changed"),
  // Part 62d: support tickets
  ticket_title_required: () => invalidRequest("Enter a subject (at least 3 characters)"),
  ticket_description_required: () => invalidRequest("Describe the problem (at least 10 characters)"),
  bad_priority: () => invalidRequest("Choose a priority"),
  ticket_limit: () => new ApiError("rate_limited", "Your site has raised 20 tickets today. Email info@trial360os.com if it is urgent"),
  // Part 68: source documents
  plan_name_required: () => invalidRequest("Give the source documents a name (at least 2 characters)"),
  plan_exists: () => conflict("This study already has source documents at your site. Refresh the page"),
  not_draft: () => conflict("Only a draft can be changed. Start a new draft to make changes"),
  stale_version: () => conflict("Someone else saved this draft after you opened it. Refresh the page and make your change again"),
  bad_content: () => invalidRequest("The source documents could not be read. Refresh the page and try again"),
  draft_exists: () => conflict("There is already a draft. Open it, or discard it first"),
  plan_empty: () => invalidRequest("Add at least one visit before approval"),
  not_approved: () => conflict("Only approved source documents can be filed in the ISF"),
  ai_off: () => forbidden("AI drafts of source documents are switched off for this site"),
  // Part 69a: protocol deviations
  description_required: () => invalidRequest("Describe the deviation (at least 5 characters)"),
  bad_category: () => invalidRequest("Choose a category"),
  bad_severity: () => invalidRequest("Choose Major or Minor"),
  bad_deviation_date: () => invalidRequest("Enter the date the deviation happened (today or earlier)"),
  ae_not_in_study: () => invalidRequest("That AE is not in this study at your site"),
  ae_other_participant: () => invalidRequest("That AE belongs to a different participant"),
  deviation_locked: () => conflict("Only an Open or Under review deviation can be edited. Reopen it first"),
  stale_record: () => conflict("Someone else changed this after you opened it. Refresh the page and try again"),
  bad_status: () => conflict("That status change isn't possible from the current status. Refresh the page"),
  note_required: () => invalidRequest("Add a note of at least 3 characters"),
  // Part 69b: participant visits
  schedule_not_approved: () => invalidRequest("This study has no approved visit schedule yet"),
  bad_action: () => invalidRequest("Choose what happened"),
  too_long: () => invalidRequest("Keep the reason and note under 1000 characters"),
  bad_visit_date: () => invalidRequest("Enter an appointment date from today on"),
  bad_done_date: () => invalidRequest("Enter the date the visit happened (today or earlier)"),
  // Fix 29: the server's single-use visit window proof is missing, used or older than 5 minutes.
  visit_proof_expired: () => conflict("This visit's dates could not be confirmed. Refresh the page and try again"),
  visit_done: () => conflict("This visit is already recorded as done. To change it, void the record with a reason first"),
  // Part 69e: summary preference
  bad_pref: () => invalidRequest("Choose on or off"),
  bad_day: () => invalidRequest("Your computer's date looks wrong. Check it and refresh the page"),
  // Part 69d: tasks
  task_title_required: () => invalidRequest("Give the task a title (at least 3 characters)"),
  task_closed: () => conflict("This task is no longer open. Reopen a completed task first; a cancelled task stays cancelled"),
  bad_due_date: () => invalidRequest("Enter a due date"),
  // Part 62c: safety reporting
  ae_locked: () => conflict("This event is closed or voided. Reopen it first to change it"),
  ae_description_required: () => invalidRequest("Describe the event (at least 3 characters)"),
  bad_ae_number: () => invalidRequest("Use letters, numbers, dots, dashes or slashes for the AE number (up to 40)"),
  ae_number_in_use: () => conflict("Another event in this study already has that AE number"),
  bad_onset_date: () => invalidRequest("Enter an onset date that is today or earlier"),
  bad_ae_value: () => invalidRequest("Choose a value from the list"),
  sae_category_required: () => invalidRequest("Choose why the event is serious"),
  awareness_required: () => invalidRequest("Enter when the site became aware of the SAE (not in the future)"),
  awareness_before_onset: () => invalidRequest("The site can't become aware of the event before it started"),
  awareness_after_notified: () => invalidRequest("The awareness time can't be after the sponsor was notified. Correct the notification first"),
  not_serious: () => invalidRequest("Only a serious event (SAE) is reported to the sponsor within 24 hours"),
  bad_notified_at: () => invalidRequest("Enter when the sponsor was told: after the site became aware, and not in the future"),
  outcome_required: () => invalidRequest("Record the outcome before closing the event (Edit)"),
  sponsor_not_notified: () => invalidRequest("Record that the sponsor was notified before closing this SAE"),
  // Part 62b: monitoring visits
  bad_visit_type: () => invalidRequest("Choose the visit type"),
  bad_monitoring_date: () => invalidRequest("Enter a planned date within the next 3 years"),
  visit_locked: () => conflict("This visit is completed or cancelled, so it can't be changed"),
  bad_actual_date: () => invalidRequest("Enter the date the visit took place (today or earlier)"),
  findings_required: () => invalidRequest("Summarise what the monitor found (at least 3 characters)"),
  bad_letter_date: () => invalidRequest("Enter when the follow-up letter arrived: on or after the visit, and not in the future"),
  visit_cancelled: () => conflict("This visit was cancelled. Add the item to another visit"),
  item_closed: () => conflict("This action item is closed. Reopen it first to change it"),
  item_description_required: () => invalidRequest("Describe the action item (at least 3 characters)"),
  resolution_required: () => invalidRequest("Say how the item was resolved (at least 3 characters)"),
  // Part 70: Site Activation checklist
  activation_item_required: () => invalidRequest("Describe the checklist item (at least 3 characters)"),
  checklist_exists: () => conflict("This study already has checklist items. Add items one at a time instead"),
  initials_required: () => invalidRequest("Enter the reviewer's initials"),
  bad_initials: () => invalidRequest("Initials: letters only, up to 10 characters (for example JD)"),
  item_not_applicable: () => conflict("This item is marked not applicable. Restore it first to change it"),
};

export function site360DbError(error: { message?: string; code?: string; details?: string | null } | null): ApiError | Error {
  const key = (error?.message ?? "").trim();
  const make = MESSAGES[key];
  if (make) {
    const err = make();
    if (key === "balance_negative" && error?.details) return new ApiError(err.code, `${err.message} (on hand: ${error.details}).`);
    return err;
  }
  if (error?.code === "42501") return forbidden("Your role can view this but not record changes");
  // Part 69b: two people saving the same record at once (one live record per visit occurrence).
  if (error?.code === "23505") return conflict("Someone else saved this at the same time. Refresh the page and check it");
  return new Error(`Site360 database error: ${key || "unknown"}`);
}
