"use client";
// Admin portal → Sales → Sales Messages: messages sent from the public "Talk to sales" page (/contact.html).
// Read with the admin's own session (platform-admin policy on sales_inquiries); status and notes go through
// POST /api/v1/admin/sales/:id/status.
import { useState } from "react";
import { P, card, fmtWhen, h1, td, th } from "./_kit/theme";

export type SalesRow = {
  id: string; full_name: string; email: string; company: string | null; subject: string; message: string;
  status: "New" | "Contacted" | "Closed"; notes: string | null; created_at: string; updated_at: string | null;
};

const STATUS: SalesRow["status"][] = ["New", "Contacted", "Closed"];
const badge = (s: string) => s === "New"
  ? { background: P.primaryLight, color: P.primaryDark }
  : s === "Contacted" ? { background: P.blueLight, color: P.blueDark } : { background: P.successLight, color: P.successDark };
const NEXT: Record<SalesRow["status"], string> = {
  New: "the message goes back to the New list and counts in the sidebar badge again.",
  Contacted: "the message is marked as answered and leaves the New count. Nothing is sent to the sender.",
  Closed: "the message is closed. You can reopen it at any time. Nothing is sent to the sender.",
};

export function SalesPanel({ rows, onRefresh, onSave }: {
  rows: SalesRow[];
  onRefresh: () => void;
  onSave: (id: string, status: SalesRow["status"], notes: string) => Promise<string | null>;
}) {
  const [filter, setFilter] = useState<"All" | SalesRow["status"]>("All");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState<SalesRow["status"]>("New");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const q = search.trim().toLowerCase();
  const shown = rows.filter((r) => (filter === "All" || r.status === filter)
    && (!q || [r.full_name, r.email, r.company, r.subject].some((v) => (v ?? "").toLowerCase().includes(q))));
  const selected = rows.find((r) => r.id === selectedId) ?? null;

  function open(r: SalesRow) {
    setSelectedId(r.id); setStatus(r.status); setNotes(r.notes ?? ""); setError("");
  }

  const dirty = !!selected && (status !== selected.status || notes.trim() !== (selected.notes ?? ""));

  async function save() {
    if (!selected || !dirty) return;
    setSaving(true); setError("");
    const msg = await onSave(selected.id, status, notes.trim());
    setSaving(false);
    if (msg) setError(msg);
  }

  const count = (s: SalesRow["status"]) => rows.filter((r) => r.status === s).length;
  const pill = (active: boolean) => ({ fontSize: "12.5px", padding: "5px 12px", borderRadius: "999px", cursor: "pointer",
    border: `1px solid ${active ? P.primary : P.border}`, background: active ? P.primaryLight : P.bg, color: active ? P.primaryDark : P.textSec });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
        <div>
          <h1 style={h1}>Sales Messages ({rows.length})</h1>
          <p style={{ fontSize: "12.5px", color: P.textTert, marginTop: "2px" }}>Sent from the Talk to sales page. The team is also emailed when one arrives.</p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          {(["All", ...STATUS] as const).map((s) => (
            <button key={s} onClick={() => setFilter(s)} style={pill(filter === s)}>{s}{s !== "All" ? ` (${count(s)})` : ""}</button>
          ))}
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, subject..."
            style={{ fontSize: "12.5px", border: `1px solid ${P.border}`, borderRadius: "12px", padding: "6px 10px", width: "210px" }} />
          <button onClick={onRefresh} title="Refresh" style={{ fontSize: "12.5px", padding: "6px 10px", border: `1px solid ${P.border}`, borderRadius: "12px", background: P.bg, cursor: "pointer" }}>
            <i className="ti ti-refresh" /> Refresh
          </button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: selected ? "minmax(0,1.1fr) minmax(0,1fr)" : "1fr", gap: "12px", alignItems: "start" }}>
        <div style={{ ...card, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13.5px" }}>
            <thead><tr style={{ borderBottom: `1px solid ${P.border}` }}>{["From", "Subject", "Status", "Received"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {shown.length === 0 ? (
                <tr><td colSpan={4} style={{ ...td, textAlign: "center", padding: "2rem", color: P.textTert }}>
                  {rows.length === 0 ? "No sales messages yet. They appear here as soon as someone sends the form." : "No messages match this filter."}
                </td></tr>
              ) : shown.map((r) => (
                <tr key={r.id} onClick={() => open(r)} title="Open message"
                  style={{ borderBottom: `1px solid ${P.bgTert}`, cursor: "pointer", background: r.id === selectedId ? P.primaryLight : undefined }}>
                  <td style={td}>
                    <div style={{ fontWeight: r.status === "New" ? 600 : 500, color: P.text, fontSize: "13.5px" }}>{r.full_name}</div>
                    <div style={{ fontSize: "12px", color: P.textTert }}>{r.company ? `${r.company} · ` : ""}{r.email}</div>
                  </td>
                  <td style={{ ...td, maxWidth: "260px" }}>
                    <div style={{ color: P.text, fontWeight: r.status === "New" ? 600 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.subject}</div>
                    <div style={{ fontSize: "12px", color: P.textTert, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.message}</div>
                  </td>
                  <td style={td}><span style={{ ...badge(r.status), fontSize: "12px", fontWeight: 600, padding: "2px 8px", borderRadius: "999px" }}>{r.status}</span></td>
                  <td style={{ ...td, color: P.textTert, whiteSpace: "nowrap" }}>{fmtWhen(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {selected && (
          <div style={{ ...card, padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: "14px", fontWeight: 600, color: P.text }}>{selected.subject}</div>
                <div style={{ fontSize: "12.5px", color: P.textTert, marginTop: "2px" }}>Received {fmtWhen(selected.created_at)}</div>
              </div>
              <button onClick={() => setSelectedId(null)} title="Close" style={{ border: "none", background: "none", cursor: "pointer", color: P.textTert, fontSize: "16px" }}>
                <i className="ti ti-x" />
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "90px 1fr", rowGap: "6px", fontSize: "13.5px" }}>
              <span style={{ color: P.textTert }}>Name</span><span style={{ color: P.text }}>{selected.full_name}</span>
              <span style={{ color: P.textTert }}>Email</span><a href={`mailto:${selected.email}`} style={{ color: P.blueDark }}>{selected.email}</a>
              <span style={{ color: P.textTert }}>Company</span><span style={{ color: P.text }}>{selected.company || "-"}</span>
            </div>

            <div style={{ background: P.bgSec, border: `1px solid ${P.border}`, borderRadius: "12px", padding: "12px", fontSize: "13.5px", color: P.text, whiteSpace: "pre-wrap", lineHeight: 1.55, maxHeight: "260px", overflowY: "auto" }}>
              {selected.message}
            </div>

            <a href={`mailto:${selected.email}?subject=${encodeURIComponent(`Re: ${selected.subject}`)}`}
              style={{ alignSelf: "flex-start", fontSize: "12.5px", padding: "7px 14px", background: P.navy, color: "#fff", borderRadius: "12px", textDecoration: "none" }}>
              <i className="ti ti-mail" /> Reply by email
            </a>

            <div style={{ borderTop: `1px solid ${P.border}`, paddingTop: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
              <label style={{ fontSize: "12.5px", fontWeight: 600, color: P.textSec }}>Status</label>
              <div style={{ display: "flex", gap: "6px" }}>
                {STATUS.map((s) => <button key={s} onClick={() => setStatus(s)} style={pill(status === s)}>{s}</button>)}
              </div>
              <label htmlFor="sales-notes" style={{ fontSize: "12.5px", fontWeight: 600, color: P.textSec, marginTop: "4px" }}>Internal notes <span style={{ fontWeight: 400, color: P.textTert }}>(only admins see these)</span></label>
              <textarea id="sales-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} rows={3}
                placeholder="e.g. Called on 21 Nov, sending pricing"
                style={{ fontSize: "13.5px", border: `1px solid ${P.borderSec}`, borderRadius: "12px", padding: "8px 10px", resize: "vertical", fontFamily: "inherit" }} />
              {status !== selected.status && (
                <p style={{ fontSize: "12.5px", color: P.textSec, margin: 0 }}><strong>What happens next:</strong> {NEXT[status]}</p>
              )}
              {error && <p style={{ fontSize: "12.5px", color: P.danger, margin: 0 }}>{error}</p>}
              <button onClick={save} disabled={!dirty || saving}
                style={{ alignSelf: "flex-start", fontSize: "12.5px", padding: "7px 16px", border: "none", borderRadius: "12px",
                  background: dirty && !saving ? P.primary : P.bgTert, color: dirty && !saving ? "#fff" : P.textMuted, cursor: dirty && !saving ? "pointer" : "default" }}>
                {saving ? "Saving..." : "Save"}
              </button>
              {selected.updated_at && <p style={{ fontSize: "12px", color: P.textTert, margin: 0 }}>Last updated {fmtWhen(selected.updated_at)}</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
