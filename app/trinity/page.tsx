"use client";
// Trinity — the AI TMF specialist (Part 42, docs/part42-plan.md). A thin shell: every figure and answer comes from the
// server (/api/v1/studies/:id/trinity/*, completeness, budget), the same sources as the Dashboard and TMF Health.
// Panels: Chat (look-up tools, proof links, streaming), Tasks (Part 63a: propose, then confirm), Study Vault,
// Inspection simulation.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { apiFetch } from "../../lib/api/client";
import TrinityChat, { type Study } from "./TrinityChat";
import TrinityInspection from "./TrinityInspection";
import TrinityTasks from "./TrinityTasks";
import TrinityVault from "./TrinityVault";
import { C, CSS, DISPLAY, SANS, Empty, ErrorLine, Spinner, btn } from "./ui";

type Panel = "chat" | "tasks" | "vault" | "inspection";
type StudyRow = Study & { sponsor: string | null; phase: string | null };
type Me = { email: string; role: string; permissions: string[] };
// AI cost is internal to Trial360; the page only learns whether Trinity can still answer this month.
type Budget = { status: "ok" | "low" | "used_up" };
const ALLOWANCE: Record<Budget["status"], string> = { ok: "Available", low: "Nearly used up", used_up: "Used up" };

function useFonts() {
  useEffect(() => {
    if (document.querySelector("link[data-t360-fonts]")) return;
    const link = document.createElement("link");
    link.rel = "stylesheet"; link.href = "/fonts/fonts.css"; link.setAttribute("data-t360-fonts", "");
    document.head.appendChild(link);
  }, []);
}

