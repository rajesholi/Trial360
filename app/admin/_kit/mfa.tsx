"use client";
// Part 44: two-factor sign-in for the platform-admin portals. After the password, an admin without an authenticator
// sets one up here (QR code + first code); an admin with one enters the current code. Only then do the portals load.
// The server and the database check the same thing again (requirePlatformAdmin, is_platform_admin_mfa).
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "../../../lib/supabase";
import { P } from "./theme";
import { AuthFrame, authButton } from "./ui";

export type MfaStage = "set_up" | "enter_code" | "done";

/** Where this signed-in session stands with two-factor sign-in. */
export async function mfaStage(): Promise<MfaStage> {
  const { data: f } = await supabase.auth.mfa.listFactors();
  if (!(f?.totp ?? []).some((x) => x.status === "verified")) return "set_up";
  const { data: a } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return a?.currentLevel === "aal2" ? "done" : "enter_code";
}

const codeInput = (code: string, setCode: (v: string) => void, label: string) => (
  <input aria-label={label} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoFocus autoComplete="one-time-code"
    style={{ width: "100%", fontSize: "24px", letterSpacing: "8px", textAlign: "center", fontFamily: "'IBM Plex Mono', ui-monospace, monospace", padding: "12px 10px", border: `1px solid ${P.borderSec}`, borderRadius: "12px", boxSizing: "border-box", background: "rgba(255,255,255,.9)", color: P.text }} />
);
const primaryBtn = authButton;
const linkBtn = { background: "none", border: "none", color: P.primary, fontSize: "14px", fontWeight: 600, cursor: "pointer", marginTop: "2px", fontFamily: "inherit" };

function Frame({ brand, title, children }: { brand: ReactNode; title: string; children: ReactNode }) {
  return (
    <AuthFrame width={440}>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        <div style={{ textAlign: "center", marginBottom: "6px" }}>{brand}</div>
        <div style={{ fontSize: "19px", fontWeight: 700, color: P.text, display: "flex", alignItems: "center", gap: "8px", letterSpacing: "-0.02em" }}><i className="ti ti-shield-lock" style={{ color: P.brand, fontSize: "22px" }} />{title}</div>
        {children}
      </div>
    </AuthFrame>
  );
}

export function MfaScreen({ brand, stage, onDone, onSignOut }: { brand: ReactNode; stage: Exclude<MfaStage, "done">; onDone: () => void; onSignOut: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [enrol, setEnrol] = useState<{ id: string; qr: string; secret: string } | null>(null);

  useEffect(() => {
    if (stage !== "set_up") return;
    (async () => {
      // A half-finished set-up from before is cleared first.
      const { data: f } = await supabase.auth.mfa.listFactors();
      for (const x of f?.all ?? []) if (x.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: x.id });
      const { data, error: e } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Admin authenticator ${new Date().toISOString().slice(0, 10)}` });
      if (e || !data) setError(e?.message ?? "Two-factor set-up could not start. Sign out and try again.");
      else setEnrol({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })();
  }, [stage]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      let factorId = enrol?.id;
      if (stage === "enter_code") {
        const { data: f, error: lErr } = await supabase.auth.mfa.listFactors();
        if (lErr) throw lErr;
        factorId = f.totp.find((x) => x.status === "verified")?.id;
      }
      if (!factorId) throw new Error("No authenticator found for this account.");
      const { error: vErr } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
      if (vErr) throw new Error("That code is not correct or has expired. Check the time on your phone and try again.");
      onDone();
    } catch (err) { setError((err as Error).message); setCode(""); }
    setBusy(false);
  }

  const ready = code.length === 6 && !busy && (stage === "enter_code" || !!enrol);
  return (
    <Frame brand={brand} title={stage === "set_up" ? "Set up two-factor sign-in" : "Two-factor sign-in"}>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {stage === "set_up" ? (
          <>
            <div style={{ fontSize: "14px", color: P.textSec, lineHeight: 1.5 }}>The Admin Portal can see and change every client&apos;s data, so it needs a second step at sign-in. Use an authenticator app (Microsoft Authenticator, Google Authenticator, 1Password…).</div>
            {enrol ? (
              <div style={{ display: "flex", gap: "12px", alignItems: "flex-start" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={enrol.qr} alt="QR code for your authenticator app" width={140} height={140} style={{ background: "#fff", border: `1px solid ${P.border}`, borderRadius: "12px", flexShrink: 0 }} />
                <div style={{ fontSize: "13px", color: P.textSec, lineHeight: 1.5 }}>
                  1. Scan the code with the app, or enter this key:<br />
                  <code data-testid="mfa-secret" style={{ fontSize: "13px", wordBreak: "break-all" }}>{enrol.secret}</code><br />
                  2. Type the 6-digit code it shows.
                </div>
              </div>
            ) : !error && <div role="status" style={{ fontSize: "14px", color: P.textTert }}>Preparing…</div>}
          </>
        ) : (
          <div style={{ fontSize: "14px", color: P.textSec }}>Enter the 6-digit code from your authenticator app.</div>
        )}
        {codeInput(code, setCode, "Authenticator code")}
        {error && <div role="alert" style={{ fontSize: "14px", color: P.danger, background: P.dangerLight, borderRadius: "12px", padding: "6px 10px" }}>{error}</div>}
        <button type="submit" disabled={!ready} style={primaryBtn(ready)}>{busy ? "Checking…" : stage === "set_up" ? "Turn on and continue" : "Verify"}</button>
        <button type="button" onClick={onSignOut} style={linkBtn}>Sign out</button>
        {stage === "enter_code" && <div style={{ fontSize: "12px", color: P.textMuted, textAlign: "center" }}>Lost your phone? The authenticator can be removed in Supabase → Authentication → Users, then set up again here.</div>}
      </form>
    </Frame>
  );
}
