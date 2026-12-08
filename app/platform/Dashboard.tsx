"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { supabase } from "../../lib/supabase";

// Study dashboard. Every figure comes from the same source as the page it opens: completeness and missing records from
// TMF Health (PLC-06), "Recent activity" from the study's audit trail (read as the user, like the Audit trail panel),
// the auditor score from the latest completed readiness check. Read only.
type Figures = { completeness: number | null; total: number; final: number; missing: number };
export type DashboardCompleteness = Figures & { zones: Record<string, Figures> };
type AuditRow = { id: string; action: string; document_id: string | null; document_name: string | null; user_email: string | null; signature_reason: string | null; created_at: string };
type Chip = { field: "zone" | "artifact"; value: string; label: string };
type Gap = { a: string; an: string };

// Colours and type follow the public site design (trial360.html / landing.html): navy ink, the site orange, warm tints.
const C = {
  orange: "#C9470A", orangeDark: "#9A3412", orangeLight: "#FDF3EC", orangeBorder: "#F6D3BC", brand: "#F1590F", glow: "#FF9142",
  navy: "#1C2748", navyMid: "#22305A", navyLight: "#25335E", white: "#FFFFFF",
  bg: "#F7F7FA", bgCard: "#FFFFFF", track: "#ECEEF4",
  border: "#E3E6EE", borderHover: "#CBD0DB",
  text: "#1F2B4D", textSec: "#4A5370", textMuted: "#5F6784", textFaint: "#8A91A8",
  green: "#22A562", greenLight: "#E3F4EA",
  red: "#D6323B", redLight: "#FDECEC",
  blue: "#2F5BD3", blueLight: "#EAF0FD",
  amber: "#E0920F", amberLight: "#FFF4E0",
};
// Self-hosted (public/fonts), so no visitor data goes to Google.
const SANS = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const DISPLAY = SANS;
const SHADOW = "0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)";
const BTN = "linear-gradient(180deg,#E2652B 0%,#C9480F 100%)";
const MONO = "'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,monospace";
const EASE = "cubic-bezier(.2,.7,.2,1)";

// How each document event in the audit trail is shown; first match wins. Unmatched events show their own wording.
const KINDS: { test: RegExp; label: string; icon: string; color: string }[] = [
  { test: /integrity check failed/i, label: "Integrity check failed", icon: "ti-shield-x", color: C.red },
  { test: /reject/i, label: "Rejected", icon: "ti-circle-x", color: C.red },
  { test: /approved/i, label: "Approved", icon: "ti-circle-check", color: C.green },
  { test: /certif/i, label: "Certified", icon: "ti-rosette-discount-check", color: C.green },
  { test: /submitted/i, label: "Sent for review", icon: "ti-send", color: C.blue },
  { test: /appeal/i, label: "Appealed", icon: "ti-message-report", color: C.amber },
  { test: /query/i, label: "Query", icon: "ti-message-question", color: C.amber },
  { test: /restored/i, label: "Restored", icon: "ti-restore", color: C.blue },
  { test: /deleted/i, label: "Deleted", icon: "ti-trash", color: C.textMuted },
  { test: /archived/i, label: "Archived", icon: "ti-archive", color: C.textMuted },
  { test: /uploaded|filed|intake|classified/i, label: "Uploaded", icon: "ti-upload", color: C.navyLight },
  { test: /printed|downloaded/i, label: "Printed", icon: "ti-printer", color: C.textMuted },
];

const ZONE_ICONS: Record<string, string> = {
  "1": "ti-clipboard-list", "2": "ti-users", "3": "ti-building-bank", "4": "ti-certificate", "5": "ti-building-hospital",
  "6": "ti-package", "7": "ti-heartbeat", "8": "ti-microscope", "9": "ti-briefcase", "10": "ti-database", "11": "ti-chart-dots",
};

