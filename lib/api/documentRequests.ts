// Part 63b (manual, no AI): request missing documents from a person in the organisation directory
// (docs/part63-plan.md). Reads and writes run as the user (RLS); the database guards status, times and audit.
// The email lists the expected records and asks the site to reply with the files to the study's intake address,
// where people file them through Document Intake. Trinity will later draft these requests (proposal_id).
import { emailLayout, escapeHtml, sendEmail } from "../email";
import type { RequestContext } from "./auth";
import { dbError, type StudyRef } from "./db";
import { forbidden, invalidRequest, notFound } from "./http";
import { inboundDomain } from "./inbound";
import { serviceClient } from "./service";

export const MAX_ITEMS = 50;
const REQ_FIELDS = "id, study_id, study_country_id, study_site_id, recipient_person_id, recipient_email, recipient_name, message, status, email_status, proposal_id, sent_by_email, created_at, fulfilled_at, cancelled_at, change_reason, document_request_items(id, placeholder_id, status, fulfilled_document_id, fulfilled_at)";

type Placeholder = { id: string; study_id: string; title: string | null; artifact_num: string; artifact_name: string | null; due_date: string | null; status: string; study_site_id: string | null; study_country_id: string | null };

export async function listRequests(ctx: RequestContext, study: StudyRef, placeholderId?: string | null) {
  let q = ctx.db.from("document_requests").select(REQ_FIELDS).eq("study_id", study.id).order("created_at", { ascending: false }).limit(200);
  if (placeholderId) {
    const { data: items, error } = await ctx.db.from("document_request_items").select("request_id").eq("placeholder_id", placeholderId);
    if (error) throw dbError(error);
    q = q.in("id", (items ?? []).map((i) => i.request_id));
  }
  const { data, error } = await q;
  if (error) throw dbError(error);
  return data ?? [];
}

/** Does the study's intake address accept mail from this sender (exact address or its domain)? */
async function replyAllowed(ctx: RequestContext, study: StudyRef, email: string) {
  const { data, error } = await ctx.db.from("intake_allowed_senders").select("sender").eq("study_id", study.id).is("removed_at", null);
  if (error) throw dbError(error);
  const e = email.toLowerCase(), domain = e.split("@")[1];
  return (data ?? []).some((s) => { const v = String(s.sender).toLowerCase(); return v === e || v === domain; });
}

async function intakeAddress(ctx: RequestContext, study: StudyRef) {
  const domain = inboundDomain();
  if (!domain) return null;
  const { data, error } = await ctx.db.from("study_intake_addresses").select("alias, enabled").eq("study_id", study.id).maybeSingle();
  if (error) throw dbError(error);
  return data?.enabled ? `${data.alias}@${domain}` : null;
}

function emailHtml(o: { name: string | null; sender: string; studyCode: string; message: string | null; items: Placeholder[]; siteLabel: Map<string, string>; intake: string | null }) {
  const rows = o.items.map((p) => `<li style="margin:4px 0"><strong>${escapeHtml(p.title || p.artifact_name || p.artifact_num)}</strong> (${escapeHtml(p.artifact_num)})${p.study_site_id && o.siteLabel.get(p.study_site_id) ? `, ${escapeHtml(o.siteLabel.get(p.study_site_id))}` : ""}${p.due_date ? `, due ${escapeHtml(p.due_date)}` : ""}</li>`).join("");
  const how = o.intake
    ? `Please reply with the documents attached, or send them to <strong>${escapeHtml(o.intake)}</strong>. They go to the study team's Document Intake for checking and filing.`
    : `Please send the documents to ${escapeHtml(o.sender)}.`;
  return emailLayout(`Documents requested for study ${escapeHtml(o.studyCode)}`, `
    <p style="color:#374151;font-size:14px;line-height:1.6">${o.name ? `Dear ${escapeHtml(o.name)},` : "Hello,"}</p>
    <p style="color:#374151;font-size:14px;line-height:1.6">The study team for <strong>${escapeHtml(o.studyCode)}</strong> is missing the following documents:</p>
    <ul style="color:#374151;font-size:14px;line-height:1.5;padding-left:20px">${rows}</ul>
    ${o.message ? `<p style="color:#374151;font-size:14px;line-height:1.6;white-space:pre-wrap">${escapeHtml(o.message)}</p>` : ""}
    <p style="color:#374151;font-size:14px;line-height:1.6">${how}</p>
    <p style="color:#6B7280;font-size:12px;line-height:1.5">Sent by ${escapeHtml(o.sender)} through TMF360. Please do not include patient-identifying information.</p>`);
}

