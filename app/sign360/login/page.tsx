"use client";
// Standalone Sign360 sign-in (Part 37b). Goes through POST /api/auth/sign-in like TMF360 (Part 32e): failed attempts
// count towards lockout and an expired password must be changed here. Two-factor follows in the Sign360 shell.
import { useState, useSyncExternalStore } from "react";
import { supabase } from "../../../lib/supabase";
import { C, btn, input, label } from "../SignViews";

const noSubscribe = () => () => undefined;
const query = () => window.location.search;
// Only paths inside Sign360 are followed after sign-in.
const safeNext = (search: string) => {
  const n = new URLSearchParams(search).get("next") ?? "";
  return /^\/sign360(\/[A-Za-z0-9/_-]*)?$/.test(n) ? n : "/sign360";
};

export default function Sign360Login() {
  const search = useSyncExternalStore(noSubscribe, query, () => "");
  const reason = new URLSearchParams(search).get("reason");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [expired, setExpired] = useState<number | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setMessage("");
    if (expired !== null && newPassword.length < 8) { setError("Choose a new password of at least 8 characters."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/sign-in", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password, ...(expired !== null ? { new_password: newPassword } : {}) }) });
      const body = await res.json().catch(() => null);
      if (res.status === 409 && body?.password_expired) { setExpired(body.max_age_days ?? 0); return; }
      if (!res.ok) { setError(body?.error?.message ?? "Sign-in failed"); return; }
      const { error: sErr } = await supabase.auth.setSession(body.session);
      if (sErr) { setError(sErr.message); return; }
      window.location.replace(safeNext(search));
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    setError(""); setMessage("");
    if (!email.trim()) { setError("Enter your e-mail address first."); return; }
    const res = await fetch("/api/auth/password-reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), app: "sign360" }) });
    const body = await res.json().catch(() => null);
    if (res.ok) setMessage(body?.message ?? "A link to choose a new password is on its way."); else setError(body?.error?.message ?? "Could not send the link");
  }

  return (
    <div style={{ minHeight: "100vh", background: C.bgSec, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px", fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <form onSubmit={signIn} style={{ background: C.bg, border: `0.5px solid ${C.border}`, borderRadius: "14px", padding: "28px", width: "100%", maxWidth: "380px" }}>
        <div style={{ fontWeight: 700, fontSize: "22px", color: C.text }}>Sign<span style={{ color: C.primary }}>360</span></div>
        <div style={{ fontSize: "12px", color: C.textTert, margin: "2px 0 20px" }}>Electronic signatures for clinical trials · Trial360 OS</div>
        {reason && <div style={{ fontSize: "12px", color: C.warn, background: C.warnBg, borderRadius: "6px", padding: "8px 10px", marginBottom: "12px" }}>{reason}</div>}

        <label style={label} htmlFor="email">E-mail</label>
        <input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={{ ...input, marginBottom: "10px", fontSize: "13px" }} required />
        <label style={label} htmlFor="password">Password</label>
        <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ ...input, marginBottom: "12px", fontSize: "13px" }} required />
        {expired !== null && <>
          <div style={{ fontSize: "12px", color: C.warn, marginBottom: "8px" }}>Your password has expired{expired ? ` (passwords last ${expired} days)` : ""}. Choose a new one to continue.</div>
          <label style={label} htmlFor="newpw">New password</label>
          <input id="newpw" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} style={{ ...input, marginBottom: "12px", fontSize: "13px" }} />
        </>}
        {error && <div role="alert" style={{ fontSize: "12px", color: C.danger, marginBottom: "10px" }}>{error}</div>}
        {message && <div style={{ fontSize: "12px", color: C.success, marginBottom: "10px" }}>{message}</div>}
        <button type="submit" disabled={busy} style={btn(C.primary, "#fff", { width: "100%", padding: "10px", fontSize: "13px", opacity: busy ? 0.7 : 1 })}>{busy ? "Signing in…" : "Sign in"}</button>
        <button type="button" onClick={forgot} style={{ ...btn("transparent", C.textSec), width: "100%", marginTop: "8px", fontWeight: 500 }}>Forgot password?</button>
        <div style={{ fontSize: "11px", color: C.textTert, marginTop: "14px", lineHeight: 1.5 }}>
          Asked to sign for the first time? Use the link in your e-mail to choose your password.
        </div>
      </form>
    </div>
  );
}
