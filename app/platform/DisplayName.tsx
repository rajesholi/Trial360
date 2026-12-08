"use client";
// Display name per user (Part 27, USR-01): set by the user or an administrator. The change is audited by the database
// (user_roles access audit).
import { useState } from "react";
import { supabase } from "../../lib/supabase";

const C = { textSec: "#374151", textMuted: "#6B7280", border: "#E5E7EB", orange: "#F97316", red: "#991B1B" };

export default function DisplayName({ id, email, value, canEdit, onSaved }: { id: string; email: string; value: string | null; canEdit: boolean; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value ?? "");
  const [error, setError] = useState("");
  if (!editing) {
    return (
      <span style={{ fontSize: "11px", color: value ? C.textSec : C.textMuted }}>
        {value || "-"}{" "}
        {canEdit && <button aria-label={`Edit display name for ${email}`} onClick={() => { setText(value ?? ""); setEditing(true); setError(""); }}
          style={{ fontSize: "10px", border: "none", background: "transparent", color: C.orange, cursor: "pointer" }}><i className="ti ti-pencil" /></button>}
      </span>
    );
  }
  async function save() {
    const { error: e } = await supabase.from("user_roles").update({ display_name: text.trim() || null }).eq("id", id);
    if (e) { setError(e.message); return; }
    setEditing(false); onSaved();
  }
  return (
    <span style={{ display: "flex", gap: "4px", alignItems: "center" }}>
      <input aria-label={`Display name for ${email}`} autoFocus value={text} maxLength={100} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEditing(false); }}
        style={{ fontSize: "11px", padding: "3px 6px", border: `0.5px solid ${C.border}`, borderRadius: "6px", width: "120px" }} />
      <button onClick={save} style={{ fontSize: "10px", padding: "3px 8px", border: "none", borderRadius: "6px", background: C.orange, color: "#fff", cursor: "pointer" }}>Save</button>
      {error && <span role="alert" style={{ fontSize: "10px", color: C.red }}>{error}</span>}
    </span>
  );
}
