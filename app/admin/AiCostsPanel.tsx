"use client";
// Admin portal → Internal → AI costs. INTERNAL to the Trial360 team (owner decision 2026-12-03): what Trinity costs per
// client organisation and on the homepage, each organisation's monthly limit, and the limit changes. Clients never see
// these figures; they see only "Available / Nearly used up / Used up". Data: GET /api/v1/admin/ai-costs; limits:
// PUT /api/v1/admin/orgs/:id/ai-limit (recorded in trinity_budget_changes).
import { useCallback, useEffect, useState } from "react";
import { ApiClientError, apiFetch } from "../../lib/api/client";
import { P, card, fmtWhen, h1, smallBtn, td, th } from "./_kit/theme";
import { StatCards } from "./_kit/ui";

type OrgCost = {
  org_id: string; name: string; limit_usd: number; limit_set: boolean; spent_usd: number; used_pct: number | null;
  calls: number; chat_answers: number; inspection_runs: number; input_tokens: number; output_tokens: number; cache_read_tokens: number;
  cost_per_call_usd: number | null;
};
type Change = { id: string; org_name: string; old_limit_usd: number | null; new_limit_usd: number; reason: string; changed_by_email: string; created_at: string };
type Costs = {
  month: string; default_limit_usd: number; total_usd: number; app_usd: number; orgs: OrgCost[];
  homepage: { answers: number; answers_with_cost: number; cost_usd: number; input_tokens: number; output_tokens: number; cost_per_answer_usd: number | null };
  changes: Change[];
  guard_events: GuardEvent[];
};
type GuardEvent = { id: string; org_name: string; user_email: string | null; kind: "declined" | "tripwire"; question: string; created_at: string };

const usd = (n: number | null) => (n == null ? "-" : `$${n < 1 && n > 0 ? n.toFixed(4) : n.toFixed(2)}`);
const tokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));
const field = { fontSize: "13px", padding: "8px 12px", border: `1px solid ${P.borderSec}`, borderRadius: "12px", boxSizing: "border-box" as const, width: "100%" };

function usedBadge(o: OrgCost) {
  const [text, color, bg] = o.limit_usd === 0 ? ["Paused", P.danger, P.dangerLight]
    : (o.used_pct ?? 0) >= 100 ? ["Used up", P.danger, P.dangerLight]
    : (o.used_pct ?? 0) >= 80 ? ["Nearly used up", P.warning, P.warningLight]
    : ["Available", P.success, P.successLight];
  return <span style={{ fontSize: "11.5px", fontWeight: 700, padding: "3px 10px", borderRadius: "999px", color, background: bg, whiteSpace: "nowrap" }}>{text}</span>;
}