// Keyframes and :hover can't be inline styles; selectors use data attributes, not classes.
const CSS = `
@keyframes t360rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes t360pulse{0%{box-shadow:0 0 0 0 rgba(239,68,68,.5)}70%{box-shadow:0 0 0 7px rgba(239,68,68,0)}100%{box-shadow:0 0 0 0 rgba(239,68,68,0)}}
@keyframes t360drift{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(-40px,24px) scale(1.08)}}
@keyframes t360live{0%,100%{opacity:1}50%{opacity:.3}}
@keyframes t360shimmer{from{background-position:-200px 0}to{background-position:200px 0}}
[data-t360-lift]{transition:transform .28s ${EASE},box-shadow .28s ${EASE},border-color .28s}
[data-t360-lift]:hover{transform:translateY(-3px);box-shadow:0 26px 44px -24px rgba(31,43,77,.5),0 8px 18px -10px rgba(201,71,10,.18);border-color:${C.borderHover}}
[data-t360-lift]:hover [data-t360-go]{transform:translateX(3px)}
[data-t360-go]{transition:transform .2s ${EASE}}
[data-t360-row]{transition:background .15s}
[data-t360-row]:hover{background:${C.bg}}
[data-t360-row] [data-t360-reveal]{opacity:0;transform:translateX(-4px);transition:opacity .2s,transform .2s}
[data-t360-row]:hover [data-t360-reveal],[data-t360-row]:focus-visible [data-t360-reveal]{opacity:1;transform:none}
[data-t360-cta]{transition:background .2s,transform .2s ${EASE}}
[data-t360-cta]:hover{filter:brightness(.94);transform:translateY(-1px)}
[data-t360-ghost]{transition:background .2s,color .2s}
[data-t360-ghost]:hover{background:rgba(255,255,255,.14)}
[data-t360-dash] button:focus-visible{outline:2px solid ${C.navy};outline-offset:2px}
@media (prefers-reduced-motion:reduce){[data-t360-dash] *{animation:none!important;transition:none!important}}
`;

const REDUCED = "(prefers-reduced-motion: reduce)";
function useReducedMotion() {
  return useSyncExternalStore(
    (on) => { const m = window.matchMedia(REDUCED); m.addEventListener("change", on); return () => m.removeEventListener("change", on); },
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
}

// The self-hosted font faces, added once to the document head.
function useFonts() {
  useEffect(() => {
    if (document.querySelector("link[data-t360-fonts]")) return;
    const link = document.createElement("link");
    link.rel = "stylesheet"; link.href = "/fonts/fonts.css"; link.setAttribute("data-t360-fonts", "");
    document.head.appendChild(link);
  }, []);
}

// True one frame after mount, so bars and arcs transition from empty to their value.
function useEntered() {
  const [on, setOn] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(id); }, []);
  return on;
}

function Count({ value, reduced, ms = 1100 }: { value: number; reduced: boolean; ms?: number }) {
  const [shown, setShown] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    if (reduced) { current.current = value; return; }
    const from = current.current, start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / ms), eased = 1 - Math.pow(1 - k, 3);
      current.current = Math.round(from + (value - from) * eased);
      setShown(current.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduced, ms]);
  return <>{reduced ? value : shown}</>;
}

// 270° gauge. Nothing is drawn for a 0% or missing score, so an empty gauge never shows a coloured dot.
function Gauge({ pct, size, stroke, color, track, entered, children }: {
  pct: number | null; size: number; stroke: number; color: string; track: string; entered: boolean; children: React.ReactNode;
}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, arc = c * 0.75;
  const len = pct == null ? 0 : (arc * Math.min(100, Math.max(0, pct))) / 100;
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: "rotate(135deg)" }} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} strokeDasharray={`${arc} ${c}`} strokeLinecap="round" />
        {len > 0 && (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={`${entered ? len : 0} ${c}`}
            style={{ opacity: entered ? 1 : 0, transition: `stroke-dasharray 1.3s ${EASE}, opacity .2s`, filter: `drop-shadow(0 0 6px ${color}66)` }} />
        )}
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>{children}</div>
    </div>
  );
}

const rise = (i: number): React.CSSProperties => ({ animation: `t360rise .6s ${EASE} ${i * 70}ms backwards` });
const tone = (pct: number) => pct >= 80 ? C.green : pct >= 50 ? C.amber : C.red;
const zoneTone = (p: number, total: number) => total === 0 ? C.textFaint : p >= 75 ? C.green : p >= 50 ? C.blue : p >= 25 ? C.amber : p > 0 ? C.red : C.textFaint;
const pill = (text: string, color: string, onDark = false): React.ReactNode => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "11px", fontWeight: 600, color, background: onDark ? `${color}24` : `${color}14`,
    border: `1px solid ${color}${onDark ? "55" : "33"}`, borderRadius: "999px", padding: "3px 10px", whiteSpace: "nowrap" }}>
    <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: color }} />{text}
  </span>
);

