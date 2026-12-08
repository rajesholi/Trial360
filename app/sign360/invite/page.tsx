"use client";
// Part 37b (D183): an invited signer opens the single-use link from their e-mail (#t=<token>) and chooses a password.
// The token stays in the URL fragment, so it never reaches server logs; it is sent once, in the body, to be checked.
import { useState, useSyncExternalStore } from "react";
import { supabase } from "../../../lib/supabase";
import { C, btn, input, label } from "../SignViews";

const noSubscribe = () => () => undefined;
const tokenFromHash = () => new URLSearchParams(window.location.hash.slice(1)).get("t") ?? "";

export default function Sign360Invite() {
  const token = useSyncExternalStore(noSubscribe, tokenFromHash, () => "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) { setError("Use at least 8 characters."); return; }
    if (password !== confirm) { setError("The passwords don't match."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/v1/sign360/invitations/accept", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) { setError(body?.error?.message ?? "The link could not be used"); return; }
      // Signed in through the server, like every Sign360 sign-in (attempts count towards lockout).
      const signIn = await fetch("/api/auth/sign-in", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: body.email, password }) });
      const s = await signIn.json().catch(() => null);
      if (!signIn.ok) { window.location.replace("/sign360/login"); return; }
      await supabase.auth.setSession(s.session);
      window.history.replaceState(null, "", "/sign360/invite");   // drop the used token from the address bar
      window.location.replace(`/sign360/r/${body.request_id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", background: C.bgSec, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px", fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <form onSubmit={submit} style={{ background: C.bg, border: `0.5px solid ${C.border}`, borderRadius: "14px", padding: "28px", width: "100%", maxWidth: "400px" }}>
        <div style={{ fontWeight: 700, fontSize: "22px", color: C.text }}>Sign<span style={{ color: C.primary }}>360</span></div>
        <div style={{ fontSize: "12px", color: C.textTert, margin: "2px 0 18px" }}>You have been asked to sign a document</div>
        {!token ? (
          <div style={{ fontSize: "13px", color: C.danger }}>This page needs the link from your e-mail. Open the link again, or <a href="/sign360/login" style={{ color: C.primary }}>sign in</a> if you already chose a password.</div>
        ) : <>
          <div style={{ fontSize: "13px", color: C.textSec, lineHeight: 1.6, marginBottom: "14px" }}>
            Choose your password. You will use it to sign in and to confirm each signature. Only you know it.
          </div>
          <label style={label} htmlFor="pw">Password</label>
          <input id="pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ ...input, marginBottom: "10px", fontSize: "13px" }} />
          <label style={label} htmlFor="pw2">Confirm password</label>
          <input id="pw2" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} style={{ ...input, marginBottom: "12px", fontSize: "13px" }} />
          <div style={{ fontSize: "11px", color: C.textTert, lineHeight: 1.5, marginBottom: "12px" }}>
            <strong>What happens next:</strong> this link stops working, your e-mail address is confirmed, and the document opens for you to review and sign.
          </div>
          {error && <div role="alert" style={{ fontSize: "12px", color: C.danger, marginBottom: "10px" }}>{error}</div>}
          <button type="submit" disabled={busy || !password || !confirm} style={btn(C.primary, "#fff", { width: "100%", padding: "10px", fontSize: "13px", opacity: busy || !password || !confirm ? 0.7 : 1 })}>
            {busy ? "Saving…" : "Choose password and continue"}
          </button>
        </>}
      </form>
    </div>
  );
}
