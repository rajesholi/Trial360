"use client";
// Standalone Sign360 (Part 37b): sign-in check, two-factor step, header, idle sign-out and the signing identity dialog
// around the Sign360 screens. Members of an organisation can send; people outside any organisation only sign.
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { apiFetch } from "../../lib/api/client";
import IdleSignOut from "../platform/IdleSignOut";
import SigningIdentityDialog from "../platform/SigningIdentityDialog";
import { MfaGate, needsSecondFactor } from "../platform/Mfa";
import SignHome, { C, btn } from "./SignViews";

type Me = { user_id: string; email: string; name: string; org_id: string | null; org_name: string | null; role: string | null; can_send: boolean; can_admin: boolean };

export default function Shell({ openId }: { openId: string | null }) {
  const [phase, setPhase] = useState<"loading" | "mfa" | "ready" | "error">("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        window.location.replace(`/sign360/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      if (await needsSecondFactor()) { if (!cancelled) setPhase("mfa"); return; }
      try {
        const m = await apiFetch<Me>("/sign360/me");
        if (!cancelled) { setMe(m); setPhase("ready"); }
      } catch (e) {
        if (!cancelled) { setError((e as Error).message); setPhase("error"); }
      }
    })();
    return () => { cancelled = true; };
  }, [tick]);

  async function signOut(reason?: string) {
    await supabase.auth.signOut();
    window.location.replace(`/sign360/login${reason ? `?reason=${encodeURIComponent(reason)}` : ""}`);
  }

  if (phase === "mfa") return <MfaGate onPass={() => { setPhase("loading"); setTick((n) => n + 1); }} onSignOut={() => void signOut()} />;
  return (
    <div style={{ minHeight: "100vh", background: C.bgSec, fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif", color: C.text }}>
      <header style={{ background: C.bg, borderBottom: `0.5px solid ${C.border}`, position: "sticky", top: 0, zIndex: 50 }}>
        <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "0 20px", height: "58px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
          <a href="/sign360" style={{ display: "flex", alignItems: "center", gap: "9px", textDecoration: "none", color: C.text }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/favicon.ico" alt="" width={24} height={24} />
            <span style={{ fontWeight: 700, fontSize: "17px" }}>Sign<span style={{ color: C.primary }}>360</span></span>
            <span style={{ fontSize: "11px", color: C.textTert }}>by Trial360 OS</span>
          </a>
          {me && (
            <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
              <div style={{ textAlign: "right", minWidth: 0 }}>
                <div style={{ fontSize: "12px", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{me.name}</div>
                <div style={{ fontSize: "11px", color: C.textTert, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{me.org_name ?? "Invited signer"}</div>
              </div>
              <button onClick={() => void signOut()} style={btn(C.bg, C.textSec, { border: `0.5px solid ${C.border}` })}>Sign out</button>
            </div>
          )}
        </div>
      </header>
      <main style={{ maxWidth: "1200px", margin: "0 auto", padding: "24px 20px 48px" }}>
        {phase === "loading" && <div style={{ fontSize: "12px", color: C.textTert }}>Loading…</div>}
        {phase === "error" && <div style={{ fontSize: "12px", color: C.danger }}>{error}</div>}
        {phase === "ready" && me && (
          <SignHome study={null} orgId={me.org_id} userId={me.user_id} canSend={me.can_send} canAdmin={me.can_admin} initialOpenId={openId}
            onLocation={(p) => window.history.replaceState(null, "", p)} />
        )}
      </main>
      <footer style={{ maxWidth: "1200px", margin: "0 auto", padding: "0 20px 32px", fontSize: "11px", color: C.textTert }}>
        Electronic signatures under 21 CFR Part 11 controls · <a href="/trust" style={{ color: C.textTert }}>Trust</a> · <a href="/sign360.html" style={{ color: C.textTert }}>About Sign360</a>
      </footer>
      {phase === "ready" && <SigningIdentityDialog />}
      {phase === "ready" && me && <IdleSignOut fallbackMinutes={me.org_id ? null : 30} onSignOut={(m) => void signOut(`Signed out after ${m} minutes without activity`)} />}
    </div>
  );
}
