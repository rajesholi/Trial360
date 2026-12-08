"use client";
// Part 32e (D145): opened from the single-use reset link. Supabase turns the link into a recovery session; the user
// chooses a new password, which the server records for password expiry. Users with two-factor sign-in enter their
// code first.
import { useEffect, useState, useSyncExternalStore } from "react";
import { supabase } from "../../../lib/supabase";
import { apiFetch, ApiClientError } from "../../../lib/api/client";
import { MfaGate } from "../Mfa";

const C = { orange: "#F97316", orangeSoft: "#FDBA74", text: "#374151", muted: "#6B7280", red: "#991B1B", green: "#065F46", border: "#E5E7EB", white: "#fff" };
const box: React.CSSProperties = {
  maxWidth: 420, margin: "80px auto", padding: "28px 32px", background: C.white,
  border: `1px solid ${C.border}`, borderRadius: 16, fontFamily: "Arial, sans-serif",
};
const input: React.CSSProperties = {
  width: "100%", fontSize: 13, padding: "9px 11px", border: `1px solid ${C.border}`, borderRadius: 8, marginBottom: 10, boxSizing: "border-box",
};

// Part 37a: a reset started from Sign360 (?app=sign360) returns to the Sign360 sign-in; Part 38: ?app=blog to the blog editor.
const noSubscribe = () => () => undefined;
const appParam = () => new URLSearchParams(window.location.search).get("app") ?? "";
const SIGN_IN: Record<string, string> = { sign360: "/sign360/login", blog: "/blog/write" };

// A reset-link session is marked "otp" by Supabase ("recovery" in older versions); an ordinary sign-in is "password".
// The server makes the final check (isRecoverySession in lib/api/auth.ts).
function isRecoverySession(token: string | undefined): boolean {
  if (!token) return false;
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { amr?: { method?: string }[] };
    return Array.isArray(payload.amr) && payload.amr.some((m) => m?.method === "recovery" || m?.method === "otp");
  } catch {
    return false;
  }
}

export default function ResetPasswordPage() {
  const app = useSyncExternalStore(noSubscribe, appParam, () => "");
  const sign360 = app === "sign360";
  const [ready, setReady] = useState<boolean | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    // The client reads the recovery tokens from the link; give it a moment, then check for the session. Only a session
    // opened by the reset link counts: an ordinary sign-in left in this browser would make the server ask for the
    // current password, which this page has no field for.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || isRecoverySession(session?.access_token)) setReady(true);
    });
    const t = setTimeout(() => supabase.auth.getSession().then(({ data }) => setReady((r) => r ?? isRecoverySession(data.session?.access_token))), 1500);
    return () => { sub.subscription.unsubscribe(); clearTimeout(t); };
  }, []);

  async function save() {
    setError("");
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("The passwords don't match.");
    setSaving(true);
    try {
      await apiFetch("/me/password", { method: "POST", body: JSON.stringify({ new_password: password }) });
      await supabase.auth.signOut();
      setDone(true);
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 403 && /two-factor/i.test(e.message)) setNeedsCode(true);
      else setError(e instanceof Error ? e.message : "Something went wrong");
    }
    setSaving(false);
  }

  if (needsCode) return <MfaGate onPass={() => { setNeedsCode(false); void save(); }} onSignOut={() => { void supabase.auth.signOut(); setReady(false); setNeedsCode(false); }} />;

  return (
    <div style={box}>
      <h1 style={{ fontSize: 22, margin: "0 0 4px" }}>{app === "blog" ? "Trial" : sign360 ? "Sign" : "TMF"}<span style={{ color: C.orange }}>360</span>{app === "blog" ? " Blog" : ""}</h1>
      {ready === null && <p style={{ color: C.muted, fontSize: 13 }}>Checking your link…</p>}
      {ready === false && <p style={{ color: C.red, fontSize: 13 }}>This link is not valid any more. Links work once and expire; use “Forgot password?” on the sign-in page to get a new one. If you are signed in and know your password, change it from your profile instead.</p>}
      {ready && !done && (
        <>
          <p style={{ color: C.text, fontSize: 13, lineHeight: 1.6 }}>Choose a new password. Only you will know it.</p>
          <input style={input} type="password" aria-label="New password" placeholder="New password (at least 8 characters)" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <input style={input} type="password" aria-label="Confirm password" placeholder="Confirm password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          <p style={{ color: C.muted, fontSize: 11, margin: "0 0 10px" }}>What happens next: your password changes, the change is recorded in the audit trail, and you sign in again with the new password.</p>
          {error && <p role="alert" style={{ color: C.red, fontSize: 12, margin: "0 0 10px" }}>{error}</p>}
          <button onClick={save} disabled={saving} style={{ width: "100%", padding: 10, fontSize: 13, fontWeight: 700, color: C.white, background: saving ? C.orangeSoft : C.orange, border: "none", borderRadius: 8, cursor: saving ? "default" : "pointer" }}>
            {saving ? "Saving…" : "Set new password"}
          </button>
        </>
      )}
      {done && (
        <>
          <p style={{ color: C.green, fontSize: 13 }}>Your password has been changed.</p>
          <a href={SIGN_IN[app] ?? "/platform"} style={{ display: "inline-block", padding: "9px 18px", fontSize: 13, fontWeight: 700, color: C.white, background: C.orange, borderRadius: 8, textDecoration: "none" }}>Sign in</a>
        </>
      )}
    </div>
  );
}
