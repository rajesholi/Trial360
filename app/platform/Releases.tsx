"use client";
// Part 32d (D136): "Releases & validation impact" — every production release with its validation impact, the
// requirements it touches and what the customer should do (docs/trust/release-management.md).
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

const C = {
  orange: "#F97316", bgCard: "#FFFFFF", bg: "#F8FAFC", border: "#E5EDF6", text: "#111827", textSec: "#374151", textMuted: "#6B7280",
  green: "#10B981", greenLight: "#ECFDF5", amber: "#F59E0B", amberLight: "#FFFBEB", red: "#EF4444", redLight: "#FEF2F2",
};
type Release = { id: string; version: string; released_at: string; title: string; summary: string; impact: "none" | "low" | "retest";
  requirement_ids: string[]; affected_controls: string | null; customer_action: string | null; iq_result: string };

const IMPACT: Record<Release["impact"], { label: string; color: string; bg: string; hint: string }> = {
  none: { label: "None", color: C.green, bg: C.greenLight, hint: "No change to validated functions." },
  low: { label: "Low", color: C.amber, bg: C.amberLight, hint: "New or optional function; re-test only if you adopt it." },
  retest: { label: "Re-test", color: C.red, bg: C.redLight, hint: "A validated function or control changed: re-run the affected scenarios." },
};

export default function Releases() {
  const [rows, setRows] = useState<Release[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    apiFetch<{ releases: Release[] }>("/releases").then((r) => setRows(r.releases)).catch((e) => setError(e.message));
  }, []);

  const card = { background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "16px 18px" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div>
        <h1 style={{ fontSize: "14px", fontWeight: 600, color: C.text, margin: 0 }}>Releases &amp; validation impact</h1>
        <p style={{ fontSize: "12px", color: C.textMuted, margin: "4px 0 0" }}>
          Every production release, its validation impact and the requirements it touches. Administrators are e-mailed for
          releases with impact Low or Re-test.
        </p>
      </div>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {(Object.keys(IMPACT) as Release["impact"][]).map((k) => (
          <span key={k} style={{ fontSize: "11px", color: C.textSec }}>
            <span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", color: IMPACT[k].color, background: IMPACT[k].bg }}>{IMPACT[k].label}</span> {IMPACT[k].hint}
          </span>
        ))}
      </div>
      {error && <div role="alert" style={{ ...card, color: C.red, background: C.redLight, fontSize: "12px" }}>{error}</div>}
      {!error && rows === null && <div style={{ ...card, fontSize: "12px", color: C.textMuted }}>Loading releases…</div>}
      {rows?.length === 0 && (
        <div style={{ ...card, textAlign: "center", fontSize: "12px", color: C.textMuted }}>
          <i className="ti ti-rocket" style={{ fontSize: "22px" }} /><div>No releases recorded yet. Each production release appears here with its validation impact.</div>
        </div>
      )}
      {rows?.map((r) => (
        <div key={r.id} style={card}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "13px", fontWeight: 600, color: C.text, flex: 1 }}>{r.title}</span>
            <span style={{ fontSize: "10px", fontWeight: 600, padding: "3px 9px", borderRadius: "20px", color: IMPACT[r.impact].color, background: IMPACT[r.impact].bg }}>Impact: {IMPACT[r.impact].label}</span>
          </div>
          <div style={{ fontSize: "11px", color: C.textMuted, margin: "4px 0 8px" }}>
            {new Date(r.released_at).toLocaleString()} · release <code>{r.version.slice(0, 7)}</code> · IQ on production: {r.iq_result}
          </div>
          <div style={{ fontSize: "12px", color: C.textSec, whiteSpace: "pre-wrap" }}>{r.summary}</div>
          {(r.requirement_ids.length > 0 || r.affected_controls || r.customer_action) && (
            <div style={{ marginTop: "8px", fontSize: "11px", color: C.textSec, background: C.bg, borderRadius: "8px", padding: "8px 10px", display: "flex", flexDirection: "column", gap: "3px" }}>
              {r.requirement_ids.length > 0 && <div><b>Requirements:</b> {r.requirement_ids.join(", ")}</div>}
              {r.affected_controls && <div><b>Affected controls:</b> {r.affected_controls}</div>}
              {r.customer_action && <div><b>What you should do:</b> {r.customer_action}</div>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
