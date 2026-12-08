"use client";
// Part 32e (D143, D144; 21 CFR 11.10(j), 11.100, 11.200(a)(1)): shown by apiFetch when the server needs the user's
// identity before their first signature of this session. Asks for user ID (e-mail) and password and, the first time,
// acceptance of the electronic signature statement; then the signature the user started is sent again.
import { useEffect, useRef, useState } from "react";
import { apiFetch, ApiClientError, setSigningPrompt } from "../../lib/api/client";

const C = {
  orange: "#F97316", bgCard: "#FFFFFF", bg: "#F8FAFC", border: "#E5EDF6", text: "#111827", textSec: "#374151",
  textMuted: "#6B7280", red: "#EF4444", redLight: "#FEF2F2", amberLight: "#FFFBEB",
};

type Statement = { version: string; text: string };

export default function SigningIdentityDialog() {
  const [open, setOpen] = useState(false);
  const [statement, setStatement] = useState<Statement | null>(null);
  const [needsAck, setNeedsAck] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    setSigningPrompt((details) => new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setStatement(details.statement ?? null);
      setNeedsAck(!details.acknowledged);
      setEmail(""); setPassword(""); setAck(false); setError(""); setBusy(false);
      setOpen(true);
    }));
    return () => setSigningPrompt(null);
  }, []);

  function close(ok: boolean) {
    setOpen(false);
    setPassword("");
    resolver.current?.(ok);
    resolver.current = null;
  }

  async function confirm() {
    setBusy(true); setError("");
    try {
      await apiFetch("/me/signing", { method: "POST", body: JSON.stringify({ email: email.trim(), password, acknowledge: needsAck ? ack : false }) });
      close(true);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not confirm your identity");
      setBusy(false);
    }
  }

  if (!open) return null;
  const ready = email.trim().length > 2 && password.length > 0 && (!needsAck || ack) && !busy;
  const input = { width: "100%", fontSize: "13px", padding: "8px 10px", border: `0.5px solid ${C.border}`, borderRadius: "8px",
    outline: "none", fontFamily: "inherit", boxSizing: "border-box" as const };
  const label = { fontSize: "11px", fontWeight: 600, color: C.textSec, display: "block", marginBottom: "5px" };

  return (
    <div role="dialog" aria-modal="true" aria-label="Confirm your identity to sign"
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}>
      <div style={{ background: C.bgCard, borderRadius: "14px", padding: "24px", width: "100%", maxWidth: "480px", maxHeight: "85vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "12px" }}>
          <div style={{ fontSize: "15px", fontWeight: 600, color: C.text }}><i className="ti ti-signature" /> Confirm your identity to sign</div>
          <button onClick={() => close(false)} aria-label="Close" style={{ background: "none", border: "none", fontSize: "20px", cursor: "pointer", color: C.textMuted }}>×</button>
        </div>
        <p style={{ fontSize: "12px", color: C.textSec, marginTop: 0 }}>
          This is your first signature since you signed in. Enter your user ID (your e-mail address) and your password. Later
          signatures in this session need your password only.
        </p>
        {needsAck && statement && (
          <label style={{ display: "flex", gap: "8px", alignItems: "flex-start", background: C.amberLight, border: `0.5px solid ${C.border}`, borderRadius: "8px", padding: "10px 12px", marginBottom: "12px", fontSize: "12px", color: C.text, cursor: "pointer" }}>
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} aria-label="Accept the electronic signature statement" style={{ marginTop: "2px" }} />
            <span>{statement.text}</span>
          </label>
        )}
        <div style={{ marginBottom: "12px" }}>
          <label style={label}>User ID (e-mail)</label>
          <input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" aria-label="User ID" style={input} />
        </div>
        <div style={{ marginBottom: "12px" }}>
          <label style={label}>Password</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" aria-label="Signing password"
            onKeyDown={(e) => { if (e.key === "Enter" && ready) confirm(); }} style={input} />
        </div>
        <div style={{ fontSize: "11px", color: C.textMuted, background: C.bg, borderRadius: "8px", padding: "8px 10px" }}>
          <b>What happens next:</b> {needsAck ? "your acceptance of the statement is recorded with the server's date and time; " : ""}
          this session is confirmed for signing and the signature you started is sent. Repeated wrong entries lock your account.
        </div>
        {error && <div role="alert" style={{ marginTop: "10px", fontSize: "12px", color: C.red, background: C.redLight, borderRadius: "8px", padding: "8px 10px" }}>{error}</div>}
        <div style={{ display: "flex", gap: "8px", marginTop: "18px" }}>
          <button onClick={() => close(false)} style={{ flex: 1, padding: "10px", border: `0.5px solid ${C.border}`, borderRadius: "8px", background: C.bgCard, cursor: "pointer", fontSize: "13px" }}>Cancel</button>
          <button onClick={confirm} disabled={!ready} style={{ flex: 2, padding: "10px", background: C.orange, color: "#fff", border: "none", borderRadius: "8px", cursor: ready ? "pointer" : "default", fontSize: "13px", fontWeight: 600, opacity: ready ? 1 : 0.5 }}>
            {busy ? "Confirming..." : "Confirm and sign"}
          </button>
        </div>
      </div>
    </div>
  );
}
