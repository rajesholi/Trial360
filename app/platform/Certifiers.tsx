"use client";
// Designated certifiers of a study (Part 27, CCP-02). Without the "designated only" rule, the document owner, an
// approver or a designated certifier may certify a copy; with it, only designated certifiers may. Changes are audited.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

type Data = { designated_only: boolean; certifiers: { id: string; user_id: string; name: string; email: string | null }[]; members: { user_id: string; name: string; role: string }[] };
const C = { text: "#111827", textSec: "#374151", textMuted: "#6B7280", border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF", orange: "#F97316",
  greenDark: "#065F46", greenLight: "#ECFDF5", redDark: "#991B1B", redLight: "#FEF2F2" };
const input: React.CSSProperties = { width: "100%", fontSize: "12px", padding: "6px 8px", border: `0.5px solid ${C.border}`, borderRadius: "6px", boxSizing: "border-box", fontFamily: "inherit" };
const btn = (bg: string, color: string): React.CSSProperties => ({ fontSize: "12px", fontWeight: 600, padding: "6px 12px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "8px", cursor: "pointer" });

export default function Certifiers({ study, canManage }: { study: { id: string }; canManage: boolean }) {
  const [d, setD] = useState<Data | null>(null);
  const [reloads, setReloads] = useState(0);
  const [pick, setPick] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { apiFetch<Data>(`/studies/${study.id}/certifiers`).then(setD).catch(() => setD(null)); }, [study.id, reloads]);
  if (!d) return null;
  const ok = reason.trim().length >= 3;

  async function run(text: string, fn: () => Promise<unknown>) {
    setMsg(null);
    try { await fn(); setMsg({ ok: true, text }); setReason(""); setPick(""); setReloads((n) => n + 1); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }
  const available = d.members.filter((m) => !d.certifiers.some((c) => c.user_id === m.user_id));

  return (
    <div style={{ background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "14px 16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <div style={{ fontSize: "13px", fontWeight: 600, color: C.text, flex: 1 }}>Certified copies</div>
        <span style={{ fontSize: "11px", fontWeight: 600, padding: "3px 10px", borderRadius: "20px", background: d.designated_only ? C.greenLight : C.bg, color: d.designated_only ? C.greenDark : C.textSec }}>
          {d.designated_only ? "Designated certifiers only" : "Owner, approver or designated certifier"}
        </span>
      </div>
      <div style={{ fontSize: "12px", color: C.textMuted, margin: "4px 0 8px" }}>Who may certify a copy as true to its original in this study.</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "8px" }}>
        {d.certifiers.length === 0 && <span style={{ fontSize: "12px", color: C.textMuted }}>No designated certifiers.</span>}
        {d.certifiers.map((c) => (
          <span key={c.id} style={{ fontSize: "12px", padding: "3px 8px", borderRadius: "20px", background: C.bg, border: `0.5px solid ${C.border}`, display: "flex", gap: "6px", alignItems: "center" }}>
            {c.name}
            {canManage && <button aria-label={`Remove certifier ${c.name}`} disabled={!ok} onClick={() => run(`${c.name} removed.`, () => apiFetch(`/study-certifiers/${c.id}/remove`, { method: "POST", body: JSON.stringify({ reason: reason.trim() }) }))}
              style={{ border: "none", background: "transparent", cursor: ok ? "pointer" : "default", color: ok ? C.redDark : C.textMuted }}><i className="ti ti-x" /></button>}
          </span>
        ))}
      </div>
      {canManage && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "8px" }}>
          <select aria-label="Add a designated certifier" value={pick} onChange={(e) => setPick(e.target.value)} style={input}>
            <option value="">Add a designated certifier…</option>
            {available.map((m) => <option key={m.user_id} value={m.user_id}>{m.name} ({m.role})</option>)}
          </select>
          <input aria-label="Reason for the certification change" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (audited)" style={input} />
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button disabled={!pick || !ok} onClick={() => run("Certifier added.", () => apiFetch(`/studies/${study.id}/certifiers`, { method: "POST", body: JSON.stringify({ user_id: pick, reason: reason.trim() }) }))}
              style={{ ...btn(C.orange, "#fff"), opacity: pick && ok ? 1 : 0.5 }}>Add certifier</button>
            <button disabled={!ok} onClick={() => run(d.designated_only ? "Owners and approvers may certify again." : "Only designated certifiers may certify now.",
              () => apiFetch(`/studies/${study.id}/certification-policy`, { method: "PUT", body: JSON.stringify({ designated_only: !d.designated_only, reason: reason.trim() }) }))}
              style={{ ...btn(C.bgCard, C.textSec), opacity: ok ? 1 : 0.5 }}>{d.designated_only ? "Allow owners and approvers too" : "Only designated certifiers"}</button>
          </div>
          <div style={{ gridColumn: "1 / -1", fontSize: "11px", color: C.textMuted }}>What happens next: the rule applies to the next certification in this study; earlier certifications are not changed. Every change is audited.</div>
        </div>
      )}
      {msg && <div role="status" style={{ marginTop: "8px", fontSize: "12px", padding: "6px 10px", borderRadius: "8px", background: msg.ok ? C.greenLight : C.redLight, color: msg.ok ? C.greenDark : C.redDark }}>{msg.text}</div>}
    </div>
  );
}
