"use client";
// Part 31 — Study Story (docs/part31-plan.md, D122–D129): Study → Country → Site → Event → Supporting documents as a
// mind map, with a side panel to link the document that completes an event. All reads and writes go through /api/v1.
import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../../lib/api/client";
import type { Story, StoryDoc, StoryEvent, StoryRequirement, StorySite } from "../../lib/api/story";
import type { StoryHistoryEntry } from "../../lib/api/storyActions";

export type StoryUploadPreset = { artifact_num: string; artifact_label: string; study_country_id: string; study_site_id: string | null; scope_label: string; event_label: string };

const C = {
  orange: "#F97316", orangeDark: "#EA580C", orangeLight: "#FFF7ED", navy: "#0F1E3D",
  bg: "#F8FAFC", card: "#FFFFFF", border: "#E5EDF6", line: "#CBD5E1",
  text: "#111827", textSec: "#374151", textMuted: "#6B7280",
  green: "#10B981", greenLight: "#ECFDF5", greenDark: "#047857", greenLine: "#A7F3D0",
  blue: "#3B82F6", blueLight: "#EFF6FF", blueDark: "#1D4ED8", blueLine: "#BFDBFE",
  amber: "#F59E0B", amberLight: "#FFFBEB", amberDark: "#B45309", amberLine: "#FCD34D",
  slate: "#94A3B8", slateLight: "#F1F5F9", slateDark: "#475569",
  red: "#DC2626", redLight: "#FEF2F2", redLine: "#FECACA",
  // Accents for borders and text on tinted panels, and for text on the navy study node.
  redEdge: "#F87171", redText: "#7F1D1D", redDark: "#991B1B", amberDash: "#F5B971", amberWash: "#FFFCF5", amberText: "#78350F",
  control: "#D5DEEA", orangeOnNavy: "#FDBA74", redOnNavy: "#FCA5A5",
};
const STATUS: Record<StoryEvent["status"], { bg: string; line: string; dot: string; text: string; icon: string }> = {
  Completed: { bg: C.greenLight, line: C.greenLine, dot: C.green, text: C.greenDark, icon: "ti-check" },
  "In Progress": { bg: C.blueLight, line: C.blueLine, dot: C.blue, text: C.blueDark, icon: "ti-clock" },
  Delayed: { bg: C.amberLight, line: C.amberLine, dot: C.amber, text: C.amberDark, icon: "ti-alert-circle" },
  Expected: { bg: C.card, line: C.line, dot: C.slate, text: C.slateDark, icon: "ti-point" },
  "Not used": { bg: C.slateLight, line: C.border, dot: C.line, text: C.textMuted, icon: "ti-minus" },
};
const DOC: Record<StoryDoc["label"], { bg: string; text: string }> = {
  Final: { bg: C.greenLight, text: C.greenDark }, "In QC": { bg: C.blueLight, text: C.blueDark },
  Draft: { bg: C.slateLight, text: C.slateDark }, "No file": { bg: C.amberLight, text: C.amberDark }, Restricted: { bg: C.slateLight, text: C.textMuted },
};
const fmt = (d: string | null) => d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "-";
const pill = (text: string, bg: string, color: string) => (
  <span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", background: bg, color, whiteSpace: "nowrap" }}>{text}</span>
);
const btn = (primary: boolean): React.CSSProperties => ({
  fontSize: "12px", fontWeight: 600, padding: "7px 12px", borderRadius: "8px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px",
  border: primary ? "none" : `0.5px solid ${C.control}`, background: primary ? C.orange : C.card, color: primary ? "#fff" : C.textSec,
});
const input: React.CSSProperties = { width: "100%", fontSize: "13px", padding: "8px 10px", border: `0.5px solid ${C.control}`, borderRadius: "8px", fontFamily: "inherit", boxSizing: "border-box" };
const needsAttention = (e: StoryEvent) => e.issues.length > 0 || e.sequence.length > 0;
const selKey = (siteId: string, step: string) => `${siteId}|${step}`;

// ---------- layout ----------
const X = { study: 20, country: 240, site: 460, event: 710, doc: 970 };
const W = { study: 190, country: 190, site: 220, event: 230, doc: 260 };
type Node =
  | { kind: "study"; x: number; y: number; w: number; h: number }
  | { kind: "country"; id: string; x: number; y: number; w: number; h: number }
  | { kind: "site"; site: StorySite; countryId: string; open: boolean; x: number; y: number; w: number; h: number }
  | { kind: "event"; e: StoryEvent; siteId: string; x: number; y: number; w: number; h: number }
  | { kind: "doc"; e: StoryEvent; r: StoryRequirement; siteId: string; x: number; y: number; w: number; h: number };
type Edge = { a: Node; b: Node; tone: "n" | "g" | "a" | "r" };

