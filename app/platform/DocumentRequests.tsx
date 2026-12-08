"use client";
// Part 63b (manual, no AI): request a missing document from a person in the organisation directory, and see the
// requests already sent for an expected record. Shown inside the expected-record (placeholder) panel.
// Writes go through /api/v1/studies/:id/document-requests and /api/v1/document-requests/:id/cancel.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

const C = {
  ink: "#1F2B4D", inkSoft: "#4A5370", inkFaint: "#5F6784", muted: "#8A91A8",
  orange: "#C9470A", peach: "#FDF3EC", peachBorder: "#F6D3BC",
  bgCard: "#FFFFFF", bgSoft: "#F7F7FA", border: "#E3E6EE", borderStrong: "#CBD0DB", divider: "#EEF0F5",
  green: "#1F7A4A", greenLight: "#E3F4EA", red: "#B4232C", redLight: "#FDECEC", amber: "#93590A", amberLight: "#FFF4E0",
  blue: "#2349A8", blueLight: "#EAF0FD", white: "#FFFFFF", overlay: "rgba(31,43,77,0.45)",
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const BTN = "linear-gradient(180deg,#E2652B 0%,#C9480F 100%)";
const MAX_MESSAGE = 4000;

type Person = { id: string; given_name: string | null; family_name: string | null; email: string | null };
type Request = {
  id: string; recipient_email: string; recipient_name: string | null; message: string | null; status: "open" | "fulfilled" | "cancelled";
  email_status: "not_sent" | "sent" | "failed"; sent_by_email: string | null; created_at: string; fulfilled_at: string | null;
  cancelled_at: string | null; change_reason: string | null;
};
type Sent = { request: Request; intake_address: string | null; reply_accepted: boolean | null };

const badge = (text: string, color: string, bg: string) => (
  <span style={{ fontSize: "11px", fontWeight: 700, padding: "2px 9px", borderRadius: "999px", color, background: bg, whiteSpace: "nowrap" }}>{text}</span>
);
const statusBadge = (r: Request) => r.status === "fulfilled" ? badge("Received", C.green, C.greenLight)
  : r.status === "cancelled" ? badge("Cancelled", C.inkFaint, C.bgSoft)
  : r.email_status === "failed" ? badge("Email not sent", C.red, C.redLight) : badge("Waiting", C.amber, C.amberLight);
const pill = (primary: boolean): React.CSSProperties => ({
  fontSize: "12px", fontWeight: 600, padding: "7px 14px", borderRadius: "999px", cursor: "pointer", fontFamily: FONT,
  border: primary ? "none" : `1px solid ${C.borderStrong}`, background: primary ? BTN : C.bgCard, color: primary ? C.white : C.ink,
});
const inputStyle: React.CSSProperties = { width: "100%", fontSize: "13px", padding: "9px 12px", border: `1px solid ${C.borderStrong}`, borderRadius: "12px", fontFamily: FONT, color: C.ink, boxSizing: "border-box", background: C.bgCard };
const when = (s: string) => new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Requests sent for one expected record, and the "Request from site" action. */
export function RequestDocuments({ studyId, placeholderId, isOpen, canEdit, onChanged }: { studyId: string; placeholderId: string; isOpen: boolean; canEdit: boolean; onChanged: () => void }) {
  const [list, setList] = useState<Request[] | null>(null);
  const [error, setError] = useState("");
  const [composing, setComposing] = useState(false);
  const [notice, setNotice] = useState<Sent | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let off = false;
    apiFetch<{ data: Request[] }>(`/studies/${studyId}/document-requests?placeholder_id=${placeholderId}`)
      .then((r) => { if (!off) setList(r.data); }).catch((e) => { if (!off) setError((e as Error).message); });
    return () => { off = true; };
  }, [studyId, placeholderId, reloads]);

  async function cancel(id: string) {
    setBusy(true); setError("");
    try {
      await apiFetch(`/document-requests/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason: reason.trim() }) });
      setCancelling(null); setReason(""); setReloads((n) => n + 1); onChanged();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontFamily: FONT, borderTop: `1px solid ${C.divider}`, paddingTop: "10px" }}>
      <span style={{ fontSize: "11px", fontWeight: 700, color: C.muted, textTransform: "uppercase", letterSpacing: ".07em" }}>Requests to the site</span>
      {canEdit && isOpen && <button onClick={() => { setComposing(true); setNotice(null); }} style={{ ...pill(true), width: "100%", whiteSpace: "nowrap" }}><i className="ti ti-mail-forward" /> Request from site</button>}
      {notice && (
        <div role="status" style={{ fontSize: "12px", color: C.ink, background: notice.request.email_status === "sent" ? C.greenLight : C.amberLight, borderRadius: "12px", padding: "9px 11px", lineHeight: 1.5 }}>
          {notice.request.email_status === "sent" ? `Request emailed to ${notice.request.recipient_email}.` : `Request recorded, but the email could not be sent to ${notice.request.recipient_email}. Contact them another way, or cancel and send again.`}
          {notice.intake_address && notice.reply_accepted === false && <> Replies to <b>{notice.intake_address}</b> from this address will be refused until a study administrator adds it to the intake email senders.</>}
          {!notice.intake_address && <> This study has no intake email address, so the site was asked to send the documents to you.</>}
        </div>
      )}
      {error && <div role="alert" style={{ fontSize: "12px", color: C.red, background: C.redLight, borderRadius: "12px", padding: "8px 10px" }}>{error}</div>}
      {list === null && !error && <div style={{ fontSize: "12px", color: C.muted }}>Loading…</div>}
      {list && list.length === 0 && <div style={{ fontSize: "12px", color: C.inkFaint }}>No requests sent yet{canEdit && isOpen ? ". Ask the site for this document with Request from site." : "."}</div>}
      {list && list.map((r) => (
        <div key={r.id} style={{ border: `1px solid ${C.border}`, borderRadius: "12px", padding: "9px 11px", display: "flex", flexDirection: "column", gap: "5px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }}>
            <span style={{ fontSize: "12.5px", fontWeight: 600, color: C.ink, overflow: "hidden", textOverflow: "ellipsis" }}>{r.recipient_name ?? r.recipient_email}</span>
            {statusBadge(r)}
          </div>
          <span style={{ fontSize: "11.5px", color: C.inkFaint }}>
            {r.recipient_email} · sent {when(r.created_at)}{r.sent_by_email ? ` by ${r.sent_by_email}` : ""}
            {r.fulfilled_at ? ` · received ${when(r.fulfilled_at)}` : ""}{r.cancelled_at ? ` · cancelled ${when(r.cancelled_at)}: ${r.change_reason ?? ""}` : ""}
          </span>
          {canEdit && r.status === "open" && (cancelling === r.id ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required, recorded in the audit trail)" aria-label="Reason for cancelling" style={inputStyle} />
              <span style={{ fontSize: "11px", color: C.inkFaint }}>What happens next: the request stops counting as waiting. Nothing is sent to the site; its history stays.</span>
              <div style={{ display: "flex", gap: "6px", justifyContent: "flex-end" }}>
                <button onClick={() => { setCancelling(null); setReason(""); }} style={pill(false)}>Keep it</button>
                <button disabled={busy || reason.trim().length < 3} onClick={() => cancel(r.id)} style={{ ...pill(true), opacity: busy || reason.trim().length < 3 ? 0.5 : 1 }}>Cancel request</button>
              </div>
            </div>
          ) : <button onClick={() => setCancelling(r.id)} style={{ ...pill(false), alignSelf: "flex-start", fontSize: "11.5px", padding: "4px 11px" }}>Cancel request</button>)}
        </div>
      ))}
      {composing && <ComposeRequest studyId={studyId} placeholderIds={[placeholderId]} onClose={() => setComposing(false)}
        onSent={(s) => { setComposing(false); setNotice(s); setReloads((n) => n + 1); onChanged(); }} />}
    </div>
  );
}

/** The send dialog: recipient from the organisation directory, an optional message, then send. */
export function ComposeRequest({ studyId, placeholderIds, onClose, onSent }: { studyId: string; placeholderIds: string[]; onClose: () => void; onSent: (s: Sent) => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [personId, setPersonId] = useState("");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ data: Person[] }>("/persons").then((r) => setPeople(r.data.filter((p) => p.email))).catch((e) => setError((e as Error).message));
  }, []);
  const name = (p: Person) => [p.given_name, p.family_name].filter(Boolean).join(" ") || p.email || "";
  const shown = (people ?? []).filter((p) => `${name(p)} ${p.email}`.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 200);
  const chosen = people?.find((p) => p.id === personId);

  async function send() {
    if (!personId) return;
    setBusy(true); setError("");
    try {
      onSent(await apiFetch<Sent>(`/studies/${studyId}/document-requests`, { method: "POST", body: JSON.stringify({ placeholder_ids: placeholderIds, person_id: personId, message: message.trim() || null }) }));
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <div style={{ position: "fixed", inset: 0, background: C.overlay, zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}>
      <div role="dialog" aria-modal="true" aria-label="Request documents from the site" style={{ background: C.bgCard, borderRadius: "20px", padding: "24px", width: "100%", maxWidth: "520px", maxHeight: "85vh", overflowY: "auto", boxShadow: "0 30px 60px -30px rgba(31,43,77,.5)", fontFamily: FONT }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "16px" }}>
          <div style={{ fontSize: "18px", fontWeight: 700, color: C.ink, letterSpacing: "-0.02em" }}>Request {placeholderIds.length > 1 ? `${placeholderIds.length} documents` : "this document"} from the site</div>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", fontSize: "22px", cursor: "pointer", color: C.muted }}>×</button>
        </div>
        <label style={{ fontSize: "13px", fontWeight: 600, color: C.ink, display: "block", marginBottom: "6px" }}>Send to (required)</label>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the directory by name or email" aria-label="Search people" style={{ ...inputStyle, marginBottom: "6px" }} />
        <select value={personId} onChange={(e) => setPersonId(e.target.value)} size={Math.min(6, Math.max(3, shown.length))} aria-label="Recipient" style={{ ...inputStyle, padding: "6px" }}>
          {shown.map((p) => <option key={p.id} value={p.id}>{name(p)} · {p.email}</option>)}
        </select>
        {people && people.length === 0 && <div style={{ fontSize: "12px", color: C.inkFaint, marginTop: "6px" }}>No one in your organisation&apos;s directory has an email address yet. Add the site contact under Directory first.</div>}
        {!personId && people && people.length > 0 && <div style={{ fontSize: "12px", color: C.red, marginTop: "6px" }}>Choose who should receive the request.</div>}
        <label style={{ fontSize: "13px", fontWeight: 600, color: C.ink, display: "block", margin: "14px 0 6px" }}>Message (optional)</label>
        <textarea value={message} onChange={(e) => setMessage(e.target.value.slice(0, MAX_MESSAGE))} rows={4} placeholder="For example: please send these before the monitoring visit on 20 January." style={{ ...inputStyle, resize: "vertical" }} />
        <div style={{ fontSize: "11px", color: C.muted, textAlign: "right" }}>{message.length} / {MAX_MESSAGE}</div>
        <div style={{ fontSize: "12px", color: C.inkSoft, background: C.peach, border: `1px solid ${C.peachBorder}`, borderRadius: "12px", padding: "9px 11px", marginTop: "10px", lineHeight: 1.5 }}>
          <b>What happens next:</b> {chosen ? `${name(chosen)} (${chosen.email})` : "the person you choose"} gets an email listing the missing document{placeholderIds.length > 1 ? "s" : ""} and asking for a reply with the files, which go to Document Intake for checking and filing. The request is recorded and marked received automatically when the document is filed. Don&apos;t include patient-identifying information.
        </div>
        {error && <div role="alert" style={{ fontSize: "12px", color: C.red, background: C.redLight, borderRadius: "12px", padding: "8px 10px", marginTop: "10px" }}>{error}</div>}
        <div style={{ display: "flex", gap: "10px", marginTop: "18px" }}>
          <button onClick={onClose} style={{ ...pill(false), flex: 1, padding: "11px", fontSize: "14px" }}>Cancel</button>
          <button onClick={send} disabled={!personId || busy} style={{ ...pill(true), flex: 2, padding: "11px", fontSize: "14px", opacity: !personId || busy ? 0.6 : 1, boxShadow: "0 10px 22px -12px rgba(201,71,10,.8)" }}>{busy ? "Sending…" : "Send request"}</button>
        </div>
      </div>
    </div>
  );
}
