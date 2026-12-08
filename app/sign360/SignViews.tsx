"use client";
// Sign360 screens (Part 36a D170–D178, Part 37 D180–D187), used by the standalone app (/sign360) and by the TMF360
// study panel: the list of requests, a new request with signature fields placed on the rendered pages (members of the
// organisation or people outside it), and the request with its signers, actions and event log. Every change goes
// through /api/v1; signing asks for the password (and, first in a session, the user ID — SigningIdentityDialog).
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { supabase } from "../../lib/supabase";
import { apiFetch } from "../../lib/api/client";

export const C = {
  primary: "#F97316", primaryLight: "#FFEDD5", text: "#111827", textSec: "#374151", textTert: "#6B7280",
  border: "#E5E7EB", bg: "#FFFFFF", bgSec: "#F9FAFB", success: "#065F46", successBg: "#ECFDF5",
  danger: "#991B1B", dangerBg: "#FEF2F2", warn: "#92400E", warnBg: "#FFFBEB", info: "#1E40AF", infoBg: "#EFF6FF",
  primaryDark: "#9A3412", primaryBorder: "#FDBA74", successBorder: "#A7F3D0", dangerBorder: "#FECACA", violet: "#5B21B6", violetBg: "#F5F3FF",
};
const SIGNER_COLORS = ["#2563EB", "#059669", "#D97706", "#7C3AED", "#DB2777", "#0891B2"];
const MEANINGS = ["I approve this document", "I have reviewed this document", "I am the author of this document", "I acknowledge receipt of this document",
  "I am the investigator named on this form", "I agree to the terms of this agreement"];
const PAGE_W = 560;
const FIELD = { w: 0.28, h: 0.075 };

type Signer = { id: string; user_id: string; signer_name: string; signer_email: string; meaning: string; position: number; kind: "member" | "external";
  identity_basis: string | null; status: "pending" | "signed" | "declined"; signed_at: string | null; signature_hash: string | null; decline_reason: string | null };
type Req = { id: string; title: string; message: string | null; study_id: string | null; study_code: string | null; artifact_num: string | null; source_name: string;
  source_hash: string; page_count: number; status: "in_progress" | "completed" | "declined" | "voided"; source_verified: boolean; final_hash: string | null;
  intake_item_id: string | null; handoff: "none" | "tmf360"; closed_reason: string | null; created_by: string; created_at: string; completed_at: string | null };
type ListRow = Req & { signers: Signer[]; my_turn: boolean };
type Detail = { request: Req; signers: Signer[]; fields: { id: string; signer_id: string; page: number }[];
  events: { id: string; event: string; actor_email: string | null; detail: string | null; created_at: string }[]; my_turn: boolean; can_void: boolean };
type Candidate = { user_id: string; name: string; email: string; role: string };
export type StudyRef = { id: string; study_id: string };

export const input: React.CSSProperties = { width: "100%", fontSize: "12px", padding: "7px 9px", border: `0.5px solid ${C.border}`, borderRadius: "6px", boxSizing: "border-box", fontFamily: "inherit" };
export const label: React.CSSProperties = { fontSize: "11px", fontWeight: 600, color: C.textSec, display: "block", marginBottom: "4px" };
export const btn = (bg: string, color: string, extra: React.CSSProperties = {}): React.CSSProperties => ({ fontSize: "12px", fontWeight: 600, padding: "7px 14px", background: bg, color, border: "none", borderRadius: "6px", cursor: "pointer", ...extra });
export const card: React.CSSProperties = { background: C.bg, border: `0.5px solid ${C.border}`, borderRadius: "10px", padding: "16px 18px" };
const utc = (iso: string | null) => (iso ? new Date(iso).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "");
const STATUS: Record<Req["status"], [string, string, string]> = {
  in_progress: ["In progress", C.info, C.infoBg], completed: ["Completed", C.success, C.successBg], declined: ["Declined", C.danger, C.dangerBg], voided: ["Voided", C.textTert, C.bgSec],
};
const badge = (text: string, color: string, bg: string) => <span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 9px", borderRadius: "20px", color, background: bg, whiteSpace: "nowrap" }}>{text}</span>;
const doneNote = (r: Req) => r.handoff === "tmf360"
  ? "Every signer has signed. The signed copy is ready here and has been sent to TMF360 Document Intake for filing."
  : "Every signer has signed. The signed copy is ready.";