export default function TrinityPage() {
  useFonts();
  const [me, setMe] = useState<Me | null>(null);
  // Trinity works on the one study it was opened from (/trinity?study=<id>, set by the platform); there is no switcher.
  const [study, setStudy] = useState<StudyRow | null | undefined>(undefined);
  const [panel, setPanel] = useState<Panel>("chat");
  const [completeness, setCompleteness] = useState<{ completeness: number | null; final: number; total: number } | null>(null);
  const [score, setScore] = useState<{ score: number | null; created_at: string } | null | undefined>(undefined);
  const [budget, setBudget] = useState<Budget | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { window.location.href = "/platform"; return; }
      try {
        const m = await apiFetch<Me>("/me");
        setMe(m);
        const id = new URLSearchParams(window.location.search).get("study");
        if (!id || !/^[0-9a-f-]{36}$/i.test(id)) { setStudy(null); return; }
        // Row-level security returns the study only if this user may open it.
        const { data, error: sErr } = await supabase.from("studies").select("id, study_id, org_id, sponsor, phase").eq("id", id).maybeSingle();
        if (sErr) throw new Error(sErr.message);
        setStudy((data as StudyRow | null) ?? null);
      } catch (e) { setError((e as Error).message); setStudy(null); }
    })();
  }, []);

  const refreshBand = useCallback(async (s: StudyRow) => {
    setCompleteness(null); setScore(undefined);
    apiFetch<{ completeness: number | null; final: number; total: number }>(`/studies/${s.id}/completeness`).then(setCompleteness).catch(() => setCompleteness(null));
    apiFetch<{ data: { score: number | null; created_at: string }[] }>(`/studies/${s.id}/trinity/inspection-runs`).then((r) => setScore(r.data[0] ?? null)).catch(() => setScore(null));
    apiFetch<Budget>("/trinity/budget").then(setBudget).catch(() => setBudget(null));
  }, []);
  useEffect(() => { if (study) refreshBand(study); }, [study, refreshBand]);

  const can = (p: string) => !!me?.permissions.includes(p);

  const tab = (id: Panel, text: string, icon: string) => (
    <button onClick={() => setPanel(id)} aria-current={panel === id ? "page" : undefined}
      style={{ display: "inline-flex", alignItems: "center", gap: "7px", padding: "9px 14px", fontSize: "13px", fontWeight: 600, fontFamily: SANS, cursor: "pointer", border: "none",
        borderRadius: "9px 9px 0 0", background: panel === id ? C.bg : "transparent", color: panel === id ? C.navy : C.onNavyMuted }}>
      <i className={`ti ${icon}`} style={{ fontSize: "15px" }} />{text}
    </button>
  );
  const stat = (value: React.ReactNode, caption: string, color: string = C.white) => (
    <div style={{ minWidth: "110px" }}>
      <div style={{ fontFamily: DISPLAY, fontSize: "24px", fontWeight: 700, color, lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: "11px", color: C.onNavyMuted, marginTop: "2px" }}>{caption}</div>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: C.bg, fontFamily: SANS, color: C.text }}>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <style>{CSS}</style>
      <header style={{ background: C.navy, padding: "14px 24px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "7px", fontFamily: DISPLAY, fontSize: "16px", fontWeight: 600, color: C.white }}>
            <img src="/favicon.ico" alt="" style={{ width: "24px", height: "24px", objectFit: "contain" }} />
            Trinity <span style={{ fontFamily: SANS, fontSize: "12px", fontWeight: 400, color: C.onNavyMuted }}>AI TMF specialist</span>
          </span>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "10px" }}>
            {study && (
              <span data-testid="trinity-study" title="Trinity works on this study only. To use another study, open it in TMF360 and choose AI Specialist."
                style={{ fontSize: "12px", fontWeight: 600, padding: "7px 12px", borderRadius: "20px", border: `1px solid ${C.orange}`, background: C.navyMid, color: C.white, fontFamily: SANS }}>
                <i className="ti ti-flask" style={{ marginRight: "6px" }} />{study.study_id}{study.sponsor ? ` · ${study.sponsor}` : ""}
              </span>
            )}
            <a href={study ? `/platform/studies/${study.id}/dashboard` : "/platform"} style={btn("ghost", { textDecoration: "none", background: "transparent", color: C.white, border: `1px solid ${C.navyLight}` })}><i className="ti ti-arrow-left" />{study ? "Back to the study" : "Back to TMF360"}</a>
          </div>
        </div>

        {study && (
          <div style={{ display: "flex", gap: "30px", padding: "18px 2px 16px", flexWrap: "wrap", alignItems: "flex-end" }}>
            {stat(completeness ? `${completeness.completeness ?? "-"}%` : <Spinner size={18} />, completeness ? `Completeness · ${completeness.final} of ${completeness.total} Final` : "Completeness")}
            {stat(score === undefined ? <Spinner size={18} /> : score ? `${score.score ?? "-"}/100` : "-", score ? `Last inspection simulation · ${new Date(score.created_at).toLocaleDateString()}` : "No inspection simulation yet",
              score?.score == null ? C.white : score.score >= 80 ? C.green : score.score >= 60 ? C.amber : C.red)}
            {budget && stat(ALLOWANCE[budget.status] ?? "-", budget.status === "used_up" ? "AI this month · contact Trial360 support" : "AI this month",
              budget.status === "used_up" ? C.red : budget.status === "low" ? C.amber : C.white)}
            <div style={{ marginLeft: "auto", fontSize: "11px", color: C.onNavyMuted, maxWidth: "340px", textAlign: "right" }}>Same figures as the Dashboard and TMF Health. Trinity only advises; filing, QC and approvals stay with people.</div>
          </div>
        )}
        {study ? (
          <nav style={{ display: "flex", gap: "4px" }}>
            {tab("chat", "Chat", "ti-message-circle")}{tab("tasks", "Tasks", "ti-checklist")}{tab("vault", "Study Vault", "ti-database")}{tab("inspection", "Inspection simulation", "ti-clipboard-check")}
          </nav>
        ) : <div style={{ height: "16px" }} />}
      </header>

      <main style={{ padding: "18px 24px 30px" }}>
        <ErrorLine text={error} />
        {study === undefined ? <div style={{ fontSize: "13px", color: C.textMuted }}><Spinner /> Loading…</div>
          : !study ? (
            <div style={{ maxWidth: "520px", margin: "30px auto", textAlign: "center" }}>
              <Empty icon="ti-folders" title="Open Trinity from a study" hint="Trinity works on one study at a time: open the study in TMF360, then choose AI Specialist in the header." />
              <a href="/platform" style={btn("primary", { textDecoration: "none" })}><i className="ti ti-arrow-left" />Go to your studies</a>
            </div>
          )
          : panel === "chat" ? <TrinityChat key={study.id} study={study} canUpload={can("upload_document")} />
          : panel === "tasks" ? <TrinityTasks key={study.id} study={study} canAct={can("edit_study")} />
          : panel === "vault" ? <TrinityVault key={study.id} study={study} canUpload={can("upload_document")} />
          : <TrinityInspection key={study.id} study={study} canRun={can("run_quality_checks")} onRun={() => refreshBand(study)} />}
      </main>
    </div>
  );
}
