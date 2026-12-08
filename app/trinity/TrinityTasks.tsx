"use client";
// Part 63a: Trinity tasks ("propose, then confirm", docs/part63-plan.md). Start a task, then review what Trinity
// prepared: keep or remove records, edit the message, Confirm (the action runs as you) or Reject with a reason.
// Nothing is sent until a person confirms. Uses the Trinity page's own look (ui.tsx).
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";
import type { Study } from "./TrinityChat";
import { Badge, C, DISPLAY, Dialog, Empty, ErrorLine, Spinner, btn, card, fmtDate, inputStyle, label } from "./ui";

type Skill = { id: string; label: string; description: string; permission: string };
type Run = { id: string; skill: string; status: string; summary: string | null; proposals_count: number; error: string | null; created_at: string };
type Rec = { id: string; label: string; site: string | null };
type Proposal = {
  id: string; run_id: string; title: string; rationale: string | null; status: string; edited: boolean; decision_reason: string | null;
  proposed_payload: { person_name?: string; message?: string; records?: Rec[] }; final_payload: { message?: string; records?: Rec[] } | null;
  execution_result: { email_status?: string; error?: string } | null; expires_at: string; created_at: string; decided_at: string | null;
};
type Work = { enabled: boolean; skills: Skill[]; runs: Run[]; proposals: Proposal[] };

const STATUS: Record<string, [string, string, string]> = {
  pending: ["Waiting for review", C.amberDark, C.amberLight], executed: ["Confirmed and done", C.greenDark, C.greenLight],
  rejected: ["Rejected", C.textMuted, C.track], expired: ["Expired", C.textMuted, C.track], failed: ["Failed", C.redDark, C.redLight], confirmed: ["Running", C.blue, C.blueLight],
};