export function AiCostsPanel() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<Costs | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<OrgCost | null>(null);
  const [limit, setLimit] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");

  const fetchCosts = useCallback(() => apiFetch<Costs>(`/admin/ai-costs?month=${month}`)
    .then((d) => { setData(d); setError(""); })
    .catch((e) => setError(e instanceof ApiClientError ? e.message : "AI costs could not be loaded. Check your connection and try again."))
    .finally(() => setLoading(false)), [month]);
  useEffect(() => { fetchCosts(); }, [fetchCosts]);
  const load = () => { setLoading(true); fetchCosts(); };

  const n = Number(limit);
  const limitOk = limit.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 100000;
  const reasonOk = reason.trim().length >= 3;

  async function save() {
    if (!editing || !limitOk || !reasonOk) return;
    setSaving(true); setSaveError("");
    try {
      await apiFetch(`/admin/orgs/${editing.org_id}/ai-limit`, { method: "PUT", body: JSON.stringify({ monthly_limit_usd: n, reason: reason.trim() }) });
      setNotice(`${editing.name}: monthly AI limit set to ${usd(n)}.`);
      setEditing(null); setReason("");
      load();
    } catch (e) { setSaveError(e instanceof ApiClientError ? e.message : "The limit was not saved. Check your connection and try again."); }
    setSaving(false);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
        <div>
          <h1 style={h1}>AI costs</h1>
          <p style={{ fontSize: "12.5px", color: P.textTert, marginTop: "2px" }}>
            Internal to the Trial360 team. Estimates from token counts and list prices, by calendar month (UTC). Clients never see these figures.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <label style={{ fontSize: "12.5px", color: P.textSec }}>Month{" "}
            <input type="month" value={month} max={new Date().toISOString().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)}
              style={{ fontSize: "12.5px", border: `1px solid ${P.border}`, borderRadius: "12px", padding: "5px 8px" }} />
          </label>
          <button onClick={load} style={{ fontSize: "12.5px", padding: "6px 10px", border: `1px solid ${P.border}`, borderRadius: "12px", background: P.bg, cursor: "pointer" }}>
            <i className="ti ti-refresh" /> Refresh
          </button>
        </div>
      </div>

      {error && <div role="alert" style={{ fontSize: "13px", color: P.danger, background: P.dangerLight, borderRadius: "12px", padding: "10px 14px" }}>{error} <button onClick={load} style={smallBtn(P.bg, P.danger, `1px solid ${P.border}`)}>Try again</button></div>}
      {notice && <div style={{ fontSize: "13px", color: P.successDark, background: P.successLight, borderRadius: "12px", padding: "10px 14px" }}>{notice}</div>}
      {loading && !data && <div style={{ fontSize: "13px", color: P.textTert }}>Loading AI costs…</div>}

      {data && (
        <>
          <StatCards items={[
            { value: usd(data.total_usd), label: "Total AI cost this month", color: P.primary, bg: P.primaryLight, icon: "ti-coin" },
            { value: usd(data.app_usd), label: "Trinity in client accounts", color: P.blue, bg: P.blueLight, icon: "ti-building" },
            { value: usd(data.homepage.cost_usd), label: `Homepage chat · ${data.homepage.answers_with_cost} answers`, color: P.purple, bg: P.purpleLight, icon: "ti-message-chatbot" },
            { value: usd(data.homepage.cost_per_answer_usd), label: "Cost per homepage answer", color: P.success, bg: P.successLight, icon: "ti-calculator" },
          ]} />

          <div style={{ ...card, overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead><tr style={{ borderBottom: `1px solid ${P.border}` }}>
                {["Organisation", "Spent", "Monthly limit", "Status", "Chat answers", "Inspection runs", "Tokens in / out", "Per call", ""].map((h) => <th key={h} style={th}>{h}</th>)}
              </tr></thead>
              <tbody>
                {data.orgs.length === 0 ? (
                  <tr><td colSpan={9} style={{ ...td, textAlign: "center", padding: "2rem", color: P.textTert }}>No Trinity use and no limits set for {data.month}. Organisations appear here when they use Trinity or get a limit.</td></tr>
                ) : data.orgs.map((o) => (
                  <tr key={o.org_id} style={{ borderBottom: `1px solid ${P.bgTert}` }}>
                    <td style={{ ...td, fontWeight: 600, color: P.text }}>{o.name}</td>
                    <td style={td}>{usd(o.spent_usd)}{o.used_pct != null ? <span style={{ color: P.textMuted }}> · {o.used_pct}%</span> : null}</td>
                    <td style={td}>{usd(o.limit_usd)}{!o.limit_set && <span style={{ color: P.textMuted }}> (default)</span>}</td>
                    <td style={td}>{usedBadge(o)}</td>
                    <td style={td}>{o.chat_answers}</td>
                    <td style={td}>{o.inspection_runs}</td>
                    <td style={td}>{tokens(o.input_tokens)} / {tokens(o.output_tokens)}</td>
                    <td style={td}>{usd(o.cost_per_call_usd)}</td>
                    <td style={td}><button onClick={() => { setEditing(o); setLimit(String(o.limit_usd)); setReason(""); setSaveError(""); setNotice(""); }} style={smallBtn(P.bg, P.text, `1px solid ${P.border}`)}>Change limit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {editing && (
            <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: "10px", maxWidth: "560px" }}>
              <div style={{ fontSize: "15px", fontWeight: 700, color: P.text }}>Monthly AI limit · {editing.name}</div>
              <label style={{ fontSize: "13px", fontWeight: 600, color: P.text }}>Limit (USD) *
                <input type="number" min={0} max={100000} step="1" value={limit} onChange={(e) => setLimit(e.target.value)} style={{ ...field, marginTop: "6px" }} />
                {!limitOk && <span style={{ fontSize: "12px", color: P.danger }}>Enter an amount from 0 to 100,000.</span>}
              </label>
              <label style={{ fontSize: "13px", fontWeight: 600, color: P.text }}>Reason *
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Pilot extended, client agreed higher usage" style={{ ...field, marginTop: "6px" }} />
                {!reasonOk && <span style={{ fontSize: "12px", color: P.danger }}>Give a reason (at least 3 characters).</span>}
              </label>
              <div style={{ fontSize: "12px", color: P.textTert }}>
                What happens next: the new limit applies straight away to everyone in {editing.name}. 0 pauses Trinity&apos;s AI for them. The client sees only whether Trinity is available, never the amount. The change, the reason and your name are kept in the internal limit history below.
              </div>
              {saveError && <div role="alert" style={{ fontSize: "12.5px", color: P.danger }}>{saveError}</div>}
              <div style={{ display: "flex", gap: "8px" }}>
                <button disabled={saving || !limitOk || !reasonOk} onClick={save}
                  style={{ ...smallBtn(P.primary, "#fff"), padding: "8px 16px", fontSize: "13px", opacity: saving || !limitOk || !reasonOk ? 0.6 : 1 }}>{saving ? "Saving..." : "Save limit"}</button>
                <button onClick={() => setEditing(null)} style={{ ...smallBtn(P.bg, P.text, `1px solid ${P.border}`), padding: "8px 16px", fontSize: "13px" }}>Cancel</button>
              </div>
            </div>
          )}

          <div style={{ ...card, overflowX: "auto" }}>
            <div style={{ padding: "14px 16px 4px", fontSize: "14px", fontWeight: 700, color: P.text }}>Limit history</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead><tr style={{ borderBottom: `1px solid ${P.border}` }}>{["When", "Organisation", "From", "To", "Reason", "By"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {data.changes.length === 0 ? (
                  <tr><td colSpan={6} style={{ ...td, textAlign: "center", padding: "1.5rem", color: P.textTert }}>No limit changes yet. Every organisation uses the default of {usd(data.default_limit_usd)} until you change it.</td></tr>
                ) : data.changes.map((c) => (
                  <tr key={c.id} style={{ borderBottom: `1px solid ${P.bgTert}` }}>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtWhen(c.created_at)}</td>
                    <td style={td}>{c.org_name || "-"}</td>
                    <td style={td}>{usd(c.old_limit_usd)}</td>
                    <td style={td}>{usd(c.new_limit_usd)}</td>
                    <td style={td}>{c.reason}</td>
                    <td style={td}>{c.changed_by_email}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ ...card, overflowX: "auto" }}>
            <div style={{ padding: "14px 16px 4px", fontSize: "14px", fontWeight: 700, color: P.text }}>Declined questions</div>
            <p style={{ padding: "0 16px", margin: "0 0 6px", fontSize: "12px", color: P.textTert }}>
              Questions Trinity declined because they were outside the study&apos;s TMF, and answers stopped because Trinity started to repeat its own instructions (tripwire). The team is emailed on every tripwire, and when one person reaches 3 declined questions in 24 hours.
            </p>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead><tr style={{ borderBottom: `1px solid ${P.border}` }}>{["When", "Organisation", "User", "Type", "Question"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {(data.guard_events ?? []).length === 0 ? (
                  <tr><td colSpan={5} style={{ ...td, textAlign: "center", padding: "1.5rem", color: P.textTert }}>No declined questions in {data.month}.</td></tr>
                ) : data.guard_events.map((g) => (
                  <tr key={g.id} style={{ borderBottom: `1px solid ${P.bgTert}` }}>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtWhen(g.created_at)}</td>
                    <td style={td}>{g.org_name || "-"}</td>
                    <td style={td}>{g.user_email ?? "-"}</td>
                    <td style={td}>
                      <span style={{ fontSize: "11.5px", fontWeight: 700, padding: "3px 10px", borderRadius: "999px", whiteSpace: "nowrap",
                        color: g.kind === "tripwire" ? P.danger : P.warning, background: g.kind === "tripwire" ? P.dangerLight : P.warningLight }}>
                        {g.kind === "tripwire" ? "Tripwire" : "Declined"}
                      </span>
                    </td>
                    <td style={{ ...td, maxWidth: "520px" }}>{g.question}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
