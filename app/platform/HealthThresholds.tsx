"use client";
// Health thresholds (HLT-04): amber and red per indicator, for the whole organisation or for one study (Part 27; the
// study's own threshold wins). Quality leads change them with a reason; every change is audited.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

type Ind = { key: string; label: string; unit: string; direction: string; amber: number; red: number; scope: "study" | "organisation" | "default" };
const C = { text: "#111827", textSec: "#374151", textMuted: "#6B7280", border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF", orange: "#F97316",
  greenDark: "#065F46", greenLight: "#ECFDF5", redDark: "#991B1B", redLight: "#FEF2F2", blue: "#1E40AF", blueLight: "#EFF6FF" };
const input: React.CSSProperties = { fontSize: "12px", padding: "5px 7px", border: `0.5px solid ${C.border}`, borderRadius: "6px", fontFamily: "inherit" };
const btn = (bg: string, color: string): React.CSSProperties => ({ fontSize: "11px", fontWeight: 600, padding: "5px 10px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "8px", cursor: "pointer" });

export default function HealthThresholds({ study }: { study: { id: string; study_id: string } }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ can_edit: boolean; indicators: Ind[] } | null>(null);
  const [reloads, setReloads] = useState(0);
  const [edit, setEdit] = useState<{ key: string; amber: string; red: string; scope: "study" | "organisation"; reason: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!open) return;
    apiFetch<{ can_edit: boolean; indicators: Ind[] }>(`/health-thresholds?study_id=${study.id}`).then(setData).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [open, reloads, study.id]);

  async function save() {
    if (!edit) return;
    setMsg(null);
    try {
      await apiFetch("/health-thresholds", { method: "PUT", body: JSON.stringify({ indicator: edit.key, amber: Number(edit.amber), red: Number(edit.red),
        study_id: edit.scope === "study" ? study.id : null, reason: edit.reason.trim() }) });
      setMsg({ ok: true, text: `Threshold saved for ${edit.scope === "study" ? study.study_id : "the whole organisation"}.` });
      setEdit(null); setReloads((n) => n + 1);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }

  return (
    <div style={{ background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "12px 14px" }}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ display: "flex", gap: "8px", alignItems: "center", background: "none", border: "none", cursor: "pointer", padding: 0, fontFamily: "inherit", width: "100%", textAlign: "left" }}>
        <i className={`ti ti-chevron-${open ? "down" : "right"}`} /><span style={{ fontSize: "13px", fontWeight: 600, color: C.text }}>Thresholds</span>
      </button>
      {open && data && (
        <div style={{ marginTop: "8px", overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
            <thead><tr style={{ background: C.bg }}>{["Indicator", "Amber", "Red", "Set for", ""].map((h) => <th key={h} style={{ textAlign: "left", padding: "6px 8px", fontSize: "11px", fontWeight: 600, color: C.textSec }}>{h}</th>)}</tr></thead>
            <tbody>
              {data.indicators.map((i) => (
                <tr key={i.key} style={{ borderTop: `0.5px solid ${C.border}` }}>
                  <td style={{ padding: "6px 8px" }}>{i.label}</td>
                  <td style={{ padding: "6px 8px" }}>{i.amber}{i.unit}</td>
                  <td style={{ padding: "6px 8px" }}>{i.red}{i.unit}</td>
                  <td style={{ padding: "6px 8px" }}><span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px",
                    background: i.scope === "study" ? C.blueLight : i.scope === "organisation" ? C.greenLight : C.bg, color: i.scope === "study" ? C.blue : i.scope === "organisation" ? C.greenDark : C.textMuted }}>
                    {i.scope === "study" ? `This study` : i.scope === "organisation" ? "Organisation" : "Default"}</span></td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{data.can_edit && <button aria-label={`Change threshold ${i.label}`} onClick={() => setEdit({ key: i.key, amber: String(i.amber), red: String(i.red), scope: "study", reason: "" })} style={btn(C.bgCard, C.textSec)}>Change</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {edit && (
            <div style={{ marginTop: "8px", background: C.bg, borderRadius: "8px", padding: "10px", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end" }}>
              <label style={{ fontSize: "11px", color: C.textSec }}>Amber<br /><input aria-label="Amber threshold" type="number" value={edit.amber} onChange={(e) => setEdit({ ...edit, amber: e.target.value })} style={{ ...input, width: "80px" }} /></label>
              <label style={{ fontSize: "11px", color: C.textSec }}>Red<br /><input aria-label="Red threshold" type="number" value={edit.red} onChange={(e) => setEdit({ ...edit, red: e.target.value })} style={{ ...input, width: "80px" }} /></label>
              <label style={{ fontSize: "11px", color: C.textSec }}>Applies to<br />
                <select aria-label="Threshold scope" value={edit.scope} onChange={(e) => setEdit({ ...edit, scope: e.target.value as "study" | "organisation" })} style={input}>
                  <option value="study">This study ({study.study_id})</option><option value="organisation">Whole organisation</option>
                </select>
              </label>
              <label style={{ fontSize: "11px", color: C.textSec, flex: 1, minWidth: "180px" }}>Reason<br /><input aria-label="Reason for the threshold change" value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} style={{ ...input, width: "100%", boxSizing: "border-box" }} /></label>
              <div style={{ width: "100%", fontSize: "11px", color: C.textMuted }}>What happens next: the indicator&apos;s status is worked out with these values {edit.scope === "study" ? "for this study only (the organisation's value stays for other studies)" : "for every study without its own value"}. The change is audited.</div>
              <button onClick={() => setEdit(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
              <button disabled={edit.reason.trim().length < 3} onClick={save} style={{ ...btn(C.orange, "#fff"), opacity: edit.reason.trim().length < 3 ? 0.5 : 1 }}>Save threshold</button>
            </div>
          )}
        </div>
      )}
      {msg && <div role="status" style={{ marginTop: "8px", fontSize: "12px", padding: "6px 10px", borderRadius: "8px", background: msg.ok ? C.greenLight : C.redLight, color: msg.ok ? C.greenDark : C.redDark }}>{msg.text}</div>}
    </div>
  );
}