export async function createRequest(ctx: RequestContext, study: StudyRef, body: { placeholder_ids: string[]; person_id: string; message?: string | null; proposal_id?: string | null }) {
  const ids = [...new Set(body.placeholder_ids)];
  if (!ids.length || ids.length > MAX_ITEMS) throw invalidRequest(`Choose 1 to ${MAX_ITEMS} expected records`);
  const { data: phs, error: pErr } = await ctx.db.from("placeholders")
    .select("id, study_id, title, artifact_num, artifact_name, due_date, status, study_site_id, study_country_id").in("id", ids);
  if (pErr) throw dbError(pErr);
  const found = (phs ?? []) as Placeholder[];
  if (found.length !== ids.length || found.some((p) => p.study_id !== study.id)) throw notFound("One or more expected records were not found in this study");
  if (found.some((p) => p.status !== "open")) throw invalidRequest("Only open expected records can be requested");

  const { data: person, error: perr } = await ctx.db.from("persons").select("id, given_name, family_name, email, status").eq("id", body.person_id).eq("org_id", study.org_id).maybeSingle();
  if (perr) throw dbError(perr);
  if (!person) throw notFound("Person not found in your organisation's directory");
  if (!person.email) throw invalidRequest("This person has no email address in the directory");
  const name = [person.given_name, person.family_name].filter(Boolean).join(" ") || null;

  const sites = new Set(found.map((p) => p.study_site_id)), countries = new Set(found.map((p) => p.study_country_id));
  const { data: req, error } = await ctx.db.from("document_requests").insert([{
    org_id: study.org_id, study_id: study.id, study_site_id: sites.size === 1 ? [...sites][0] : null, study_country_id: countries.size === 1 ? [...countries][0] : null,
    recipient_person_id: person.id, recipient_email: person.email, recipient_name: name, message: body.message?.trim() || null,
    proposal_id: body.proposal_id ?? null, sent_by_email: ctx.user.email,
  }]).select("id").single();
  if (error) throw error.code === "42501" ? forbidden("You can't send document requests in this study") : dbError(error);
  const { error: iErr } = await ctx.db.from("document_request_items").insert(ids.map((placeholder_id) => ({ org_id: study.org_id, request_id: req.id, placeholder_id })));
  if (iErr) throw dbError(iErr);

  const { data: siteRows } = await ctx.db.from("study_sites").select("id, site_number, display_name").eq("study_id", study.id);
  const siteLabel = new Map((siteRows ?? []).map((s) => [s.id as string, `site ${s.site_number}${s.display_name ? ` (${s.display_name})` : ""}`]));
  const intake = await intakeAddress(ctx, study);
  const sent = await sendEmail(person.email, `Documents requested for study ${study.study_id}`,
    emailHtml({ name, sender: ctx.user.email ?? "the study team", studyCode: study.study_id, message: body.message?.trim() || null, items: found, siteLabel, intake }));
  const { error: sErr } = await ctx.db.from("document_requests").update({ email_status: sent ? "sent" : "failed" }).eq("id", req.id);
  if (sErr) throw dbError(sErr);

  const { data: full, error: fErr } = await ctx.db.from("document_requests").select(REQ_FIELDS).eq("id", req.id).single();
  if (fErr) throw dbError(fErr);
  return { request: full, intake_address: intake, reply_accepted: intake ? await replyAllowed(ctx, study, person.email) : null };
}

export async function cancelRequest(ctx: RequestContext, id: string, reason: string) {
  const { data, error } = await ctx.db.from("document_requests").update({ status: "cancelled", change_reason: reason })
    .eq("id", id).eq("status", "open").select("id").maybeSingle();
  if (error) throw error.code === "23514" ? invalidRequest(error.message) : dbError(error);
  if (!data) throw notFound("No open document request with that id that you can change");
  // Items close with the request (users can't write items; the user's own cancel above proved the right to do this).
  const { error: iErr } = await serviceClient().from("document_request_items").update({ status: "cancelled" }).eq("request_id", id).eq("status", "open");
  if (iErr) throw dbError(iErr);
  return data;
}
