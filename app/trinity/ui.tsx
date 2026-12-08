"use client";
// Shared look for the Trinity page (Part 42c): the Dashboard v1 palette and type, plus small building blocks.
import { useState } from "react";
import { supabase } from "../../lib/supabase";

export const C = {
  orange: "#F97316", orangeDark: "#EA580C", orangeLight: "#FFF7ED", orangeBorder: "#FED7AA",
  navy: "#0F1E3D", navyMid: "#13284F", navyLight: "#1E3A5F", white: "#FFFFFF",
  bg: "#F8FAFC", bgCard: "#FFFFFF", track: "#EEF2F7",
  border: "#E5EDF6", borderHover: "#CBD5E1",
  text: "#0F172A", textSec: "#334155", textMuted: "#64748B", textFaint: "#94A3B8", onNavyMuted: "#A9B8D0",
  green: "#10B981", greenDark: "#047857", greenLight: "#ECFDF5",
  red: "#EF4444", redDark: "#B91C1C", redLight: "#FEF2F2",
  blue: "#3B82F6", blueLight: "#EFF6FF",
  amber: "#F59E0B", amberDark: "#B45309", amberLight: "#FFFBEB",
  purple: "#6D28D9", purpleLight: "#F5F3FF",
  overlay: "rgba(15,30,61,0.45)",
};
export const SANS = "'IBM Plex Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif";
export const DISPLAY = "'Space Grotesk','IBM Plex Sans',-apple-system,'Segoe UI',sans-serif";
export const MONO = "'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,monospace";

// Hover and keyframes can't be inline styles; selectors use data attributes, not classes.
export const CSS = `
@keyframes t3spin{to{transform:rotate(360deg)}}
@keyframes t3blink{0%,100%{opacity:1}50%{opacity:.25}}
[data-t3-hover]{transition:background .15s,border-color .15s}
[data-t3-hover]:hover{background:${C.bg};border-color:${C.borderHover}}
[data-t3-chip]:hover{background:${C.orangeLight};border-color:${C.orangeBorder}}
`;

export const card = (extra: React.CSSProperties = {}): React.CSSProperties => ({
  background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: "12px", padding: "16px 18px", ...extra,
});
export const btn = (kind: "primary" | "ghost" | "danger" = "ghost", extra: React.CSSProperties = {}): React.CSSProperties => ({
  fontSize: "12px", fontWeight: 600, padding: "7px 13px", borderRadius: "8px", cursor: "pointer", fontFamily: SANS,
  display: "inline-flex", alignItems: "center", gap: "6px",
  ...(kind === "primary" ? { background: C.orange, color: C.white, border: `1px solid ${C.orange}` }
    : kind === "danger" ? { background: C.redLight, color: C.redDark, border: `1px solid ${C.red}` }
    : { background: C.bgCard, color: C.textSec, border: `1px solid ${C.border}` }),
  ...extra,
});
export const inputStyle: React.CSSProperties = {
  width: "100%", fontSize: "13px", padding: "8px 10px", border: `1px solid ${C.border}`, borderRadius: "8px",
  outline: "none", fontFamily: SANS, boxSizing: "border-box", background: C.bgCard, color: C.text,
};
export const label: React.CSSProperties = { fontSize: "11px", fontWeight: 600, color: C.textSec, display: "block", marginBottom: "5px" };

export function Badge({ text, color, bg }: { text: string; color: string; bg: string }) {
  return <span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", color, background: bg, whiteSpace: "nowrap" }}>{text}</span>;
}

export function Spinner({ size = 14 }: { size?: number }) {
  return <i className="ti ti-loader-2" style={{ fontSize: `${size}px`, display: "inline-block", animation: "t3spin 1s linear infinite" }} />;
}

export function Empty({ icon, title, hint }: { icon: string; title: string; hint: string }) {
  return (
    <div style={{ textAlign: "center", padding: "36px 20px", color: C.textMuted }}>
      <i className={`ti ${icon}`} style={{ fontSize: "30px", color: C.textFaint }} />
      <div style={{ fontSize: "14px", fontWeight: 600, color: C.textSec, marginTop: "8px" }}>{title}</div>
      <div style={{ fontSize: "12px", marginTop: "4px" }}>{hint}</div>
    </div>
  );
}

export function ErrorLine({ text }: { text: string }) {
  if (!text) return null;
  return <div role="alert" style={{ fontSize: "12px", color: C.redDark, background: C.redLight, border: `1px solid ${C.red}`, borderRadius: "8px", padding: "8px 10px", margin: "8px 0" }}>{text}</div>;
}

/** In-page confirmation (browser dialogs are not used). Optional reason field with a minimum length. */
export function Dialog({ title, body, next, confirm, danger, reasonLabel, onCancel, onConfirm }: {
  title: string; body?: React.ReactNode; next?: string; confirm: string; danger?: boolean; reasonLabel?: string;
  onCancel: () => void; onConfirm: (reason: string) => Promise<void> | void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ok = !reasonLabel || reason.trim().length >= 3;
  return (
    <div role="dialog" aria-modal="true" aria-label={title} style={{ position: "fixed", inset: 0, background: C.overlay, zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}>
      <div style={card({ width: "100%", maxWidth: "460px", padding: "22px" })}>
        <div style={{ fontSize: "15px", fontWeight: 600, color: C.text, fontFamily: DISPLAY, marginBottom: "10px" }}>{title}</div>
        {body && <div style={{ fontSize: "13px", color: C.textSec, marginBottom: "10px" }}>{body}</div>}
        {reasonLabel && (
          <div style={{ marginBottom: "10px" }}>
            <label style={label}>{reasonLabel}</label>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} style={{ ...inputStyle, resize: "vertical" }} />
            {!ok && reason.length > 0 && <div style={{ fontSize: "11px", color: C.redDark, marginTop: "4px" }}>Give a reason of at least 3 characters.</div>}
          </div>
        )}
        {next && <div style={{ fontSize: "12px", color: C.textMuted, marginBottom: "12px" }}><b>What happens next:</b> {next}</div>}
        <ErrorLine text={error} />
        <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
          <button onClick={onCancel} disabled={busy} style={btn()}>Cancel</button>
          <button disabled={!ok || busy} style={btn(danger ? "danger" : "primary", { opacity: !ok || busy ? 0.6 : 1 })}
            onClick={async () => { setBusy(true); setError(""); try { await onConfirm(reason.trim()); } catch (e) { setError((e as Error).message); setBusy(false); } }}>
            {busy && <Spinner size={12} />}{confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

export async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Stores a file in the Documents bucket at <prefix>/<sha256>.<ext>; an identical file already there is fine. */
export async function storeFile(prefix: string, file: File) {
  const hash = await sha256Hex(file);
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
  const path = `${prefix}/${hash}.${ext}`;
  const { error } = await supabase.storage.from("Documents").upload(path, file, { contentType: file.type || undefined });
  if (error && !(String((error as { statusCode?: unknown }).statusCode) === "409" || /already exists|duplicate/i.test(error.message))) throw new Error(error.message);
  return { path, hash };
}

export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "-");