function layout(story: Story, opts: { country: string; status: string; expanded: Set<string> }) {
  const nodes: Node[] = [], edges: Edge[] = [];
  const match = (e: StoryEvent) => opts.status === "all" || (opts.status === "attention" ? needsAttention(e) : e.status === opts.status);
  const filtering = opts.status !== "all";
  let y = 20;
  const countryNodes: Node[] = [];
  for (const c of story.countries.filter((x) => opts.country === "all" || x.id === opts.country)) {
    const start = y; const siteNodes: Node[] = [];
    for (const s of c.sites) {
      const shown = s.events.filter(match);
      if (filtering && !shown.length) continue;
      const open = filtering || opts.expanded.has(s.id);
      const sStart = y; const evNodes: Node[] = [];
      if (open) {
        for (const e of shown) {
          const rows = Math.max(1, e.requirements.length);
          const h = Math.max(52, rows * 32 - 6);
          const top = y;
          const docs = e.requirements.map((r, i): Node => ({ kind: "doc", e, r, siteId: s.id, x: X.doc, w: W.doc, h: 26, y: top + i * 32 + (h - (rows * 32 - 6)) / 2 }));
          const en: Node = { kind: "event", e, siteId: s.id, x: X.event, w: W.event, h: 52, y: top + (h - 52) / 2 };
          nodes.push(...docs, en); evNodes.push(en);
          docs.forEach((dn) => { if (dn.kind === "doc") edges.push({ a: en, b: dn, tone: dn.r.document ? "g" : dn.r.enabled && dn.r.required ? "a" : "n" }); });
          y += h + 12;
        }
        y -= 12;
      } else y += 64;
      const end = Math.max(y, sStart + 64);
      const sn: Node = { kind: "site", site: s, countryId: c.id, open, x: X.site, w: W.site, h: 64, y: (sStart + end) / 2 - 32 };
      nodes.push(sn); siteNodes.push(sn);
      evNodes.forEach((en) => edges.push({ a: sn, b: en, tone: en.kind === "event" && en.e.sequence.length ? "r" : en.kind === "event" && en.e.status === "Delayed" ? "a" : "n" }));
      y = end + 14;
    }
    if (!siteNodes.length) { y = start; continue; }
    const cn: Node = { kind: "country", id: c.id, x: X.country, w: W.country, h: 78, y: (start + y - 14) / 2 - 39 };
    nodes.push(cn); countryNodes.push(cn);
    siteNodes.forEach((sn) => edges.push({ a: cn, b: sn, tone: "n" }));
    y += 12;
  }
  const top = countryNodes.length ? countryNodes[0].y : 20;
  const bottom = countryNodes.length ? countryNodes[countryNodes.length - 1].y + 78 : 120;
  const st: Node = { kind: "study", x: X.study, w: W.study, h: 84, y: (top + bottom) / 2 - 42 };
  nodes.push(st);
  countryNodes.forEach((cn) => edges.push({ a: st, b: cn, tone: "n" }));
  return { nodes, edges, width: MAP_WIDTH, height: Math.max(y + 40, st.y + 130) };
}
const MAP_WIDTH = X.doc + W.doc + 30;
const fitScale = (viewWidth: number) => Math.max(0.5, Math.min(1, Math.round(((viewWidth - 10) / MAP_WIDTH) * 20) / 20));

function rollup(events: StoryEvent[]) {
  const counted = events.filter((e) => e.status !== "Not used");
  return {
    done: counted.filter((e) => e.status === "Completed").length, total: counted.length,
    delayed: counted.filter((e) => e.status === "Delayed").length,
    notLinked: counted.reduce((n, e) => n + e.requirements.filter((r) => r.required && r.enabled && !r.document).length, 0),
    order: counted.reduce((n, e) => n + e.sequence.length, 0),
  };
}
function FlagLine({ r }: { r: ReturnType<typeof rollup> }) {
  const parts = [r.delayed && `${r.delayed} delayed`, r.notLinked && `${r.notLinked} not linked`, r.order && `${r.order} out of order`].filter(Boolean);
  return parts.length
    ? <span style={{ fontSize: "11px", color: r.order ? C.red : C.amberDark, display: "flex", alignItems: "center", gap: "4px", whiteSpace: "nowrap" }}><i className="ti ti-flag-filled" style={{ fontSize: "11px" }} />{parts.join(" · ")}</span>
    : <span style={{ fontSize: "11px", color: C.greenDark }}>On track</span>;
}

