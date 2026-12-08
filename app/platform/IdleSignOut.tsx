"use client";
// Idle sign-out (Part 24, PLT-06). When the organisation sets a timeout, a minute before it the user is warned
// and can stay signed in; otherwise they are signed out. Activity in any open TMF360 tab counts (shared through
// localStorage), so working in one tab does not sign out another.
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../../lib/api/client";

const KEY = "tmf_last_activity";
const C = { text: "#111827", textSec: "#374151", border: "#E5EDF6", bgCard: "#FFFFFF", orange: "#F97316" };

function now() { return Date.now(); }
function lastActivity(): number {
  try { return Number(localStorage.getItem(KEY)) || now(); } catch { return now(); }
}
function touch() {
  try { localStorage.setItem(KEY, String(now())); } catch { /* storage unavailable: this tab's timer only */ }
}

// fallbackMinutes (Part 37a): used when the user has no organisation settings to read — a Sign360 signer outside
// any organisation still gets signed out when idle.
export default function IdleSignOut({ onSignOut, fallbackMinutes = null }: { onSignOut: (minutes: number) => void; fallbackMinutes?: number | null }) {
  const [minutes, setMinutes] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const local = useRef(now());
  const signOut = useRef(onSignOut);
  useEffect(() => { signOut.current = onSignOut; }, [onSignOut]);

  useEffect(() => {
    apiFetch<{ idle_timeout_minutes: number | null }>("/security-settings").then((r) => setMinutes(r.idle_timeout_minutes)).catch(() => setMinutes(fallbackMinutes));
  }, [fallbackMinutes]);

  useEffect(() => {
    if (!minutes) return;
    touch();
    let last = 0;
    const onActivity = () => {
      const t = now();
      if (t - last < 5000) return;   // at most every 5 seconds
      last = t; local.current = t; touch();
    };
    const events = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "wheel"] as const;
    for (const e of events) window.addEventListener(e, onActivity, { passive: true });
    const timer = setInterval(() => {
      const idleMs = now() - Math.max(lastActivity(), local.current);
      const leftMs = minutes * 60000 - idleMs;
      if (leftMs <= 0) { clearInterval(timer); signOut.current(minutes); return; }
      setSecondsLeft(leftMs <= 60000 ? Math.ceil(leftMs / 1000) : null);
    }, 1000);
    return () => { clearInterval(timer); for (const e of events) window.removeEventListener(e, onActivity); };
  }, [minutes]);

  if (!minutes || secondsLeft === null) return null;
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}>
      <div role="alertdialog" aria-label="You are about to be signed out" style={{ background: C.bgCard, borderRadius: "14px", padding: "24px", width: "100%", maxWidth: "420px" }}>
        <div style={{ fontSize: "15px", fontWeight: 600, color: C.text, marginBottom: "8px" }}><i className="ti ti-clock-pause" /> Still there?</div>
        <div style={{ fontSize: "13px", color: C.textSec, marginBottom: "16px" }}>
          You&apos;ve been inactive for a while. For security you&apos;ll be signed out in <b>{secondsLeft} seconds</b>; anything not saved will be lost.
        </div>
        <button autoFocus onClick={() => { local.current = now(); touch(); setSecondsLeft(null); }}
          style={{ width: "100%", padding: "10px", background: C.orange, color: "#fff", border: "none", borderRadius: "8px", cursor: "pointer", fontSize: "13px", fontWeight: 600 }}>
          Stay signed in
        </button>
      </div>
    </div>
  );
}
