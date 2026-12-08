"use client";
// Context menu on country and site nodes of the Navigator's My Trial tree (STU-05, Part 28): change the state
// (with a reason; Deactivate for sites), add an expected artifact at that level, and open the panels for
// contacts and access.
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../../lib/api/client";

const C = { primary: "#F97316", text: "#111827", textSec: "#374151", textTert: "#6B7280", border: "#E5E7EB", bg: "#FFFFFF", bgSec: "#F9FAFB", danger: "#991B1B" };
const input: React.CSSProperties = { width: "100%", fontSize: "11px", padding: "5px 7px", border: `0.5px solid ${C.border}`, borderRadius: "6px", boxSizing: "border-box" };
const btn = (bg: string, color: string): React.CSSProperties => ({ fontSize: "11px", fontWeight: 600, padding: "5px 10px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "6px", cursor: "pointer" });
const item: React.CSSProperties = { display: "flex", gap: "6px", alignItems: "center", width: "100%", textAlign: "left", fontSize: "11px", padding: "6px 10px", border: "none", background: "transparent", cursor: "pointer", color: C.textSec };

const COUNTRY: [string, string][] = [["startup", "Start-up"], ["ongoing", "Ongoing"], ["closed", "Closed"]];
const SITE: [string, string][] = [["identified", "Identified"], ["selected", "Selected"], ["qualified", "Qualified"], ["ongoing", "Ongoing"], ["closed", "Closed"], ["deactivated", "Deactivated"]];

type Row = { id: string; status: string; row_version: number };
type Structure = { countries: (Row & { sites: Row[] })[] };
export type NodeAction = "add_expected" | "contacts" | "access";

export default function NodeMenu({ studyId, node, canEdit, canManageAccess, onAction, onChanged }: {
  studyId: string; node: { field: "country" | "site"; value: string; label: string }; canEdit: boolean; canManageAccess: boolean;
  onAction: (a: NodeAction) => void; onChanged: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ row: Row; status: string; reason: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function startChange() {
    setError(""); setBusy(true);
    try {
      const s = await apiFetch<Structure>(`/studies/${studyId}/structure`);
      const row = node.field === "country" ? s.countries.find((c) => c.id === node.value) : s.countries.flatMap((c) => c.sites).find((x) => x.id === node.value);
      if (!row) throw new Error("This country or site is no longer in the study.");
      setState({ row, status: row.status, reason: "" });
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  async function save() {
    if (!state) return;
    setBusy(true); setError("");
    try {
      const path = node.field === "country" ? "countries" : "sites";
      await apiFetch(`/studies/${studyId}/${path}/${node.value}`, { method: "PATCH", body: JSON.stringify({ row_version: state.row.row_version, status: state.status, change_reason: state.reason.trim() }) });
      setState(null); setOpen(false);
      onChanged(`${node.label}: state changed to ${(node.field === "country" ? COUNTRY : SITE).find(([k]) => k === state.status)?.[1] ?? state.status}.`);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  const options = node.field === "country" ? COUNTRY : SITE;
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button aria-label={`Actions for ${node.label}`} aria-haspopup="menu" aria-expanded={open} onClick={() => { setOpen(!open); setState(null); setError(""); }}
        style={{ width: "20px", border: "none", background: "transparent", cursor: "pointer", color: C.textTert, padding: 0 }}>
        <i className="ti ti-dots-vertical" style={{ fontSize: "12px" }} />
      </button>
      {open && (
        <div role="menu" aria-label={`${node.label} actions`} style={{ position: "absolute", right: 0, top: "20px", zIndex: 20, width: "250px", background: C.bg, border: `0.5px solid ${C.border}`, borderRadius: "8px", boxShadow: "0 6px 20px rgba(0,0,0,0.12)", padding: "4px 0" }}>
          {!state ? (
            <>
              {canEdit && <button role="menuitem" disabled={busy} onClick={startChange} style={item}><i className="ti ti-switch-horizontal" /> Change state…</button>}
              {canEdit && <button role="menuitem" onClick={() => { setOpen(false); onAction("add_expected"); }} style={item}><i className="ti ti-file-plus" /> Add expected artifact</button>}
              {canEdit && <button role="menuitem" onClick={() => { setOpen(false); onAction("contacts"); }} style={item}><i className="ti ti-address-book" /> Add contact</button>}
              {canManageAccess && <button role="menuitem" onClick={() => { setOpen(false); onAction("access"); }} style={item}><i className="ti ti-lock-access" /> Manage access</button>}
              {!canEdit && !canManageAccess && <div style={{ ...item, cursor: "default", color: C.textTert }}>Your role cannot change this {node.field}.</div>}
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", padding: "8px 10px" }}>
              <div style={{ fontSize: "11px", fontWeight: 600, color: C.text }}>{node.label}</div>
              <select aria-label="New state" value={state.status} onChange={(e) => setState({ ...state, status: e.target.value })} style={input}>
                {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <input aria-label="Reason for the state change" placeholder="Reason (audited)" value={state.reason} onChange={(e) => setState({ ...state, reason: e.target.value })} style={input} />
              <div style={{ fontSize: "10px", color: C.textTert }}>What happens next: the {node.field} moves to the new state{state.status === "deactivated" ? " and is taken out of use (it is never removed)" : ""}; the change and your reason go into the audit trail.</div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button disabled={busy || state.status === state.row.status || state.reason.trim().length < 3} onClick={save}
                  style={{ ...btn(C.primary, "#fff"), opacity: busy || state.status === state.row.status || state.reason.trim().length < 3 ? 0.6 : 1 }}>Change state</button>
                <button onClick={() => setState(null)} style={btn(C.bg, C.textSec)}>Back</button>
              </div>
            </div>
          )}
          {error && <div role="alert" style={{ fontSize: "11px", color: C.danger, padding: "4px 10px" }}>{error}</div>}
        </div>
      )}
    </div>
  );
}