// ---------- component ----------
export default function StudyStory({ study, canEdit, onOpenDocument, onUpload }: {
  study: { id: string; study_id: string }; canEdit: boolean;
  onOpenDocument: (id: string) => void; onUpload: (preset: StoryUploadPreset) => void;
}) {
  const [story, setStory] = useState<Story | null>(null);
  const [error, setError] = useState("");
  const [reloads, setReloads] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [fCountry, setFCountry] = useState("all");
  const [fStatus, setFStatus] = useState("all");
  const [scale, setScale] = useState(1);
  const [toast, setToast] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  useEffect(() => {
    let cancelled = false;
    apiFetch<Story>(`/studies/${study.id}/story`).then((s) => {
      if (cancelled) return;
      setStory(s); setError("");
      if (first.current) {
        first.current = false;
        const sites = s.countries.flatMap((c) => c.sites);
        const start = sites.find((x) => x.events.some(needsAttention)) ?? sites[0];
        if (start) setExpanded(new Set([start.id]));
      }
    }).catch((e) => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
  }, [study.id, reloads]);
  const reload = () => setReloads((n) => n + 1);
  const flash = (t: string) => { setToast(t); window.setTimeout(() => setToast(""), 3500); };

  const map = useMemo(() => story ? layout(story, { country: fCountry, status: fStatus, expanded }) : null, [story, fCountry, fStatus, expanded]);
  const fitted = useRef(false);
  const fit = () => { if (wrapRef.current) setScale(fitScale(wrapRef.current.clientWidth)); };
  // First fit happens when the canvas mounts; later ones on Fit and on window resize.
  const canvasRef = (el: HTMLDivElement | null) => {
    wrapRef.current = el;
    if (el && !fitted.current) { fitted.current = true; setScale(fitScale(el.clientWidth)); }
  };
  useEffect(() => {
    const onResize = () => { if (wrapRef.current) setScale(fitScale(wrapRef.current.clientWidth)); };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const selected = findSelected(story, sel);
  const select = (siteId: string, step: string) => { setSel(selKey(siteId, step)); setExpanded((x) => new Set(x).add(siteId)); };

  if (!story) return <div style={{ padding: "2rem", fontSize: "12px", color: error ? C.red : C.textMuted }}>{error || "Loading the study story…"}</div>;
  const sites = story.countries.flatMap((c) => c.sites);
  if (!sites.length) return (
    <div style={{ padding: "2rem", fontSize: "13px", color: C.textMuted, textAlign: "center" }}>
      <i className="ti ti-sitemap" style={{ fontSize: "28px", color: C.slate }} /><div style={{ marginTop: "8px", fontWeight: 600, color: C.text }}>No sites yet</div>
      The story starts when the study has countries and sites. Add them in Countries &amp; sites.
    </div>
  );

  const studyEvents = story.countries.flatMap((c) => [...c.regulatory, ...c.sites.flatMap((s) => s.events.filter((e) => e.level === "site"))]);
  const studyRoll = rollup(studyEvents);
  const ctl: React.CSSProperties = { fontSize: "12px", border: `0.5px solid ${C.control}`, borderRadius: "8px", padding: "6px 10px", background: C.card, color: C.text, cursor: "pointer" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "1rem 1.25rem", height: "calc(100vh - 120px)", minHeight: "560px", boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: "16px", flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: "18px", fontWeight: 700, color: C.text }}>Study Story</div>
          <div style={{ fontSize: "12px", color: C.textMuted, marginTop: "2px" }}>What happened at each site, in order, and the documents that prove it.</div>
        </div>
        <div style={{ display: "flex", gap: "8px", marginLeft: "auto", flexWrap: "wrap" }}>
          {[[`${story.countries.length} · ${sites.length}`, "countries · sites", C.text], [`${story.totals.completed} / ${story.totals.events}`, "events complete", C.text],
            [String(story.totals.attention), "need attention", C.amberDark], [String(story.totals.sequence), "out of order", story.totals.sequence ? C.red : C.text]].map(([v, l, col]) => (
            <div key={l} style={{ background: C.card, border: `0.5px solid ${C.border}`, borderRadius: "10px", padding: "6px 10px", fontSize: "11px", color: C.textMuted }}>
              <div style={{ fontSize: "15px", fontWeight: 700, color: col, fontVariantNumeric: "tabular-nums" }}>{v}</div>{l}
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
        <select aria-label="Country" value={fCountry} onChange={(e) => setFCountry(e.target.value)} style={ctl}>
          <option value="all">All countries</option>
          {story.countries.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Status" value={fStatus} onChange={(e) => setFStatus(e.target.value)} style={ctl}>
          <option value="all">All statuses</option><option value="attention">Needs attention</option>
          <option value="Completed">Completed</option><option value="In Progress">In progress</option><option value="Delayed">Delayed</option><option value="Expected">Expected</option>
        </select>
        <button onClick={() => setExpanded(new Set(sites.map((s) => s.id)))} style={ctl}>Expand all sites</button>
        <button onClick={() => setExpanded(new Set())} style={ctl}>Collapse sites</button>
        <button onClick={reload} style={ctl} title="Reload"><i className="ti ti-refresh" /></button>
        <div style={{ marginLeft: "auto", display: "flex", gap: "4px", alignItems: "center" }}>
          <button aria-label="Zoom out" onClick={() => setScale((s) => Math.max(0.4, +(s - 0.1).toFixed(2)))} style={ctl}>−</button>
          <span style={{ fontSize: "11px", color: C.textMuted, width: "42px", textAlign: "center", fontVariantNumeric: "tabular-nums" }}>{Math.round(scale * 100)}%</span>
          <button aria-label="Zoom in" onClick={() => setScale((s) => Math.min(1.5, +(s + 0.1).toFixed(2)))} style={ctl}>+</button>
          <button onClick={fit} style={ctl}>Fit</button>
        </div>
      </div>
      {error && <div role="alert" style={{ fontSize: "12px", color: C.red, background: C.redLight, borderRadius: "8px", padding: "8px 10px" }}>{error}</div>}

      <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr) 370px", gap: "12px" }}>
        <div style={{ position: "relative", background: C.card, border: `0.5px solid ${C.border}`, borderRadius: "12px", overflow: "hidden" }}>
          <div ref={canvasRef} style={{ position: "absolute", inset: 0, overflow: "auto" }}>
            {map && (
              <div style={{ position: "relative", width: map.width * scale, height: map.height * scale }}>
                <div style={{ position: "absolute", left: 0, top: 0, width: map.width, height: map.height, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
                  <svg width={map.width} height={map.height} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}>
                    {map.edges.map((e, i) => {
                      const x1 = e.a.x + e.a.w, y1 = e.a.y + e.a.h / 2, x2 = e.b.x, y2 = e.b.y + e.b.h / 2, mx = (x1 + x2) / 2;
                      const col = { n: C.line, g: C.greenLine, a: C.amberDash, r: C.redEdge }[e.tone];
                      return <path key={i} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke={col} strokeWidth={1.5} strokeDasharray={e.tone === "a" && e.b.kind === "doc" ? "4 3" : undefined} />;
                    })}
                  </svg>
                  {map.nodes.map((n) => <MapNode key={nodeKey(n)} n={n} story={story} studyRoll={studyRoll} sel={sel} canEdit={canEdit}
                    onSite={(id) => setExpanded((x) => { const y = new Set(x); if (y.has(id)) y.delete(id); else y.add(id); return y; })}
                    onEvent={select} />)}
                </div>
              </div>
            )}
          </div>
          <div style={{ position: "absolute", left: "12px", bottom: "10px", display: "flex", gap: "12px", flexWrap: "wrap", fontSize: "11px", color: C.textMuted, background: "rgba(255,255,255,0.92)", padding: "5px 10px", borderRadius: "8px", border: `0.5px solid ${C.border}` }}>
            {(["Completed", "In Progress", "Delayed", "Expected"] as const).map((s) => <span key={s}><span style={{ display: "inline-block", width: "8px", height: "8px", borderRadius: "50%", background: STATUS[s].dot, marginRight: "5px" }} />{s}</span>)}
            <span><span style={{ display: "inline-block", width: "14px", borderTop: `2px solid ${C.redEdge}`, marginRight: "5px", verticalAlign: "middle" }} />Out of order</span>
            <span>Click a site to open it · click an event for its documents</span>
          </div>
        </div>

        <div style={{ background: C.card, border: `0.5px solid ${C.border}`, borderRadius: "12px", overflow: "auto", padding: "16px 18px", minHeight: 0 }}>
          {selected
            ? <EventPanel key={sel!} studyId={study.id} e={selected.e} site={selected.site} country={selected.country} canEdit={canEdit}
                onBack={() => setSel(null)} onOpenDocument={onOpenDocument} onChanged={(msg) => { reload(); flash(msg); }} onUpload={onUpload} />
            : <Overview story={story} roll={studyRoll} country={fCountry} onPick={select} />}
        </div>
      </div>
      {toast && <div role="status" style={{ position: "fixed", left: "50%", bottom: "22px", transform: "translateX(-50%)", background: C.navy, color: "#fff", fontSize: "12px", padding: "9px 14px", borderRadius: "10px", zIndex: 1100 }}>{toast}</div>}
    </div>
  );
}

function findSelected(story: Story | null, sel: string | null) {
  if (!story || !sel) return null;
  const [siteId, step] = sel.split("|");
  const country = story.countries.find((c) => c.sites.some((s) => s.id === siteId));
  const site = country?.sites.find((s) => s.id === siteId);
  const e = site?.events.find((x) => x.step === step);
  return country && site && e ? { e, site, country } : null;
}

const nodeKey = (n: Node) => n.kind === "study" ? "study" : n.kind === "country" ? `c-${n.id}` : n.kind === "site" ? `s-${n.site.id}`
  : n.kind === "event" ? `e-${n.siteId}-${n.e.step}` : `d-${n.siteId}-${n.e.step}-${n.r.uid}`;

function MapNode({ n, story, studyRoll, sel, canEdit, onSite, onEvent }: {
  n: Node; story: Story; studyRoll: ReturnType<typeof rollup>; sel: string | null; canEdit: boolean;
  onSite: (id: string) => void; onEvent: (siteId: string, step: string) => void;
}) {
  const box: React.CSSProperties = { position: "absolute", left: n.x, top: n.y, width: n.w, height: n.h, boxSizing: "border-box", borderRadius: "10px", border: `1px solid ${C.border}`, background: C.card, padding: "6px 10px", display: "flex", gap: "8px", alignItems: "center" };
  const key = (fn: () => void) => ({ role: "button" as const, tabIndex: 0, onClick: fn, onKeyDown: (ev: React.KeyboardEvent) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); fn(); } } });
  if (n.kind === "study") return (
    <div style={{ ...box, background: C.navy, borderColor: C.navy, flexDirection: "column", alignItems: "flex-start", justifyContent: "center", gap: "3px" }}>
      <div style={{ fontSize: "14px", fontWeight: 700, color: "#fff", fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }}>{story.study.study_id}</div>
      <div style={{ fontSize: "11px", color: C.orangeOnNavy }}>{studyRoll.done} of {studyRoll.total} events complete</div>
      {studyRoll.order > 0 && <div style={{ fontSize: "11px", color: C.redOnNavy }}>{studyRoll.order} out of order</div>}
    </div>
  );
  if (n.kind === "country") {
    const c = story.countries.find((x) => x.id === n.id)!;
    const reg = c.regulatory[0];
    const events = c.sites.flatMap((s) => s.events.filter((e) => e.level === "site"));
    return (
      <div style={{ ...box, flexDirection: "column", alignItems: "stretch", justifyContent: "center", gap: "3px" }}>
        <div style={{ fontWeight: 700, fontSize: "12.5px", color: C.text }}>{c.name}</div>
        <div style={{ fontSize: "11px", color: C.textMuted }}>{c.sites.length} site{c.sites.length === 1 ? "" : "s"}</div>
        {reg && (reg.status === "Completed"
          ? <span style={{ fontSize: "11px", color: C.greenDark }}>Regulatory approval {fmt(reg.completed_on)}</span>
          : <span style={{ fontSize: "11px", color: STATUS[reg.status].text }}>Regulatory approval: {reg.status.toLowerCase()}</span>)}
        <FlagLine r={rollup(events)} />
      </div>
    );
  }
  if (n.kind === "site") {
    const r = rollup(n.site.events);
    return (
      <div {...key(() => onSite(n.site.id))} aria-expanded={n.open} style={{ ...box, cursor: "pointer", flexDirection: "column", alignItems: "stretch", justifyContent: "center", gap: "3px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 700, fontSize: "12.5px", color: C.text }}>
          Site {n.site.site_number}<span style={{ fontSize: "11px", fontWeight: 400, color: C.textMuted }}>{r.done} of {r.total}</span>
          <i className={`ti ti-chevron-${n.open ? "down" : "right"}`} style={{ marginLeft: "auto", color: C.textMuted }} />
        </div>
        <div style={{ fontSize: "11px", color: C.textMuted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{n.site.name}</div>
        <div style={{ height: "4px", borderRadius: "4px", background: C.slateLight, overflow: "hidden" }}><div style={{ width: `${r.total ? Math.round((r.done / r.total) * 100) : 0}%`, height: "100%", background: C.green }} /></div>
        <FlagLine r={r} />
      </div>
    );
  }
  if (n.kind === "event") {
    const e = n.e, s = STATUS[e.status];
    const picked = sel === selKey(n.siteId, e.step);
    const done = e.requirements.filter((r) => r.required && r.enabled && r.document?.final).length;
    const need = e.requirements.filter((r) => r.required && r.enabled).length;
    return (
      <div {...key(() => onEvent(n.siteId, e.step))} title={`${e.label}: ${e.status}`}
        style={{ ...box, cursor: "pointer", background: s.bg, border: `1px ${e.status === "Expected" ? "dashed" : "solid"} ${e.sequence.length ? C.redEdge : s.line}`, boxShadow: picked ? `0 0 0 2px ${C.orange}` : undefined }}>
        <span style={{ width: "20px", height: "20px", borderRadius: "50%", background: s.dot, color: "#fff", display: "grid", placeItems: "center", flex: "none" }}><i className={`ti ${s.icon}`} style={{ fontSize: "12px" }} /></span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: "12px", color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex", gap: "5px", alignItems: "center" }}>
            {e.level === "country" && <i className="ti ti-world" title="Recorded once for the country" style={{ color: C.slateDark, fontSize: "12px", flex: "none" }} />}
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{e.label}</span>
          </div>
          <div style={{ fontSize: "10.5px", color: C.textMuted, fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }}>{e.status === "Completed" ? fmt(e.completed_on) : e.expected_date ? `Exp ${fmt(e.expected_date)}` : "No expected date"}</div>
        </div>
        {e.status !== "Not used" && <span style={{ fontSize: "10.5px", color: C.textMuted, display: "flex", alignItems: "center", gap: "3px", flex: "none" }}><i className="ti ti-file" />{done}/{need}</span>}
        {e.sequence.length > 0 ? <i className="ti ti-arrows-shuffle" title="Out of order" style={{ color: C.red, fontSize: "14px" }} />
          : needsAttention(e) && <i className="ti ti-flag-filled" style={{ color: C.amberDark, fontSize: "12px" }} />}
      </div>
    );
  }
  const r = n.r;
  if (r.document) {
    const d = DOC[r.document.label];
    return (
      <div {...key(() => onEvent(n.siteId, n.e.step))} title={r.document.title} style={{ ...box, borderRadius: "7px", padding: "4px 8px", gap: "6px", cursor: "pointer", fontSize: "11px" }}>
        <i className="ti ti-file-text" style={{ color: C.textMuted }} />
        <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: C.text }}>{r.name}</span>
        {pill(r.document.label, d.bg, d.text)}
      </div>
    );
  }
  const inactive = !r.enabled || !r.required;
  return (
    <div {...key(() => onEvent(n.siteId, n.e.step))} style={{ ...box, borderRadius: "7px", padding: "4px 8px", gap: "6px", cursor: "pointer", fontSize: "11px",
      border: `1px dashed ${inactive ? C.line : C.amberDash}`, background: inactive ? C.card : C.amberWash, color: inactive ? C.textMuted : C.amberDark }}>
      <i className="ti ti-file-off" />
      <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}{!r.required ? " (optional)" : ""}</span>
      {!r.enabled ? <span style={{ fontSize: "10px" }}>Not used</span>
        : r.suggestions.length ? pill("Found", C.greenLight, C.greenDark)
        : canEdit ? <span style={{ fontSize: "10px", fontWeight: 600, color: "#fff", background: C.orange, borderRadius: "6px", padding: "2px 8px" }}>Link</span>
        : <span style={{ fontSize: "10px" }}>Not linked</span>}
    </div>
  );
}

function Overview({ story, roll, country, onPick }: { story: Story; roll: ReturnType<typeof rollup>; country: string; onPick: (siteId: string, step: string) => void }) {
  const items = story.countries.filter((c) => country === "all" || c.id === country).flatMap((c) => [
    ...c.regulatory.filter(needsAttention).map((e) => ({ e, siteId: c.sites[0]?.id, where: `${c.name} · all ${c.sites.length} sites` })),
    ...c.sites.flatMap((s) => s.events.filter((e) => e.level === "site" && needsAttention(e)).map((e) => ({ e, siteId: s.id, where: `Site ${s.site_number} · ${s.name}` }))),
  ]).filter((x) => x.siteId).sort((a, b) => b.e.sequence.length - a.e.sequence.length || (a.e.expected_date ?? "9").localeCompare(b.e.expected_date ?? "9"));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div>
        <div style={{ fontSize: "16px", fontWeight: 700, color: C.text }}>{story.study.study_id} story</div>
        <div style={{ fontSize: "12px", color: C.textMuted, marginTop: "3px" }}>Pick an event on the map, or start with what needs attention.</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
        {[[`${roll.done} / ${roll.total}`, "events complete"], [String(items.length), "need attention"]].map(([v, l]) => (
          <div key={l} style={{ background: C.bg, borderRadius: "8px", padding: "8px 10px", fontSize: "11px", color: C.textMuted }}><div style={{ fontSize: "16px", fontWeight: 700, color: C.text }}>{v}</div>{l}</div>
        ))}
      </div>
      <div style={{ fontSize: "12px", fontWeight: 700, color: C.text }}>Needs attention <span style={{ fontWeight: 500, color: C.textMuted }}>{items.length}</span></div>
      {items.length === 0
        ? <div style={{ fontSize: "12px", color: C.textMuted, textAlign: "center", padding: "18px" }}>Nothing needs attention. Every event that has started has its documents, in order.</div>
        : items.map(({ e, siteId, where }) => (
          <button key={`${siteId}-${e.key}`} onClick={() => onPick(siteId!, e.step)}
            style={{ textAlign: "left", border: `0.5px solid ${C.border}`, borderLeft: `3px solid ${e.sequence.length ? C.red : C.amber}`, borderRadius: "8px", padding: "8px 10px", background: C.card, cursor: "pointer", fontSize: "12px", color: C.text, fontFamily: "inherit" }}>
            <div style={{ fontSize: "10.5px", color: C.textMuted, marginBottom: "2px" }}>{where}</div>
            <b>{e.label}</b> <span style={{ marginLeft: "4px" }}>{pill(e.status, STATUS[e.status].bg, STATUS[e.status].text)}</span>
            <div style={{ marginTop: "4px", color: e.sequence.length ? C.red : C.textSec }}>{e.sequence[0] ?? e.issues.find((t) => !t.startsWith("Expected")) ?? e.issues[0]}</div>
          </button>
        ))}
    </div>
  );
}

type Modal = { type: "link"; r: StoryRequirement } | { type: "unlink"; r: StoryRequirement } | { type: "upload"; r: StoryRequirement } | null;

function EventPanel({ studyId, e, site, country, canEdit, onBack, onOpenDocument, onChanged, onUpload }: {
  studyId: string; e: StoryEvent; site: StorySite; country: Story["countries"][number]; canEdit: boolean;
  onBack: () => void; onOpenDocument: (id: string) => void; onChanged: (msg: string) => void; onUpload: (p: StoryUploadPreset) => void;
}) {
  const s = STATUS[e.status];
  const [modal, setModal] = useState<Modal>(null);
  const [history, setHistory] = useState<StoryHistoryEntry[] | null>(null);
  const [editDate, setEditDate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const placeholders = e.requirements.map((r) => r.placeholder_id).filter((x): x is string => !!x);
  const docNames = new Map(e.requirements.flatMap((r) => [r.document, ...r.suggestions]).filter((d): d is StoryDoc => !!d).map((d) => [d.id, `${d.ref} ${d.title}`]));
  const scopeLabel = e.level === "country" ? country.name : `Site ${site.site_number} · ${site.name}`;

  const phKey = placeholders.join(",");
  useEffect(() => {
    if (!phKey) return;
    let cancelled = false;
    apiFetch<{ data: StoryHistoryEntry[] }>(`/studies/${studyId}/story/history?placeholders=${phKey}`)
      .then((r) => { if (!cancelled) setHistory(r.data); }).catch(() => { if (!cancelled) setHistory([]); });
    return () => { cancelled = true; };
  }, [studyId, phKey]);
  const shownHistory = phKey ? history : [];

  async function saveDate() {
    if (editDate === null) return;
    setBusy(true); setErr("");
    try {
      if (e.milestone) await apiFetch(`/studies/${studyId}/milestones/${e.milestone.id}`, { method: "PATCH", body: JSON.stringify({ row_version: e.milestone.row_version, planned_date: editDate || null }) });
      else await apiFetch(`/studies/${studyId}/milestones`, { method: "POST", body: JSON.stringify({ scope_type: e.level, scope_id: e.study_site_id ?? e.study_country_id, milestone_type: e.milestone_type, planned_date: editDate || null }) });
      setEditDate(null); onChanged("Expected date saved.");
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }

  const counted = e.requirements.filter((r) => r.required && r.enabled);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <button onClick={onBack} style={{ fontSize: "11px", color: C.textMuted, background: "none", border: "none", padding: 0, cursor: "pointer", alignSelf: "flex-start", fontFamily: "inherit" }}>← Back to study overview</button>
      <div>{pill(e.status, s.bg, s.text)}</div>
      <div>
        <div style={{ fontSize: "16px", fontWeight: 700, color: C.text }}>{e.label}</div>
        <div style={{ fontSize: "12px", color: C.textMuted, marginTop: "3px" }}>Site {site.site_number} · {site.name} · {country.name}</div>
      </div>
      <dl style={{ display: "grid", gridTemplateColumns: "96px 1fr", gap: "6px 10px", fontSize: "12px", margin: 0 }}>
        <dt style={{ color: C.textMuted }}>Expected</dt>
        <dd style={{ margin: 0 }}>
          {editDate === null
            ? <span style={{ display: "flex", gap: "8px", alignItems: "center" }}><span style={{ fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }}>{fmt(e.expected_date)}</span>
                {canEdit && <button onClick={() => setEditDate(e.expected_date ?? "")} style={{ fontSize: "11px", border: "none", background: "none", color: C.orangeDark, cursor: "pointer", padding: 0 }}>Change</button>}</span>
            : <span style={{ display: "flex", gap: "6px" }}>
                <input type="date" aria-label="Expected date" value={editDate} onChange={(x) => setEditDate(x.target.value)} style={{ ...input, padding: "4px 6px", fontSize: "12px" }} />
                <button disabled={busy} onClick={saveDate} style={{ ...btn(true), padding: "4px 10px" }}>Save</button>
                <button onClick={() => setEditDate(null)} style={{ ...btn(false), padding: "4px 8px" }}>Cancel</button>
              </span>}
        </dd>
        <dt style={{ color: C.textMuted }}>Completed</dt><dd style={{ margin: 0, fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }}>{fmt(e.completed_on)}</dd>
        <dt style={{ color: C.textMuted }}>Documents</dt><dd style={{ margin: 0 }}>{counted.filter((r) => r.document?.final).length} of {counted.length} Final</dd>
      </dl>
      {editDate !== null && <div style={{ fontSize: "11px", color: C.textSec, background: C.bg, borderRadius: "8px", padding: "8px 10px" }}><b>What happens next:</b> the {e.level === "country" ? `${country.name} milestone` : "site milestone"} gets this planned date. The event shows as Delayed once the date passes without Final documents. The change is recorded in the audit trail.</div>}
      {e.level === "country" && (
        <div style={{ fontSize: "11.5px", color: C.textSec, background: C.slateLight, borderRadius: "8px", padding: "8px 10px", display: "flex", gap: "8px" }}>
          <i className="ti ti-world" style={{ color: C.slateDark }} /><span>Recorded once for {country.name}. It applies to all {country.sites.length} {country.name} sites, so linking here completes it for each of them.</span>
        </div>
      )}
      {e.sequence.length > 0 && (
        <div style={{ background: C.redLight, border: `0.5px solid ${C.redLine}`, borderRadius: "10px", padding: "10px 12px", display: "flex", flexDirection: "column", gap: "6px", fontSize: "12px", color: C.redText }}>
          <div style={{ fontWeight: 700, display: "flex", gap: "6px", alignItems: "center" }}><i className="ti ti-arrows-shuffle" />Order check</div>
          {e.sequence.map((t) => <div key={t}>{t}</div>)}
          <div style={{ fontSize: "11px", color: C.redDark }}>Check the dates on these documents. If a date is wrong, correct it with a revision request; if the order is real, explain it in a note to file.</div>
        </div>
      )}
      {e.issues.length > 0 && (
        <div style={{ background: C.amberLight, border: `0.5px solid ${C.amberLine}`, borderRadius: "10px", padding: "10px 12px", display: "flex", flexDirection: "column", gap: "6px", fontSize: "12px", color: C.amberText }}>
          {e.issues.map((t) => <div key={t} style={{ display: "flex", gap: "8px" }}><i className="ti ti-flag-filled" style={{ color: C.amberDark, marginTop: "2px" }} /><span>{t}</span></div>)}
        </div>
      )}
      {e.undated > 0 && <div style={{ fontSize: "11px", color: C.textMuted }}>{e.undated} linked document{e.undated === 1 ? " has" : "s have"} no effective date, so the order was not checked for {e.undated === 1 ? "it" : "them"}.</div>}

      <div style={{ fontSize: "12px", fontWeight: 700, color: C.text, display: "flex", justifyContent: "space-between" }}>Supporting documents <span style={{ fontWeight: 500, color: C.textMuted, fontSize: "11px" }}>{counted.filter((r) => r.document?.final).length} of {counted.length}</span></div>
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {e.requirements.map((r) => (
          <div key={r.uid}>
            <div style={{ fontSize: "10px", textTransform: "uppercase", letterSpacing: "0.05em", color: C.textMuted, fontWeight: 600, marginBottom: "4px" }}>
              <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }}>{r.artifact_num}</span> {r.name}{!r.required && " · optional"}
            </div>
            {!r.enabled ? <div style={{ fontSize: "11.5px", color: C.textMuted, border: `0.5px dashed ${C.line}`, borderRadius: "10px", padding: "9px 10px" }}>Not used in this study (switched off in TMF Configuration).</div>
              : r.document ? (
                <div style={{ border: `0.5px solid ${C.border}`, borderRadius: "10px", padding: "9px 10px", display: "flex", gap: "9px", alignItems: "flex-start" }}>
                  <i className="ti ti-file-text" style={{ color: C.textMuted, fontSize: "16px" }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: "12px", color: C.text, wordBreak: "break-word" }}>{r.document.title}</div>
                    <div style={{ fontSize: "10.5px", color: C.textMuted, marginTop: "2px", display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }}>{r.document.ref}</span>{pill(r.document.label, DOC[r.document.label].bg, DOC[r.document.label].text)}
                      <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }}>{fmt(r.document.effective_date)}</span>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "4px", flex: "none" }}>
                    {r.document.label !== "Restricted" && <button onClick={() => onOpenDocument(r.document!.id)} style={{ ...btn(false), padding: "3px 8px", fontSize: "11px" }}>Open</button>}
                    {canEdit && <button onClick={() => setModal({ type: "unlink", r })} style={{ ...btn(false), padding: "3px 8px", fontSize: "11px" }}>Unlink</button>}
                  </div>
                </div>
              ) : (
                <div style={{ border: `1px dashed ${C.amberDash}`, background: C.amberWash, borderRadius: "10px", padding: "10px", display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div style={{ fontSize: "12px", color: C.amberDark, fontWeight: 600 }}>{r.suggestions.length ? `Found in the TMF: ${r.suggestions.length} document${r.suggestions.length === 1 ? "" : "s"} not linked yet` : "Not linked yet"}</div>
                  {canEdit ? (
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      <button disabled={!r.suggestions.length} title={r.suggestions.length ? "" : `No unlinked ${r.name} is filed for ${scopeLabel}`} onClick={() => setModal({ type: "link", r })}
                        style={{ ...btn(true), opacity: r.suggestions.length ? 1 : 0.45, cursor: r.suggestions.length ? "pointer" : "not-allowed" }}><i className="ti ti-link" />{r.suggestions.length ? "Review and link" : "Link document"}</button>
                      <button onClick={() => setModal({ type: "upload", r })} style={btn(false)}><i className="ti ti-upload" />Upload new</button>
                    </div>
                  ) : <div style={{ fontSize: "11.5px", color: C.slateDark, display: "flex", gap: "6px", alignItems: "center" }}><i className="ti ti-lock" />Read-only access</div>}
                </div>
              )}
          </div>
        ))}
      </div>
      {!canEdit && <div style={{ fontSize: "11.5px", color: C.textSec, background: C.slateLight, borderRadius: "8px", padding: "8px 10px" }}>You can view this story but not link or unlink documents.</div>}
      {err && <div role="alert" style={{ fontSize: "12px", color: C.red, background: C.redLight, borderRadius: "8px", padding: "8px 10px" }}>{err}</div>}

      <details>
        <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "12px", color: C.text }}>Audit trail ({shownHistory?.length ?? "…"})</summary>
        {shownHistory && shownHistory.length === 0 && <div style={{ fontSize: "11.5px", color: C.textMuted, marginTop: "6px" }}>No changes recorded, or your role does not include the audit trail.</div>}
        <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
          {(shownHistory ?? []).map((h, i) => (
            <li key={i} style={{ fontSize: "11.5px", borderLeft: `2px solid ${C.border}`, paddingLeft: "9px", color: C.text }}>
              {h.what === "Expected" ? "Expected artifact created" : `${h.what} ${h.document_id ? docNames.get(h.document_id) ?? "a document" : ""}`}{h.reason && h.what !== "Expected" ? `. Reason: ${h.reason}` : ""}
              <div style={{ fontSize: "10.5px", color: C.textMuted }}>{h.who} · <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }}>{new Date(h.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</span></div>
            </li>
          ))}
        </ul>
      </details>

      {modal && <ActionModal studyId={studyId} e={e} modal={modal} scopeLabel={scopeLabel} country={country.name} onClose={() => setModal(null)}
        onDone={(msg) => { setModal(null); onChanged(msg); }} onUpload={(p) => { setModal(null); onUpload(p); }} />}
    </div>
  );
}