export default function TrinityTasks({ study, canAct }: { study: Study; canAct: boolean }) {
  const [work, setWork] = useState<Work | null>(null);
  const [error, setError] = useState("");
  const [site, setSite] = useState("");
  const [notYetDue, setNotYetDue] = useState(false);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    apiFetch<Work>(`/studies/${study.id}/trinity/tasks`).then(setWork).catch((e) => setError((e as Error).message));
  }, [study.id]);
  useEffect(() => { load(); }, [load]);

  async function start(skill: string) {
    setRunning(true); setError(""); setNotice("");
    try {
      const r = await apiFetch<{ run: Run; proposals: Proposal[] }>(`/studies/${study.id}/trinity/tasks`, { method: "POST",
        body: JSON.stringify({ skill, input: { ...(site.trim() ? { site_number: site.trim() } : {}), ...(notYetDue ? { include_not_yet_due: true } : {}) } }) });
      setNotice(r.run.summary ?? `${r.proposals.length} proposal(s) ready for review.`);
      load();
    } catch (e) { setError((e as Error).message); }
    setRunning(false);
  }

  if (!work) return <div style={{ fontSize: "13px", color: C.textMuted }}>{error ? <ErrorLine text={error} /> : <><Spinner /> Loading…</>}</div>;
  if (!work.enabled) return <div style={card()}><Empty icon="ti-checklist" title="Trinity tasks are switched off" hint="A System Administrator can switch on Trinity tasks in AI settings. Trinity then prepares follow-up work for you to review; nothing is sent until a person confirms." /></div>;

  const pending = work.proposals.filter((p) => p.status === "pending");
  const decided = work.proposals.filter((p) => p.status !== "pending");
  return (
    <div style={{ display: "grid", gap: "14px", maxWidth: "980px" }}>
      {work.skills.map((s) => (
        <div key={s.id} style={card()}>
          <div style={{ fontFamily: DISPLAY, fontSize: "15px", fontWeight: 700, color: C.text }}>{s.label}</div>
          <div style={{ fontSize: "12.5px", color: C.textSec, margin: "4px 0 12px" }}>{s.description}</div>
          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div style={{ width: "170px" }}><label style={label}>Site number (optional)</label><input value={site} onChange={(e) => setSite(e.target.value.slice(0, 50))} placeholder="All sites" style={inputStyle} /></div>
            <label style={{ fontSize: "12px", color: C.textSec, display: "flex", gap: "6px", alignItems: "center", paddingBottom: "8px" }}>
              <input type="checkbox" checked={notYetDue} onChange={(e) => setNotYetDue(e.target.checked)} /> Include records not yet due
            </label>
            <button disabled={!canAct || running} onClick={() => start(s.id)} style={btn("primary", { opacity: !canAct || running ? 0.6 : 1 })}>
              {running ? <Spinner size={12} /> : <i className="ti ti-sparkles" />}{running ? "Trinity is working…" : "Start"}
            </button>
          </div>
          <div style={{ fontSize: "12px", color: C.textMuted, marginTop: "10px" }}>
            <b>What happens next:</b> Trinity looks up {notYetDue ? "open" : "overdue"} expected records{site.trim() ? ` at site ${site.trim()}` : ""} that have no open request, and your directory, then drafts one request per contact. Nothing is sent: each request waits below for you to review. This can take up to a minute.
          </div>
          {!canAct && <div style={{ fontSize: "12px", color: C.amberDark, marginTop: "6px" }}><i className="ti ti-lock" /> Starting this task needs permission to edit the study.</div>}
        </div>
      ))}
      <ErrorLine text={error} />
      {notice && <div role="status" style={{ ...card({ padding: "10px 14px" }), fontSize: "12.5px", color: C.textSec, background: C.orangeLight, borderColor: C.orangeBorder }}><i className="ti ti-sparkles" style={{ color: C.orange }} /> {notice}</div>}

      <div>
        <div style={{ fontFamily: DISPLAY, fontSize: "14px", fontWeight: 700, color: C.text, margin: "6px 0 8px" }}>To review ({pending.length})</div>
        {pending.length === 0 ? <div style={card()}><Empty icon="ti-inbox" title="Nothing to review" hint={canAct ? "Start a task above; Trinity's proposals appear here." : "Proposals appear here for people who can edit the study."} /></div>
          : pending.map((p) => <ProposalCard key={p.id} p={p} canAct={canAct} onDone={(msg) => { setNotice(msg); load(); }} />)}
      </div>

      {(decided.length > 0 || work.runs.length > 0) && (
        <div style={card()}>
          <div style={{ fontFamily: DISPLAY, fontSize: "14px", fontWeight: 700, color: C.text, marginBottom: "8px" }}>History</div>
          {decided.slice(0, 30).map((p) => {
            const [t, c, b] = STATUS[p.status] ?? [p.status, C.textMuted, C.track];
            return (
              <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: "10px", padding: "7px 0", borderTop: `1px solid ${C.border}`, fontSize: "12.5px" }}>
                <span style={{ color: C.textSec }}>{p.title}{p.edited ? " (edited)" : ""}{p.decision_reason ? ` · ${p.decision_reason}` : ""}{p.execution_result?.email_status === "failed" ? " · email not sent" : ""}</span>
                <span style={{ display: "flex", gap: "8px", alignItems: "center", whiteSpace: "nowrap" }}><Badge text={t} color={c} bg={b} /><span style={{ color: C.textFaint, fontSize: "11px" }}>{fmtDate(p.decided_at ?? p.created_at)}</span></span>
              </div>
            );
          })}
          {work.runs.slice(0, 10).map((r) => (
            <div key={r.id} style={{ padding: "7px 0", borderTop: `1px solid ${C.border}`, fontSize: "12px", color: C.textMuted }}>
              <i className="ti ti-history" /> {fmtDate(r.created_at)} · {r.status === "failed" ? `Failed: ${r.error ?? ""}` : r.summary}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ProposalCard({ p, canAct, onDone }: { p: Proposal; canAct: boolean; onDone: (msg: string) => void }) {
  const recs = p.proposed_payload.records ?? [];
  const [keep, setKeep] = useState<Set<string>>(new Set(recs.map((r) => r.id)));
  const [message, setMessage] = useState(p.proposed_payload.message ?? "");
  const [dialog, setDialog] = useState<"" | "confirm" | "reject">("");
  const changed = keep.size !== recs.length || message !== (p.proposed_payload.message ?? "");

  async function confirm() {
    const r = await apiFetch<{ result: { email_status?: string } }>(`/trinity/proposals/${p.id}/confirm`, { method: "POST",
      body: JSON.stringify({ ...(keep.size !== recs.length ? { records: [...keep] } : {}), ...(message !== p.proposed_payload.message ? { message } : {}) }) });
    onDone(r.result.email_status === "sent" ? `Request sent to ${p.proposed_payload.person_name}.` : `Request recorded for ${p.proposed_payload.person_name}, but the email could not be sent. Contact them another way.`);
  }
  async function reject(reason: string) {
    await apiFetch(`/trinity/proposals/${p.id}/reject`, { method: "POST", body: JSON.stringify({ reason }) });
    onDone("Proposal rejected. Nothing was sent.");
  }

  return (
    <div style={card({ marginBottom: "10px", borderColor: C.orangeBorder })}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ fontSize: "14px", fontWeight: 700, color: C.text }}>{p.title}</div>
        <Badge text="Prepared by Trinity (AI). Check before confirming" color={C.purple} bg={C.purpleLight} />
      </div>
      {p.rationale && <div style={{ fontSize: "12.5px", color: C.textSec, margin: "6px 0 10px" }}>{p.rationale}</div>}
      <div style={label}>Documents to request</div>
      {recs.map((r) => (
        <label key={r.id} style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12.5px", color: C.text, padding: "3px 0" }}>
          <input type="checkbox" disabled={!canAct} checked={keep.has(r.id)} onChange={(e) => setKeep((s) => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} />
          {r.label}{r.site ? <span style={{ color: C.textMuted }}> · site {r.site}</span> : null}
        </label>
      ))}
      <div style={{ ...label, marginTop: "10px" }}>Message to {p.proposed_payload.person_name}</div>
      <textarea disabled={!canAct} value={message} onChange={(e) => setMessage(e.target.value.slice(0, 1500))} rows={4} style={{ ...inputStyle, resize: "vertical" }} />
      <div style={{ fontSize: "11px", color: C.textFaint, textAlign: "right" }}>{message.length} / 1500</div>
      {keep.size === 0 && <div style={{ fontSize: "12px", color: C.redDark }}>Keep at least one document, or reject the proposal.</div>}
      <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", marginTop: "8px", alignItems: "center" }}>
        <span style={{ fontSize: "11px", color: C.textFaint, marginRight: "auto" }}>Expires {fmtDate(p.expires_at)}</span>
        <button disabled={!canAct} onClick={() => setDialog("reject")} style={btn("ghost", { opacity: canAct ? 1 : 0.6 })}><i className="ti ti-x" />Reject</button>
        <button disabled={!canAct || keep.size === 0 || message.trim().length < 3} onClick={() => setDialog("confirm")} style={btn("primary", { opacity: !canAct || keep.size === 0 ? 0.6 : 1 })}><i className="ti ti-send" />{changed ? "Confirm with my edits" : "Confirm and send"}</button>
      </div>
      {dialog === "confirm" && <Dialog title="Send this request?" confirm="Confirm and send"
        body={<>{keep.size} document{keep.size > 1 ? "s" : ""} will be requested from <b>{p.proposed_payload.person_name}</b>{changed ? ", with your edits" : ""}.</>}
        next="TMF360 emails the request in your name and records it under the expected records. When the documents are filed, the request is marked received. This can't be undone, but you can cancel the request later."
        onCancel={() => setDialog("")} onConfirm={confirm} />}
      {dialog === "reject" && <Dialog title="Reject this proposal?" confirm="Reject" danger reasonLabel="Reason (required, kept with the proposal)"
        next="Nothing is sent. The proposal stays in the history with your reason." onCancel={() => setDialog("")} onConfirm={reject} />}
    </div>
  );
}