async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  return pdfjs;
}
async function openFile(id: string, version: "source" | "final") {
  const tab = window.open("", "_blank");
  try {
    const { url } = await apiFetch<{ url: string }>(`/sign-requests/${id}/file?version=${version}`);
    if (tab) tab.location.href = url; else window.location.href = url;
  } catch (e) {
    tab?.close();
    throw e;
  }
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}>
      <div style={{ background: C.bg, borderRadius: "14px", padding: "22px", width: "100%", maxWidth: "460px", maxHeight: "85vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "14px" }}>
          <div style={{ fontSize: "15px", fontWeight: 600, color: C.text }}>{title}</div>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", fontSize: "20px", cursor: "pointer", color: C.textTert }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * The requests and the screens behind them. With a study (TMF360 panel) it lists that study's requests and new requests
 * are linked to it; without (standalone app) it lists everything the user may see and the study is not set.
 * onLocation is told the path to show for deep links (/sign360/r/<id>), when the host keeps the URL in step.
 */
export default function SignHome({ study, orgId, userId, canSend, canAdmin, initialOpenId = null, onLocation }: {
  study: StudyRef | null; orgId: string | null; userId: string; canSend: boolean; canAdmin: boolean; initialOpenId?: string | null; onLocation?: (path: string) => void;
}) {
  const [rows, setRows] = useState<ListRow[] | null>(null);
  const [filter, setFilter] = useState<"mine" | "sent" | "all">("mine");
  const [openId, setOpenIdState] = useState<string | null>(initialOpenId);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [reloads, setReloads] = useState(0);
  const load = () => setReloads((n) => n + 1);
  const setOpenId = (id: string | null) => { setOpenIdState(id); onLocation?.(id ? `/sign360/r/${id}` : "/sign360"); };

  useEffect(() => {
    apiFetch<ListRow[]>(study ? `/studies/${study.id}/sign-requests` : "/sign360/requests?box=all")
      .then((r) => { setRows(r); setError(""); })
      .catch((e) => { setError((e as Error).message); setRows([]); });
  }, [study?.id, reloads]); // eslint-disable-line react-hooks/exhaustive-deps -- study is re-created by the host on each render

  if (creating && orgId) return <NewRequest study={study} orgId={orgId} onCancel={() => setCreating(false)} onSent={(id) => { setCreating(false); setOpenId(id); load(); }} />;
  if (openId) return <RequestView id={openId} userId={userId} canAdmin={canAdmin} onBack={() => { setOpenId(null); load(); }} />;

  const waiting = (rows ?? []).filter((r) => r.my_turn);
  const shown = (rows ?? []).filter((r) => filter === "mine" ? r.my_turn : filter === "sent" ? r.created_by === userId : true);
  return (
    <div style={{ maxWidth: "1100px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", marginBottom: "16px", flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: "18px", fontWeight: 600, color: C.text }}>{study ? "Sign360" : "Signature requests"}</div>
          <div style={{ fontSize: "12px", color: C.textTert, marginTop: "2px", maxWidth: "640px" }}>
            Electronic signatures under 21 CFR Part 11 controls. Each signature needs the signer&apos;s password.
            {study ? " The signed copy and its certificate of completion go to this study's Document Intake for filing." : " Link a request to a study to send the signed copy to TMF360."}
          </div>
        </div>
        {canSend && orgId && <button style={btn(C.primary, "#fff")} onClick={() => setCreating(true)}><i className="ti ti-signature" aria-hidden="true" /> New signature request</button>}
      </div>

      <div role="tablist" style={{ display: "flex", gap: "6px", marginBottom: "12px", flexWrap: "wrap" }}>
        {([["mine", `Waiting for me (${waiting.length})`], ...(canSend ? [["sent", "Sent by me"]] : []), ["all", "All I can see"]] as [typeof filter, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
            style={btn(filter === k ? C.primaryLight : C.bg, filter === k ? C.primaryDark : C.textSec, { border: `0.5px solid ${filter === k ? C.primaryBorder : C.border}` })}>{l}</button>
        ))}
      </div>

      {error && <div style={{ ...card, background: C.dangerBg, color: C.danger, fontSize: "12px", marginBottom: "12px" }}>{error}</div>}
      {rows === null ? <div style={{ fontSize: "12px", color: C.textTert }}>Loading…</div> : shown.length === 0 ? (
        <div style={{ ...card, textAlign: "center", padding: "40px 20px" }}>
          <i className="ti ti-signature" aria-hidden="true" style={{ fontSize: "28px", color: C.textTert }} />
          <div style={{ fontSize: "13px", fontWeight: 600, color: C.text, marginTop: "8px" }}>
            {filter === "mine" ? "Nothing is waiting for your signature" : "No signature requests yet"}
          </div>
          <div style={{ fontSize: "12px", color: C.textTert, marginTop: "4px" }}>
            {canSend ? "Send a PDF for signature with New signature request." : "Requests you are asked to sign appear here."}
          </div>
        </div>
      ) : (
        <div style={{ ...card, padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px", minWidth: "640px" }}>
            <thead><tr style={{ background: C.bgSec, borderBottom: `0.5px solid ${C.border}` }}>
              {["Document", ...(study ? [] : ["Study"]), "Signers", "Status", "Sent", ""].map((h) => <th key={h} style={{ textAlign: "left", padding: "9px 14px", fontSize: "11px", fontWeight: 600, color: C.textSec }}>{h}</th>)}
            </tr></thead>
            <tbody>{shown.map((r) => {
              const done = r.signers.filter((s) => s.status === "signed").length;
              const [t, c, b] = STATUS[r.status];
              return (
                <tr key={r.id} style={{ borderBottom: `0.5px solid ${C.border}`, cursor: "pointer" }} onClick={() => setOpenId(r.id)}>
                  <td style={{ padding: "10px 14px" }}><div style={{ fontWeight: 600, color: C.text }}>{r.title}</div><div style={{ color: C.textTert }}>{r.source_name}</div></td>
                  {!study && <td style={{ padding: "10px 14px", color: C.textSec }}>{r.study_code ?? "-"}</td>}
                  <td style={{ padding: "10px 14px", color: C.textSec }}>{done} of {r.signers.length} signed</td>
                  <td style={{ padding: "10px 14px" }}>{r.my_turn ? badge("Your signature", C.primaryDark, C.primaryLight) : badge(t, c, b)}</td>
                  <td style={{ padding: "10px 14px", color: C.textTert }}>{utc(r.created_at)}</td>
                  <td style={{ padding: "10px 14px", textAlign: "right" }}><span style={{ color: C.primary, fontWeight: 600 }}>{r.my_turn ? "Review and sign →" : "Open →"}</span></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- request view

export function RequestView({ id, userId, canAdmin, onBack }: { id: string; userId: string; canAdmin: boolean; onBack: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<null | "sign" | "decline" | "void">(null);
  const [password, setPassword] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [reloads, setReloads] = useState(0);
  const load = () => setReloads((n) => n + 1);
  useEffect(() => {
    apiFetch<Detail>(`/sign-requests/${id}`).then(setD).catch((e) => setError((e as Error).message));
  }, [id, reloads]);

  async function act(path: string, body: unknown, done: string) {
    setBusy(true); setError("");
    try {
      // sign and complete answer { completed, completion_error, request: Detail }; decline and void answer the Detail itself.
      const res = await apiFetch<Detail & { completed?: boolean; completion_error?: string | null; request: Detail | Req }>(`/sign-requests/${id}/${path}`, { method: "POST", body: JSON.stringify(body) });
      const next = "signers" in res.request ? res.request : res;
      setModal(null); setPassword(""); setReason("");
      setNote(res.completion_error ?? (res.completed ? doneNote(next.request) : done));
      setD(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const view = async (v: "source" | "final") => { try { await openFile(id, v); load(); } catch (e) { setError((e as Error).message); } };

  if (!d) return (
    <div>
      <button onClick={onBack} style={{ ...btn("transparent", C.textSec), padding: "4px 0", marginBottom: "10px" }}>← All signature requests</button>
      <div style={{ fontSize: "12px", color: error ? C.danger : C.textTert }}>{error || "Loading…"}</div>
    </div>
  );
  const r = d.request;
  const me = d.signers.find((s) => s.user_id === userId);
  const [t, c, b] = STATUS[r.status];
  const allSigned = d.signers.every((s) => s.status === "signed");
  const last = d.signers.filter((s) => s.status === "pending").length === 1;
  return (
    <div style={{ maxWidth: "1000px" }}>
      <button onClick={onBack} style={{ ...btn("transparent", C.textSec), padding: "4px 0", marginBottom: "10px" }}>← All signature requests</button>
      <div style={{ ...card, marginBottom: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}><span style={{ fontSize: "16px", fontWeight: 600, color: C.text }}>{r.title}</span>{badge(t, c, b)}</div>
            <div style={{ fontSize: "12px", color: C.textTert, marginTop: "4px" }}>
              {r.source_name} · {r.page_count} page{r.page_count === 1 ? "" : "s"}{r.study_code ? ` · study ${r.study_code}` : ""}{r.artifact_num ? ` · artifact ${r.artifact_num}` : ""} · sent {utc(r.created_at)}
            </div>
            <div style={{ fontSize: "11px", color: C.textTert, marginTop: "2px", fontFamily: "ui-monospace, monospace", overflowWrap: "anywhere" }}>Source SHA-256 {r.source_hash}</div>
            {r.final_hash && <div style={{ fontSize: "11px", color: C.success, marginTop: "2px", fontFamily: "ui-monospace, monospace", overflowWrap: "anywhere" }}>Signed copy SHA-256 {r.final_hash}</div>}
            {r.handoff === "tmf360" && <div style={{ fontSize: "12px", color: C.success, marginTop: "4px" }}>Sent to TMF360 Document Intake for filing.</div>}
            {r.closed_reason && <div style={{ fontSize: "12px", color: C.danger, marginTop: "6px" }}>Reason: {r.closed_reason}</div>}
            {r.message && <div style={{ fontSize: "12px", color: C.textSec, marginTop: "8px", borderLeft: `3px solid ${C.border}`, paddingLeft: "10px" }}>{r.message}</div>}
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "flex-start", flexWrap: "wrap" }}>
            <button style={btn(C.bgSec, C.text, { border: `0.5px solid ${C.border}` })} onClick={() => view("source")}><i className="ti ti-file-text" aria-hidden="true" /> Open document</button>
            {r.status === "completed" && <button style={btn(C.successBg, C.success, { border: `0.5px solid ${C.successBorder}` })} onClick={() => view("final")}><i className="ti ti-file-check" aria-hidden="true" /> Signed copy</button>}
            {d.my_turn && <button style={btn(C.primary, "#fff")} onClick={() => setModal("sign")}><i className="ti ti-signature" aria-hidden="true" /> Sign</button>}
            {r.status === "in_progress" && me?.status === "pending" && <button style={btn(C.bg, C.danger, { border: `0.5px solid ${C.dangerBorder}` })} onClick={() => setModal("decline")}>Decline</button>}
            {r.status === "in_progress" && (d.can_void || canAdmin) && <button style={btn(C.bg, C.textSec, { border: `0.5px solid ${C.border}` })} onClick={() => setModal("void")}>Void</button>}
            {r.status === "in_progress" && allSigned && <button style={btn(C.primary, "#fff")} disabled={busy} onClick={() => act("complete", {}, "")}>Make the signed copy</button>}
          </div>
        </div>
      </div>

      {note && <div style={{ ...card, background: C.successBg, color: C.success, fontSize: "12px", marginBottom: "12px" }}>{note}</div>}
      {error && !modal && <div style={{ ...card, background: C.dangerBg, color: C.danger, fontSize: "12px", marginBottom: "12px" }}>{error}</div>}
      {r.status === "in_progress" && me?.status === "pending" && !d.my_turn && (
        <div style={{ ...card, background: C.warnBg, color: C.warn, fontSize: "12px", marginBottom: "12px" }}>Earlier signers sign first. You will be e-mailed when it is your turn.</div>
      )}

      <div style={{ ...card, marginBottom: "12px", padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px", minWidth: "640px" }}>
          <thead><tr style={{ background: C.bgSec, borderBottom: `0.5px solid ${C.border}` }}>
            {["Order", "Signer", "Meaning", "Status", "Signed (server time)"].map((h) => <th key={h} style={{ textAlign: "left", padding: "9px 14px", fontSize: "11px", fontWeight: 600, color: C.textSec }}>{h}</th>)}
          </tr></thead>
          <tbody>{d.signers.map((s) => (
            <tr key={s.id} style={{ borderBottom: `0.5px solid ${C.border}` }}>
              <td style={{ padding: "9px 14px", color: C.textSec }}>{s.position}</td>
              <td style={{ padding: "9px 14px" }}>
                <div style={{ fontWeight: 600, color: C.text, display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>{s.signer_name}{s.kind === "external" && badge("Outside organisation", C.violet, C.violetBg)}</div>
                <div style={{ color: C.textTert }}>{s.signer_email}</div>
                {s.identity_basis && <div style={{ color: C.textTert, fontSize: "11px", marginTop: "2px" }}>Identity: {s.identity_basis}</div>}
              </td>
              <td style={{ padding: "9px 14px", color: C.textSec }}>{s.meaning}</td>
              <td style={{ padding: "9px 14px" }}>{s.status === "signed" ? badge("Signed", C.success, C.successBg) : s.status === "declined" ? badge("Declined", C.danger, C.dangerBg) : badge("Waiting", C.warn, C.warnBg)}</td>
              <td style={{ padding: "9px 14px", color: C.textTert }}>{utc(s.signed_at)}{s.signature_hash && <div style={{ fontFamily: "ui-monospace, monospace", fontSize: "10px" }}>sig {s.signature_hash.slice(0, 16)}…</div>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>

      <div style={card}>
        <div style={{ fontSize: "13px", fontWeight: 600, color: C.text, marginBottom: "8px" }}>Event log <span style={{ fontWeight: 400, color: C.textTert, fontSize: "11px" }}>append-only, hash-chained</span></div>
        {d.events.map((e) => (
          <div key={e.id} style={{ display: "grid", gridTemplateColumns: "minmax(110px, 140px) 80px 1fr", gap: "10px", fontSize: "12px", padding: "6px 0", borderTop: `0.5px solid ${C.border}` }}>
            <span style={{ color: C.textTert }}>{utc(e.created_at)}</span>
            <span style={{ fontWeight: 600, color: C.textSec, textTransform: "capitalize" }}>{e.event}</span>
            <span style={{ color: C.textSec, overflowWrap: "anywhere" }}>{e.actor_email && <strong style={{ fontWeight: 500 }}>{e.actor_email} · </strong>}{e.detail}</span>
          </div>
        ))}
      </div>

      {modal === "sign" && me && (
        <Modal title="Sign this document" onClose={() => { setModal(null); setError(""); }}>
          <div style={{ fontSize: "12px", color: C.textSec, lineHeight: 1.6 }}>
            You are signing <strong>{r.title}</strong> as <strong>{me.signer_name}</strong>. Your signature will mean:
            <div style={{ margin: "8px 0", padding: "8px 10px", background: C.bgSec, borderRadius: "6px", color: C.text }}>{me.meaning}</div>
            <strong>What happens next:</strong> your name, this meaning and the server time are recorded with a hash that binds them to this exact file, and cannot be changed.
            {last ? ` You are the last signer, so the signed copy is then made${r.study_id ? " and sent to TMF360 for filing" : ""}.` : " The next signers are then notified."}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); act("sign", { password }, "Signed. The next signers have been notified."); }} style={{ marginTop: "14px" }}>
            <label style={label} htmlFor="s360pw">Your password</label>
            <input id="s360pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={input} autoFocus />
            {error && <div style={{ fontSize: "12px", color: C.danger, marginTop: "6px" }}>{error}</div>}
            <div style={{ display: "flex", gap: "8px", marginTop: "14px" }}>
              <button type="button" style={btn(C.bg, C.textSec, { flex: 1, border: `0.5px solid ${C.border}` })} onClick={() => { setModal(null); setError(""); }}>Cancel</button>
              <button type="submit" disabled={busy || !password} style={btn(C.primary, "#fff", { flex: 2, opacity: busy || !password ? 0.6 : 1 })}>{busy ? "Signing…" : "Sign"}</button>
            </div>
          </form>
        </Modal>
      )}
      {(modal === "decline" || modal === "void") && (
        <Modal title={modal === "decline" ? "Decline to sign" : "Void this request"} onClose={() => { setModal(null); setError(""); }}>
          <div style={{ fontSize: "12px", color: C.textSec, lineHeight: 1.6 }}>
            <strong>What happens next:</strong> the request is closed for everyone and cannot be signed any more. The sender and the signers are told, with your reason. This cannot be undone; send a new request if needed.
          </div>
          <label style={{ ...label, marginTop: "12px" }} htmlFor="s360reason">Reason</label>
          <textarea id="s360reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} style={{ ...input, resize: "vertical" }} />
          {error && <div style={{ fontSize: "12px", color: C.danger, marginTop: "6px" }}>{error}</div>}
          <div style={{ display: "flex", gap: "8px", marginTop: "14px" }}>
            <button style={btn(C.bg, C.textSec, { flex: 1, border: `0.5px solid ${C.border}` })} onClick={() => { setModal(null); setError(""); }}>Cancel</button>
            <button disabled={busy || reason.trim().length < 3} onClick={() => act(modal, { reason }, modal === "decline" ? "You declined this request." : "The request is voided.")}
              style={btn(C.danger, "#fff", { flex: 2, opacity: busy || reason.trim().length < 3 ? 0.6 : 1 })}>{modal === "decline" ? "Decline" : "Void request"}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- new request

type Draft = { key: string; name: string; email: string; meaning: string; position: number } &
  ({ kind: "member"; user_id: string } | { kind: "external"; identity_basis: string });
type Field = { key: string; signer: number; page: number; x: number; y: number; w: number; h: number };

function PlacementPage({ pdf, n, fields, signers, active, onPlace, onRemove }: {
  pdf: PDFDocumentProxy; n: number; fields: Field[]; signers: Draft[]; active: number | null;
  onPlace: (page: number, x: number, y: number) => void; onRemove: (key: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ h: number; rotated: boolean } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    pdf.getPage(n).then((page) => {
      if (cancelled || !canvas.current) return;
      const base = page.getViewport({ scale: 1 });
      const scale = PAGE_W / base.width;
      const ratio = window.devicePixelRatio || 1;
      const vp = page.getViewport({ scale: scale * ratio });
      const c = canvas.current;
      c.width = vp.width; c.height = vp.height;
      c.style.width = `${vp.width / ratio}px`; c.style.height = `${vp.height / ratio}px`;
      setSize({ h: vp.height / ratio, rotated: page.rotate % 360 !== 0 });
      task = page.render({ canvas: c, viewport: vp });
      task.promise.catch(() => undefined);
    });
    return () => { cancelled = true; task?.cancel(); };
  }, [pdf, n]);

  return (
    <div style={{ marginBottom: "14px" }}>
      <div style={{ fontSize: "11px", color: C.textTert, marginBottom: "4px" }}>Page {n}{size?.rotated ? " · rotated: signatures go on upright pages" : ""}</div>
      <div style={{ position: "relative", width: `${PAGE_W}px`, border: `0.5px solid ${C.border}`, boxShadow: "0 2px 8px rgba(0,0,0,0.06)", cursor: active !== null && !size?.rotated ? "crosshair" : "default", background: C.bg }}
        onClick={(e) => {
          if (active === null || !size || size.rotated) return;
          const rect = e.currentTarget.getBoundingClientRect();
          onPlace(n, (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
        }}>
        <canvas ref={canvas} style={{ display: "block" }} />
        {fields.filter((f) => f.page === n).map((f) => (
          <button key={f.key} type="button" title="Remove this signature field" onClick={(e) => { e.stopPropagation(); onRemove(f.key); }}
            style={{ position: "absolute", left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%`, boxSizing: "border-box",
              border: `1.5px dashed ${SIGNER_COLORS[f.signer % SIGNER_COLORS.length]}`, background: `${SIGNER_COLORS[f.signer % SIGNER_COLORS.length]}1A`, borderRadius: "4px",
              fontSize: "10px", fontWeight: 600, color: SIGNER_COLORS[f.signer % SIGNER_COLORS.length], cursor: "pointer", padding: "2px 4px", textAlign: "left", overflow: "hidden" }}>
            Signature · {signers[f.signer]?.name ?? "?"}
          </button>
        ))}
      </div>
    </div>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function NewRequest({ study, orgId, onCancel, onSent }: { study: StudyRef | null; orgId: string; onCancel: () => void; onSent: (id: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [artifact, setArtifact] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [signers, setSigners] = useState<Draft[]>([]);
  const [fields, setFields] = useState<Field[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [outside, setOutside] = useState<{ name: string; email: string; identity_basis: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    apiFetch<Candidate[]>(study ? `/studies/${study.id}/sign-signers` : "/sign360/signers").then(setCandidates).catch((e) => setError((e as Error).message));
  }, [study?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- study is re-created by the host on each render

  async function choose(f: File | undefined) {
    setError(""); setPdf(null); setFields([]);
    if (!f) return;
    if (!/\.pdf$/i.test(f.name)) { setError("Only PDF files can be signed."); return; }
    if (f.size > 30 * 1024 * 1024) { setError("The PDF is larger than 30 MB."); return; }
    setBusy("Reading the PDF…");
    try {
      const pdfjs = await loadPdfjs();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
      setFile(f); setPdf(doc);
      if (!title) setTitle(f.name.replace(/\.pdf$/i, ""));
    } catch {
      setError("This file could not be read as a PDF. Password-protected PDFs cannot be signed.");
      setFile(null);
    } finally {
      setBusy("");
    }
  }

  const add = (d: Draft) => { const next = [...signers, d]; setSigners(next); setActive(next.length - 1); };
  const addMember = (userId: string) => {
    const c = candidates.find((x) => x.user_id === userId);
    if (!c || signers.some((s) => s.kind === "member" && s.user_id === userId)) return;
    add({ key: c.user_id, kind: "member", user_id: c.user_id, name: c.name, email: c.email, meaning: MEANINGS[0], position: signers.length + 1 });
  };
  const outsideProblem = !outside ? "" : outside.name.trim().length < 2 ? "Give the full name"
    : !EMAIL.test(outside.email.trim()) ? "Give a valid e-mail address"
    : signers.some((s) => s.email.toLowerCase() === outside.email.trim().toLowerCase()) ? "This person is already a signer"
    : candidates.some((c) => c.email.toLowerCase() === outside.email.trim().toLowerCase()) ? "This person is in your organisation: add them from the list"
    : outside.identity_basis.trim().length < 3 ? "Say how you know this is the right person" : "";
  const addOutside = () => {
    if (!outside || outsideProblem) return;
    add({ key: outside.email.trim().toLowerCase(), kind: "external", name: outside.name.trim(), email: outside.email.trim().toLowerCase(),
      identity_basis: outside.identity_basis.trim(), meaning: MEANINGS[0], position: signers.length + 1 });
    setOutside(null);
  };
  const removeSigner = (i: number) => {
    setSigners(signers.filter((_, j) => j !== i));
    setFields(fields.filter((f) => f.signer !== i).map((f) => (f.signer > i ? { ...f, signer: f.signer - 1 } : f)));
    setActive(null);
  };
  const place = (page: number, cx: number, cy: number) => {
    if (active === null) return;
    const x = Math.min(Math.max(cx - FIELD.w / 2, 0), 1 - FIELD.w), y = Math.min(Math.max(cy - FIELD.h / 2, 0), 1 - FIELD.h);
    setFields([...fields, { key: crypto.randomUUID(), signer: active, page, x, y, ...FIELD }]);
  };

  const problems = [
    !file && "Choose a PDF",
    title.trim().length < 2 && "Give the document a title",
    signers.length === 0 && "Add at least one signer",
    signers.some((s) => s.meaning.trim().length < 3) && "Give the meaning of each signature",
    artifact && !/^\d\d\.\d\d\.\d\d$/.test(artifact) && "Use an artifact number like 02.01.01, or leave it empty",
  ].filter(Boolean) as string[];

  async function send() {
    if (!file || !pdf || problems.length) return;
    setError(""); setBusy("Checking and storing the PDF…");
    try {
      const hash = await sha256Hex(file);
      const path = `${orgId}/sign360/${hash}.pdf`;
      const { error: upErr } = await supabase.storage.from("Documents").upload(path, file, { contentType: "application/pdf" });
      if (upErr && !(String((upErr as { statusCode?: unknown }).statusCode) === "409" || /already exists|duplicate/i.test(upErr.message))) throw new Error(upErr.message);
      setBusy("Sending…");
      const res = await apiFetch<Detail>(study ? `/studies/${study.id}/sign-requests` : "/sign360/requests", { method: "POST", body: JSON.stringify({
        title: title.trim(), message: message.trim() || undefined, ...(study ? { artifact_num: artifact || null } : {}),
        file_path: path, file_name: file.name, file_hash: hash, file_size: file.size, page_count: pdf.numPages,
        signers: signers.map((s) => s.kind === "member"
          ? { user_id: s.user_id, meaning: s.meaning.trim(), position: s.position }
          : { email: s.email, name: s.name, identity_basis: s.identity_basis, meaning: s.meaning.trim(), position: s.position }),
        fields: fields.map((f) => ({ signer_index: f.signer, page: f.page, x: +f.x.toFixed(4), y: +f.y.toFixed(4), w: f.w, h: f.h })),
      }) });
      onSent(res.request.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const unsigned = signers.map((_, i) => i).filter((i) => !fields.some((f) => f.signer === i));
  const externals = signers.filter((s) => s.kind === "external").length;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(300px, 380px) 1fr", gap: "20px", alignItems: "start" }}>
      <div style={{ ...card, position: "sticky", top: "12px" }}>
        <div style={{ fontSize: "15px", fontWeight: 600, color: C.text, marginBottom: "12px" }}>New signature request{study ? ` · ${study.study_id}` : ""}</div>

        <label style={label} htmlFor="s360file">PDF to sign</label>
        <input id="s360file" type="file" accept="application/pdf,.pdf" onChange={(e) => choose(e.target.files?.[0])} style={{ fontSize: "12px", marginBottom: "12px" }} />

        <label style={label} htmlFor="s360title">Title</label>
        <input id="s360title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} style={{ ...input, marginBottom: "10px" }} />

        {study && <>
          <label style={label} htmlFor="s360art">TMF artifact number <span style={{ fontWeight: 400, color: C.textTert }}>(optional, used when filing)</span></label>
          <input id="s360art" value={artifact} onChange={(e) => setArtifact(e.target.value.trim())} placeholder="e.g. 05.02.03" style={{ ...input, marginBottom: "10px" }} />
        </>}

        <label style={label} htmlFor="s360msg">Message to signers <span style={{ fontWeight: 400, color: C.textTert }}>(optional)</span></label>
        <textarea id="s360msg" value={message} onChange={(e) => setMessage(e.target.value)} rows={2} maxLength={4000} style={{ ...input, resize: "vertical", marginBottom: "14px" }} />

        <div style={{ ...label, marginBottom: "6px" }}>Signers</div>
        {signers.map((s, i) => (
          <div key={s.key} onClick={() => setActive(i)} style={{ border: `1px solid ${active === i ? SIGNER_COLORS[i % SIGNER_COLORS.length] : C.border}`, borderRadius: "8px", padding: "8px 10px", marginBottom: "8px", cursor: "pointer", background: active === i ? C.bgSec : C.bg }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: SIGNER_COLORS[i % SIGNER_COLORS.length], flexShrink: 0 }} />
              <span style={{ fontSize: "12px", fontWeight: 600, color: C.text, flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</span>
              <label style={{ fontSize: "11px", color: C.textTert, display: "flex", alignItems: "center", gap: "4px" }}>Order
                <input type="number" min={1} max={20} value={s.position} onClick={(e) => e.stopPropagation()} aria-label={`Signing order of ${s.name}`}
                  onChange={(e) => setSigners(signers.map((x, j) => (j === i ? { ...x, position: Math.min(20, Math.max(1, Number(e.target.value) || 1)) } : x)))}
                  style={{ ...input, width: "48px", padding: "3px 5px" }} />
              </label>
              <button type="button" aria-label={`Remove ${s.name}`} onClick={(e) => { e.stopPropagation(); removeSigner(i); }} style={{ background: "none", border: "none", color: C.textTert, cursor: "pointer", fontSize: "16px" }}>×</button>
            </div>
            {s.kind === "external" && <div style={{ fontSize: "11px", color: C.violet, marginTop: "3px" }}>Outside your organisation · {s.email}</div>}
            <input list="s360meanings" aria-label={`Meaning of ${s.name}'s signature`} value={s.meaning} onClick={(e) => e.stopPropagation()}
              onChange={(e) => setSigners(signers.map((x, j) => (j === i ? { ...x, meaning: e.target.value } : x)))} maxLength={200} style={{ ...input, marginTop: "6px" }} />
          </div>
        ))}
        <datalist id="s360meanings">{MEANINGS.map((m) => <option key={m} value={m} />)}</datalist>
        <select value="" onChange={(e) => addMember(e.target.value)} style={{ ...input, marginBottom: "6px" }} aria-label="Add a signer">
          <option value="">+ Add someone from your organisation…</option>
          {candidates.filter((c) => !signers.some((s) => s.kind === "member" && s.user_id === c.user_id)).map((c) => <option key={c.user_id} value={c.user_id}>{c.name} · {c.role}</option>)}
        </select>
        {!outside ? (
          <button type="button" onClick={() => setOutside({ name: "", email: "", identity_basis: "" })} style={btn(C.bg, C.violet, { border: `0.5px dashed ${C.violet}`, width: "100%", marginBottom: "6px" })}>
            + Add someone outside your organisation
          </button>
        ) : (
          <div style={{ border: `0.5px solid ${C.violet}`, background: C.violetBg, borderRadius: "8px", padding: "10px", marginBottom: "8px" }}>
            <label style={label} htmlFor="s360xname">Full name</label>
            <input id="s360xname" value={outside.name} onChange={(e) => setOutside({ ...outside, name: e.target.value })} maxLength={200} style={{ ...input, marginBottom: "6px" }} />
            <label style={label} htmlFor="s360xemail">E-mail address</label>
            <input id="s360xemail" type="email" value={outside.email} onChange={(e) => setOutside({ ...outside, email: e.target.value })} maxLength={254} style={{ ...input, marginBottom: "6px" }} />
            <label style={label} htmlFor="s360xbasis">How do you know this is the right person?</label>
            <input id="s360xbasis" value={outside.identity_basis} onChange={(e) => setOutside({ ...outside, identity_basis: e.target.value })} maxLength={500}
              placeholder="e.g. Principal investigator of site 104 per the 1572" style={{ ...input, marginBottom: "6px" }} />
            <div style={{ fontSize: "11px", color: C.textSec, lineHeight: 1.5, marginBottom: "6px" }}>
              They get an e-mail link that works once, choose their own password, then sign with it. They see only this request.
            </div>
            {outsideProblem && <div style={{ fontSize: "11px", color: C.danger, marginBottom: "6px" }}>{outsideProblem}</div>}
            <div style={{ display: "flex", gap: "6px" }}>
              <button type="button" onClick={() => setOutside(null)} style={btn(C.bg, C.textSec, { flex: 1, border: `0.5px solid ${C.border}` })}>Cancel</button>
              <button type="button" disabled={!!outsideProblem} onClick={addOutside} style={btn(C.violet, "#fff", { flex: 2, opacity: outsideProblem ? 0.6 : 1 })}>Add signer</button>
            </div>
          </div>
        )}
        <div style={{ fontSize: "11px", color: C.textTert, marginBottom: "12px" }}>
          Lower order signs first; the same number signs in parallel.{study ? " People from your organisation need access to this study." : ""}
        </div>

        <div style={{ fontSize: "11px", color: C.textSec, background: C.bgSec, borderRadius: "6px", padding: "8px 10px", lineHeight: 1.55, marginBottom: "12px" }}>
          <strong>What happens next:</strong> the server checks the PDF&apos;s SHA-256, then e-mails the first signers. Each signs with their password.
          When all have signed, the stamped PDF and its certificate of completion are kept in Sign360{study ? " and sent to this study's Document Intake for filing" : ""}.
          {externals > 0 && <div style={{ marginTop: "4px" }}>The {externals === 1 ? "person" : `${externals} people`} outside your organisation will see this request, its signers and its event log, nothing else.</div>}
          {unsigned.length > 0 && signers.length > 0 && <div style={{ color: C.warn, marginTop: "4px" }}>No field placed for {unsigned.map((i) => signers[i].name).join(", ")}: their signature will appear on the certificate page only.</div>}
        </div>

        {problems.length > 0 && file && <div style={{ fontSize: "11px", color: C.danger, marginBottom: "8px" }}>{problems.join(" · ")}</div>}
        {error && <div style={{ fontSize: "12px", color: C.danger, marginBottom: "8px" }}>{error}</div>}
        <div style={{ display: "flex", gap: "8px" }}>
          <button style={btn(C.bg, C.textSec, { flex: 1, border: `0.5px solid ${C.border}` })} onClick={onCancel}>Cancel</button>
          <button disabled={!!busy || problems.length > 0} onClick={send} style={btn(C.primary, "#fff", { flex: 2, opacity: busy || problems.length ? 0.6 : 1 })}>{busy || "Send for signature"}</button>
        </div>
      </div>

      <div style={{ overflowX: "auto" }}>
        {!pdf ? (
          <div style={{ ...card, textAlign: "center", padding: "50px 20px", color: C.textTert, fontSize: "12px" }}>{busy || "Choose a PDF to see its pages here."}</div>
        ) : (
          <>
            <div style={{ fontSize: "12px", color: C.textSec, marginBottom: "10px" }}>
              {active === null ? "Select a signer on the left, then click on a page where their signature goes." : <>Click on a page to place a signature field for <strong style={{ color: SIGNER_COLORS[active % SIGNER_COLORS.length] }}>{signers[active]?.name}</strong>. Click a field to remove it.</>}
            </div>
            {Array.from({ length: pdf.numPages }, (_, i) => (
              <PlacementPage key={i} pdf={pdf} n={i + 1} fields={fields} signers={signers} active={active} onPlace={place} onRemove={(k) => setFields(fields.filter((f) => f.key !== k))} />
            ))}
          </>
        )}
      </div>
    </div>
  );
}