function ActionModal({ studyId, e, modal, scopeLabel, country, onClose, onDone, onUpload }: {
  studyId: string; e: StoryEvent; modal: NonNullable<Modal>; scopeLabel: string; country: string;
  onClose: () => void; onDone: (msg: string) => void; onUpload: (p: StoryUploadPreset) => void;
}) {
  const r = modal.r;
  const [picked, setPicked] = useState(modal.type === "link" && r.suggestions.length === 1 ? r.suggestions[0].id : "");
  const [reason, setReason] = useState(modal.type === "link" ? "Confirmed from the TMF" : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const req = { step: e.step, artifact_num: r.artifact_num, study_country_id: e.study_country_id, study_site_id: e.study_site_id };
  const reasonOk = reason.trim().length >= 3;
  const pickedDoc = r.suggestions.find((d) => d.id === picked);

  async function run() {
    setBusy(true); setErr("");
    try {
      if (modal.type === "link") {
        await apiFetch(`/studies/${studyId}/story/link`, { method: "POST", body: JSON.stringify({ ...req, document_id: picked, reason: reason.trim() }) });
        onDone(e.level === "country" ? `Linked for ${country}. It now applies to every ${country} site.` : `Linked to ${e.label} for ${scopeLabel}.`);
      } else if (modal.type === "unlink") {
        await apiFetch(`/studies/${studyId}/story/unlink`, { method: "POST", body: JSON.stringify({ placeholder_id: r.placeholder_id, reason: reason.trim() }) });
        onDone("Unlinked. The audit trail keeps the history.");
      } else {
        await apiFetch(`/studies/${studyId}/story/expect`, { method: "POST", body: JSON.stringify(req) });
        onUpload({ artifact_num: r.artifact_num!, artifact_label: r.name, study_country_id: e.study_country_id, study_site_id: e.study_site_id, scope_label: scopeLabel, event_label: e.label });
      }
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  const ok = modal.type === "link" ? !!picked && reasonOk : modal.type === "unlink" ? reasonOk : true;
  return (
    <div onClick={(x) => { if (x.target === x.currentTarget) onClose(); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}>
      <div role="dialog" aria-modal="true" style={{ background: C.card, borderRadius: "14px", padding: "22px", width: "100%", maxWidth: "520px", maxHeight: "85vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: "14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "10px" }}>
          <div>
            <div style={{ fontSize: "15px", fontWeight: 600, color: C.text }}>{modal.type === "link" ? `Link ${r.name}` : modal.type === "unlink" ? "Unlink document" : `Upload ${r.name}`}</div>
            <div style={{ fontSize: "12px", color: C.textMuted, marginTop: "3px" }}>{e.label} · {scopeLabel}</div>
          </div>
          <button aria-label="Close" onClick={onClose} style={{ background: "none", border: "none", fontSize: "20px", cursor: "pointer", color: C.textMuted }}>×</button>
        </div>

        {modal.type === "link" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "280px", overflowY: "auto" }}>
            {r.suggestions.map((d) => (
              <label key={d.id} style={{ display: "flex", gap: "10px", alignItems: "flex-start", border: `0.5px solid ${picked === d.id ? C.orange : C.border}`, background: picked === d.id ? C.orangeLight : C.card, borderRadius: "10px", padding: "9px 10px", cursor: "pointer" }}>
                <input type="radio" name="story-pick" checked={picked === d.id} onChange={() => setPicked(d.id)} style={{ marginTop: "2px", accentColor: C.orange }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: "12px", color: C.text }}>{d.title}</div>
                  <div style={{ fontSize: "10.5px", color: C.textMuted, display: "flex", gap: "6px", marginTop: "2px", flexWrap: "wrap", alignItems: "center" }}>
                    <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }}>{d.ref}</span>{pill(d.label, DOC[d.label].bg, DOC[d.label].text)}<span>{fmt(d.effective_date)}</span>
                  </div>
                </div>
              </label>
            ))}
          </div>
        )}
        {modal.type === "upload" && (
          <dl style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: "6px 10px", fontSize: "12px", margin: 0 }}>
            <dt style={{ color: C.textMuted }}>Level</dt><dd style={{ margin: 0 }}>{scopeLabel}</dd>
            <dt style={{ color: C.textMuted }}>Artifact</dt><dd style={{ margin: 0 }}><span style={{ fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }}>{r.artifact_num}</span> {r.name}</dd>
            <dt style={{ color: C.textMuted }}>Completes</dt><dd style={{ margin: 0 }}>{e.label}</dd>
          </dl>
        )}
        {modal.type !== "upload" && (
          <label style={{ fontSize: "11px", fontWeight: 600, color: C.textSec, display: "flex", flexDirection: "column", gap: "5px" }}>Reason (required, recorded in the audit trail)
            {modal.type === "unlink"
              ? <select value={reason} onChange={(x) => setReason(x.target.value)} style={input}>
                  <option value="">Choose a reason</option>{["Linked in error", "Wrong site", "Replaced by a newer document", "Wrong artifact"].map((o) => <option key={o}>{o}</option>)}
                </select>
              : <input value={reason} onChange={(x) => setReason(x.target.value)} style={input} />}
            {!reasonOk && <span style={{ color: C.red, fontWeight: 400 }}>Give a reason of at least 3 characters.</span>}
          </label>
        )}
        <div style={{ fontSize: "11.5px", color: C.textSec, background: C.bg, borderRadius: "8px", padding: "9px 11px" }}>
          <b style={{ display: "block", fontSize: "11px", marginBottom: "2px" }}>What happens next</b>
          {modal.type === "link" && <>The document itself does not change. The link is recorded in the audit trail with your name, the server time and the reason.{e.level === "country" ? ` It applies to every ${country} site.` : ""}{pickedDoc && !pickedDoc.final ? ` It is still ${pickedDoc.label}, so ${e.label} stays open until it is Final.` : ""}</>}
          {modal.type === "unlink" && <>The link is closed, not deleted. The audit trail keeps who linked it, who unlinked it and why. {e.label} goes back to waiting for {r.name}.</>}
          {modal.type === "upload" && <>Document Intake opens with this artifact and level filled in for the files you add. After the file is checked and filed, it fulfils this expected document by itself. {e.label} completes when it is Final.</>}
        </div>
        {err && <div role="alert" style={{ fontSize: "12px", color: C.red, background: C.redLight, borderRadius: "8px", padding: "8px 10px" }}>{err}</div>}
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={onClose} style={{ ...btn(false), flex: 1, justifyContent: "center", padding: "10px" }}>Cancel</button>
          <button disabled={!ok || busy} onClick={run} style={{ ...btn(true), flex: 2, justifyContent: "center", padding: "10px", opacity: ok && !busy ? 1 : 0.5, cursor: ok && !busy ? "pointer" : "not-allowed" }}>
            {busy ? "Working…" : modal.type === "link" ? "Link document" : modal.type === "unlink" ? "Unlink" : "Open Document Intake"}
          </button>
        </div>
      </div>
    </div>
  );
}
