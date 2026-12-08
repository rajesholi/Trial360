"use client";
// Training environment per user (Part 23, PLT-05). A training-only user reaches training studies only. Administrators
// change it for other users with a reason; the change is audited by the database.
import { useState } from "react";
import { apiFetch } from "../../lib/api/client";

const C = { text: "#111827", textSec: "#374151", textMuted: "#6B7280", border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF",
  amber: "#92400E", amberLight: "#FFFBEB", green: "#065F46", greenLight: "#ECFDF5", red: "#991B1B", orange: "#F97316" };
const pill = (training: boolean): React.CSSProperties => ({ fontSize: "10px", padding: "3px 10px", border: `0.5px solid ${C.border}`, borderRadius: "6px", fontWeight: 500,
  background: training ? C.amberLight : C.greenLight, color: training ? C.amber : C.green });

export default function UserEnvironment({ userId, email, trainingOnly, canChange, onChanged }: {
  userId: string; email: string; trainingOnly: boolean; canChange: boolean; onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = trainingOnly ? "Training only" : "Production";
  if (!canChange) return <span style={{ ...pill(trainingOnly), border: "none" }}>{label}</span>;
  if (!editing) return <button aria-label={`Environment for ${email}: ${label}`} onClick={() => { setEditing(true); setReason(""); setError(""); }} style={{ ...pill(trainingOnly), cursor: "pointer" }}>{label}</button>;

  async function save() {
    setBusy(true); setError("");
    try {
      await apiFetch(`/users/${userId}/training`, { method: "PUT", body: JSON.stringify({ training_only: !trainingOnly, reason: reason.trim() }) });
      setEditing(false); onChanged();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  return (
    <div style={{ minWidth: "220px", display: "flex", flexDirection: "column", gap: "4px" }}>
      <input aria-label={`Reason to change the environment for ${email}`} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} placeholder="Reason (audited)"
        style={{ fontSize: "11px", padding: "4px 6px", border: `0.5px solid ${C.border}`, borderRadius: "6px", fontFamily: "inherit" }} />
      <div style={{ fontSize: "10px", color: C.textMuted }}>
        What happens next: {trainingOnly ? "the user can reach production studies again (where they have access)." : "the user can open training studies only; any study they create is a training study."}
      </div>
      {error && <div role="alert" style={{ fontSize: "10px", color: C.red }}>{error}</div>}
      <div style={{ display: "flex", gap: "4px" }}>
        <button onClick={() => setEditing(false)} style={{ fontSize: "10px", padding: "3px 8px", border: `0.5px solid ${C.border}`, borderRadius: "6px", background: C.bgCard, cursor: "pointer" }}>Cancel</button>
        <button disabled={busy || reason.trim().length < 3} onClick={save}
          style={{ fontSize: "10px", padding: "3px 8px", border: "none", borderRadius: "6px", background: C.orange, color: "#fff", cursor: "pointer", opacity: busy || reason.trim().length < 3 ? 0.5 : 1 }}>
          {trainingOnly ? "Move to production" : "Make training only"}
        </button>
      </div>
    </div>
  );
}