export default function Dashboard({ study, completeness, zones, docs, readiness, auditorScore, lastAudit, fallbackGaps, setPanel, openDocuments, openNavigator, openDocument }: {
  study: { id?: string; study_id: string; phase: string; status: string; protocol: string };
  completeness: DashboardCompleteness | null;
  zones: { z: string; zn: string }[];
  docs: { status: string; expiry_date: string }[];
  readiness: number;
  auditorScore: number | null;
  lastAudit: { title: string; completed_at: string | null } | null;
  fallbackGaps: Gap[];
  setPanel: (p: string) => void;
  openDocuments: (status: string) => void;
  openNavigator: (chip: Chip) => void;
  openDocument: (id: string) => void;
}) {
  useFonts();
  const reduced = useReducedMotion();
  const entered = useEntered();
  // A clock for relative times, and a tick that re-reads the activity every minute.
  const [now, setNow] = useState<Date | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const first = setTimeout(() => setNow(new Date()), 0);
    const id = setInterval(() => { setNow(new Date()); setTick((t) => t + 1); }, 60000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, []);

  // The study's latest audit entries, kept with the study they belong to, so switching studies shows loading rather
  // than the last study's events.
  const [loaded, setLoaded] = useState<{ studyId: string; rows: AuditRow[]; failed: boolean } | null>(null);
  useEffect(() => {
    const studyId = study.study_id;
    let live = true;
    supabase.from("audit_trail").select("id, action, document_id, document_name, user_email, signature_reason, created_at")
      .eq("study_id", studyId).not("document_id", "is", null).order("created_at", { ascending: false }).limit(80)
      .then(({ data, error }) => { if (live) setLoaded({ studyId, rows: (data ?? []) as AuditRow[], failed: !!error }); });
    return () => { live = false; };
  }, [study.study_id, tick]);
  const audit = loaded && loaded.studyId === study.study_id ? loaded : null;

  const pct = completeness ? Math.round(completeness.completeness ?? 0) : 0;
  const nowMs = now?.getTime() ?? 0;
  const expiry = (d: { expiry_date: string }) => (d.expiry_date ? new Date(d.expiry_date).getTime() : NaN);
  const expired = now ? docs.filter((d) => expiry(d) < nowMs).length : 0;
  const expiringSoon = now ? docs.filter((d) => expiry(d) >= nowMs && expiry(d) < nowMs + 90 * 86400000).length : 0;
  const drafts = docs.filter((d) => d.status === "Draft").length;
  const underReview = docs.filter((d) => d.status === "Under Review").length;
  const readinessLabel = readiness >= 80 ? "Inspection ready" : readiness >= 50 ? "Needs attention" : "At risk";

  const tiles = [
    { value: completeness?.missing ?? fallbackGaps.length, label: "Missing records", sub: "Expected, nothing filed yet", icon: "ti-file-off", color: C.red, link: "View gaps", go: () => setPanel("missing-detail") },
    { value: drafts, label: "Drafts in progress", sub: "Not yet submitted for QC", icon: "ti-pencil", color: C.amber, link: "Open drafts", go: () => openDocuments("Draft") },
    { value: underReview, label: "Awaiting QC", sub: "Submitted, under review", icon: "ti-clipboard-check", color: C.blue, link: "Review queue", go: () => setPanel("pending-detail") },
    { value: expiringSoon, label: "Expiring in 90 days", sub: expired ? `${expired} already expired` : "None expired", subColor: expired ? C.red : undefined, icon: "ti-calendar-time", color: C.orange, link: "View expiring", go: () => setPanel("expiring-detail") },
  ];

  // Document events only (system table events like "placeholders.update" are left to the Audit trail). The same event
  // repeated on the same day (e.g. the nightly integrity check) is shown once with a count.
  type Item = { key: string; row: AuditRow; kind: { label: string; icon: string; color: string }; count: number };
  const activity: Item[] = [];
  for (const row of audit?.rows ?? []) {
    if (row.action.includes(".")) continue;
    const kind = KINDS.find((k) => k.test.test(row.action)) ?? { label: row.action, icon: "ti-file", color: C.textMuted };
    const prev = activity[activity.length - 1];
    if (prev && prev.row.action === row.action && prev.row.created_at.slice(0, 10) === row.created_at.slice(0, 10) && prev.row.document_id !== row.document_id) { prev.count++; continue; }
    activity.push({ key: row.id, row, kind, count: 1 });
  }
  const shown = activity.slice(0, 6);
  const who = (email: string | null) => (email ? email.split("@")[0] : "System");
  const ago = (iso: string) => {
    const m = Math.round((nowMs - Date.parse(iso)) / 60000);
    if (m < 1) return "just now"; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24); return d < 30 ? `${d} d ago` : new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  };

  const card: React.CSSProperties = { background: "linear-gradient(150deg, rgba(255,255,255,.96) 0%, rgba(255,255,255,.86) 55%, rgba(255,255,255,.94) 100%)", border: `1px solid ${C.border}`, borderRadius: "20px", boxShadow: SHADOW };
  const h2: React.CSSProperties = { fontFamily: DISPLAY, fontSize: "18px", fontWeight: 700, color: C.text, letterSpacing: "-0.02em", margin: 0 };
  const eyebrow: React.CSSProperties = { fontFamily: MONO, fontSize: "10.5px", letterSpacing: "0.12em", textTransform: "uppercase" };

  return (
    <div data-t360-dash="" style={{ display: "flex", flexDirection: "column", gap: "18px", fontFamily: SANS, color: C.text }}>
      <style>{CSS}</style>

      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "16px", flexWrap: "wrap", ...rise(0) }}>
        <div>
          <div style={{ ...eyebrow, color: C.textMuted, display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ color: C.orange, fontWeight: 600 }}>{study.study_id}</span><span>·</span><span>{study.phase}</span><span>·</span><span>{study.status}</span>
          </div>
          <h1 style={{ fontFamily: DISPLAY, fontSize: "32px", fontWeight: 760, letterSpacing: "-0.035em", margin: "8px 0 0", lineHeight: 1.08, color: C.text }}>Study dashboard</h1>
          {study.protocol && <div style={{ fontSize: "15px", color: C.textMuted, marginTop: "6px" }}>{study.protocol}</div>}
        </div>
        {now && (
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: C.textMuted }}>
            <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: C.green, animation: "t360live 2.4s ease-in-out infinite" }} />
            Live · {now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}, {now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
          </div>
        )}
      </div>

      {/* Score band */}
      <section aria-label="Study scores" style={{ position: "relative", overflow: "hidden", borderRadius: "22px", background: `radial-gradient(60% 140% at 100% 100%, rgba(241,89,15,.30), transparent 60%), linear-gradient(120deg, ${C.navy} 0%, ${C.navyLight} 100%)`, color: C.white, padding: "28px 30px", boxShadow: "0 26px 54px -26px rgba(24,35,63,.6), 0 8px 18px -10px rgba(24,35,63,.3), inset 0 1px 1px rgba(255,255,255,.35)", ...rise(1) }}>
        <div aria-hidden="true" style={{ position: "absolute", width: "420px", height: "420px", right: "-120px", top: "-180px", borderRadius: "50%", background: "radial-gradient(circle, rgba(241,89,15,.26), transparent 65%)", animation: "t360drift 14s ease-in-out infinite" }} />
        <div style={{ position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "28px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "22px", flex: "1 1 340px", minWidth: 0 }}>
            <Gauge pct={pct} size={150} stroke={13} color={C.brand} track="rgba(255,255,255,.1)" entered={entered}>
              <div style={{ fontFamily: DISPLAY, fontSize: "38px", fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
                <Count value={pct} reduced={reduced} /><span style={{ fontSize: "18px", color: "rgba(255,255,255,.6)" }}>%</span>
              </div>
            </Gauge>
            <div style={{ minWidth: 0 }}>
              <div style={{ ...eyebrow, color: "rgba(255,255,255,.55)" }}>TMF completeness</div>
              <div style={{ fontFamily: DISPLAY, fontSize: "21px", fontWeight: 600, lineHeight: 1.3, marginTop: "8px", letterSpacing: "-0.015em" }}>
                {completeness
                  ? <><span style={{ color: C.glow }}><Count value={completeness.final} reduced={reduced} /></span> of {completeness.total} expected records are final</>
                  : "Loading completeness…"}
              </div>
              <button data-t360-ghost="" onClick={() => setPanel("completeness-detail")} style={{ marginTop: "14px", display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13.5px", fontWeight: 600, color: C.white, background: "rgba(255,255,255,.10)", border: "1px solid rgba(255,255,255,.5)", borderRadius: "999px", padding: "8px 16px", cursor: "pointer", fontFamily: SANS, boxShadow: "inset 0 1px 0 rgba(255,255,255,.3)" }}>
                View progress <i className="ti ti-arrow-right" style={{ fontSize: "13px" }} />
              </button>
            </div>
          </div>

          <div aria-hidden="true" style={{ width: "1px", alignSelf: "stretch", background: "rgba(255,255,255,.12)" }} />

          <div style={{ display: "flex", gap: "26px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px", width: "150px" }}>
              <Gauge pct={readiness} size={112} stroke={10} color={tone(readiness)} track="rgba(255,255,255,.1)" entered={entered}>
                <div style={{ fontFamily: DISPLAY, fontSize: "26px", fontWeight: 600, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}><Count value={readiness} reduced={reduced} />%</div>
              </Gauge>
              <div title="Zone completeness weighted by inspection risk: zones 3–5 count ×3, zones 1, 2 and 7 count ×2, the rest ×1. Zones with nothing expected don't count."
                style={{ ...eyebrow, color: "rgba(255,255,255,.6)", display: "flex", alignItems: "center", gap: "5px", cursor: "help" }}>Readiness <i className="ti ti-info-circle" style={{ fontSize: "12px" }} /></div>
              {pill(readinessLabel, tone(readiness), true)}
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px", width: "150px" }}>
              <Gauge pct={auditorScore} size={112} stroke={10} color={auditorScore == null ? C.white : tone(auditorScore)} track="rgba(255,255,255,.1)" entered={entered}>
                <div style={{ fontFamily: DISPLAY, fontSize: "26px", fontWeight: 600, letterSpacing: "-0.02em", color: auditorScore == null ? "rgba(255,255,255,.35)" : C.white, fontVariantNumeric: "tabular-nums" }}>
                  {auditorScore == null ? "-" : <><Count value={auditorScore} reduced={reduced} />%</>}
                </div>
              </Gauge>
              <div title="The latest completed audit or inspection check: Yes answers ÷ (Yes + No). N/A answers don't count."
                style={{ ...eyebrow, color: "rgba(255,255,255,.6)", display: "flex", alignItems: "center", gap: "5px", cursor: "help" }}>Auditor <i className="ti ti-info-circle" style={{ fontSize: "12px" }} /></div>
              {auditorScore == null
                ? <button data-t360-ghost="" onClick={() => setPanel("checklists")} style={{ fontSize: "11px", fontWeight: 600, color: "rgba(255,255,255,.8)", background: "rgba(255,255,255,.06)", border: "1px dashed rgba(255,255,255,.3)", borderRadius: "999px", padding: "3px 10px", cursor: "pointer", fontFamily: SANS }}>No audit yet · Start one</button>
                : <>
                    {pill(auditorScore >= 80 ? "Passed" : auditorScore >= 50 ? "Findings to close" : "Failed", tone(auditorScore), true)}
                    {lastAudit?.completed_at && <div style={{ fontSize: "10.5px", color: "rgba(255,255,255,.5)", maxWidth: "150px", textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{lastAudit.title} · {new Date(lastAudit.completed_at).toLocaleDateString()}</div>}
                  </>}
            </div>
          </div>
        </div>
      </section>

      {/* Work tiles */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "14px" }}>
        {tiles.map((t, i) => (
          <button key={t.label} data-t360-lift="" onClick={t.go} aria-label={`${t.label}: ${t.value}. ${t.link}`}
            style={{ ...card, ...rise(2 + i), position: "relative", overflow: "hidden", textAlign: "left", padding: "18px 18px 16px", cursor: "pointer", fontFamily: SANS, display: "flex", flexDirection: "column", gap: "12px" }}>
            <span aria-hidden="true" style={{ position: "absolute", left: 0, top: "16px", bottom: "16px", width: "4px", borderRadius: "0 4px 4px 0", background: t.color }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
              <span style={{ fontSize: "14px", fontWeight: 600, color: C.textSec }}>{t.label}</span>
              <span style={{ width: "36px", height: "36px", borderRadius: "12px", background: `${t.color}14`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <i className={`ti ${t.icon}`} style={{ fontSize: "16px", color: t.color }} />
              </span>
            </div>
            <div style={{ fontFamily: DISPLAY, fontSize: "36px", fontWeight: 760, letterSpacing: "-0.035em", lineHeight: 1, color: t.value ? C.text : C.textFaint, fontVariantNumeric: "tabular-nums" }}>
              <Count value={t.value} reduced={reduced} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "8px" }}>
              <span style={{ fontSize: "13px", color: t.subColor ?? C.textMuted, fontWeight: t.subColor ? 600 : 400 }}>{t.sub}</span>
              <span style={{ fontSize: "13px", fontWeight: 700, color: t.color === C.amber ? "#93590A" : t.color, display: "inline-flex", alignItems: "center", gap: "3px", whiteSpace: "nowrap" }}>
                {t.link} <i data-t360-go="" className="ti ti-arrow-right" style={{ fontSize: "13px" }} />
              </span>
            </div>
          </button>
        ))}
      </div>

      {/* Zones + attention */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: "14px", alignItems: "stretch" }}>
        <section aria-label="Completeness by zone" style={{ ...card, padding: "20px 8px 14px", ...rise(6) }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 12px 10px" }}>
            <div>
              <h2 style={h2}>Completeness by zone</h2>
              <div style={{ fontSize: "13.5px", color: C.textMuted, marginTop: "4px" }}>Select a zone to open its records in the Navigator.</div>
            </div>
            <button onClick={() => setPanel("completeness-detail")} style={{ fontSize: "14px", fontWeight: 600, color: C.orange, background: "none", border: "none", cursor: "pointer", fontFamily: SANS, display: "inline-flex", alignItems: "center", gap: "4px" }}>
              All zones <i className="ti ti-arrow-right" style={{ fontSize: "13px" }} />
            </button>
          </div>
          {zones.map(({ z, zn }, i) => {
            const key = String(z).padStart(2, "0");
            const f = completeness?.zones[key];
            const p = Math.round(f?.completeness ?? 0), total = f?.total ?? 0;
            const color = zoneTone(p, total);
            return (
              <button key={z} data-t360-row="" onClick={() => openNavigator({ field: "zone", value: key, label: `Zone ${key} · ${zn}` })}
                aria-label={`Zone ${key} ${zn}: ${total ? `${p}%, ${f?.final ?? 0} of ${total} final` : "nothing expected"}. Open in the Navigator`}
                style={{ display: "grid", gridTemplateColumns: "26px 18px minmax(0,1fr) minmax(80px,140px) 52px 40px 14px", alignItems: "center", gap: "10px", width: "100%", padding: "8px 12px", border: "none", background: "transparent", borderRadius: "10px", cursor: "pointer", textAlign: "left", fontFamily: SANS }}>
                <span style={{ fontFamily: MONO, fontSize: "11px", color: C.textFaint }}>{key}</span>
                <i className={`ti ${ZONE_ICONS[String(Number(z))] ?? "ti-folder"}`} style={{ fontSize: "15px", color: C.textMuted }} />
                <span style={{ fontSize: "14px", fontWeight: 500, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{zn}</span>
                <span style={{ height: "6px", background: C.track, borderRadius: "6px", overflow: "hidden" }}>
                  <span style={{ display: "block", height: "100%", width: `${entered ? p : 0}%`, minWidth: entered && p > 0 ? "4px" : 0, background: color, borderRadius: "6px", transition: `width 1s ${EASE} ${200 + i * 50}ms` }} />
                </span>
                <span style={{ fontFamily: MONO, fontSize: "11px", color: C.textFaint, textAlign: "right" }}>{total ? `${f?.final ?? 0}/${total}` : "-"}</span>
                <span style={{ fontFamily: DISPLAY, fontSize: "14px", fontWeight: 700, textAlign: "right", color: total ? color : C.textFaint, fontVariantNumeric: "tabular-nums" }}>{total ? `${p}%` : "n/a"}</span>
                <i data-t360-reveal="" className="ti ti-chevron-right" style={{ fontSize: "14px", color: C.textMuted }} />
              </button>
            );
          })}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "14px", margin: "10px 12px 0", paddingTop: "12px", borderTop: `1px solid ${C.border}` }}>
            {[{ c: C.green, l: "≥ 75%" }, { c: C.blue, l: "50–74%" }, { c: C.amber, l: "25–49%" }, { c: C.red, l: "< 25%" }, { c: C.textFaint, l: "0% or nothing expected" }].map((leg) => (
              <span key={leg.l} style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "11px", color: C.textMuted }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "2px", background: leg.c }} />{leg.l}
              </span>
            ))}
          </div>
        </section>

        <section aria-label="Recent activity" style={{ ...card, padding: "20px", display: "flex", flexDirection: "column", gap: "14px", ...rise(7) }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
            <div>
              <h2 style={h2}>Recent activity</h2>
              <div style={{ fontSize: "13.5px", color: C.textMuted, marginTop: "4px" }}>
                {audit?.failed ? "The audit trail couldn't be read." : "Approvals, rejections, submissions and uploads, newest first."}
              </div>
            </div>
            <button onClick={() => setPanel("audit")} style={{ fontSize: "14px", fontWeight: 600, color: C.orange, background: "none", border: "none", cursor: "pointer", fontFamily: SANS, display: "inline-flex", alignItems: "center", gap: "4px", whiteSpace: "nowrap" }}>
              Audit trail <i className="ti ti-arrow-right" style={{ fontSize: "13px" }} />
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "2px", flex: 1 }}>
            {(!audit || !now) && [0, 1, 2, 3].map((i) => (
              <div key={i} style={{ height: "52px", borderRadius: "10px", background: `linear-gradient(90deg, ${C.bg} 0, ${C.track} 50%, ${C.bg} 100%)`, backgroundSize: "400px 100%", animation: "t360shimmer 1.3s linear infinite" }} />
            ))}
            {audit && now && shown.length === 0 && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", padding: "28px 0", color: C.textMuted, fontSize: "13px" }}>
                <span style={{ width: "40px", height: "40px", borderRadius: "50%", background: C.bg, display: "flex", alignItems: "center", justifyContent: "center" }}><i className="ti ti-history" style={{ fontSize: "20px", color: C.textFaint }} /></span>
                No document activity yet.
              </div>
            )}
            {audit && now && shown.map((a, i) => {
              const r = a.row;
              const title = a.count > 1 ? `${a.count} documents` : r.document_name || "Document";
              const detail = [a.count > 1 ? null : a.kind.label === r.action ? null : r.action, `by ${who(r.user_email)}`, r.signature_reason].filter(Boolean).join(" · ");
              return (
                <button key={a.key} data-t360-row="" onClick={() => a.count > 1 ? setPanel("audit") : r.document_id ? openDocument(r.document_id) : setPanel("audit")}
                  aria-label={`${a.kind.label}: ${title}, ${ago(r.created_at)}`}
                  style={{ display: "flex", alignItems: "center", gap: "12px", width: "100%", padding: "9px 10px", border: "none", background: "transparent", borderRadius: "10px", cursor: "pointer", textAlign: "left", fontFamily: SANS, ...rise(8 + i) }}>
                  <span style={{ width: "32px", height: "32px", borderRadius: "10px", background: `${a.kind.color}14`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <i className={`ti ${a.kind.icon}`} style={{ fontSize: "16px", color: a.kind.color }} />
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: "14px", fontWeight: 600, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</span>
                    <span style={{ display: "block", fontSize: "12.5px", color: C.textMuted, marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{detail}</span>
                  </span>
                  <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px", flexShrink: 0 }}>
                    <span style={{ fontSize: "11px", fontWeight: 600, color: a.kind.color, background: `${a.kind.color}14`, borderRadius: "999px", padding: "2px 10px", whiteSpace: "nowrap" }}>{a.kind.label}</span>
                    <span style={{ fontSize: "10.5px", color: C.textFaint, whiteSpace: "nowrap" }} title={new Date(r.created_at).toLocaleString()}>{ago(r.created_at)}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "14px", borderRadius: "16px", padding: "16px 18px", background: `linear-gradient(120deg, ${C.orangeLight}, ${C.white})`, border: `1px solid ${C.orangeBorder}` }}>
            <span style={{ width: "36px", height: "36px", borderRadius: "10px", background: C.white, border: `1px solid ${C.orangeBorder}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <i className="ti ti-route" style={{ fontSize: "18px", color: C.brand }} />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: "15px", fontWeight: 700, color: C.text }}>Close the gaps</div>
              <div style={{ fontSize: "13.5px", color: C.textMuted, marginTop: "2px" }}>See every missing record by zone and risk, with an upload for each.</div>
            </div>
            <button data-t360-cta="" onClick={() => setPanel("gap")} style={{ fontSize: "14px", fontWeight: 600, color: C.white, background: BTN, border: "none", borderRadius: "999px", padding: "10px 20px", cursor: "pointer", whiteSpace: "nowrap", fontFamily: SANS, boxShadow: "0 10px 22px -12px rgba(201,71,10,.8)" }}>
              Action plan
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
