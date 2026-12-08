"use client";
// Part 43 C: one client organisation in full, for platform admins (/admin → Clients → a client).
// Data comes from GET /api/v1/admin/orgs/:id (platform admins only; the view is logged in admin_access_log).
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { apiFetch, ApiClientError } from "../../../../lib/api/client";
import { FONT, FONTS_CSS, P } from "../../_kit/theme";

// Same palette and font as the rest of the admin portal (app/admin/_kit/theme.ts).
const C = P;

type Step = { key: string; label: string; at: string | null; detail?: string | null };
type Detail = {
  org: { id: string; name: string | null; type: string | null; code: string | null; country: string | null; timezone: string | null;
    product_type: string | null; regulatory_regions: string | null; trial_phases: string | null; therapeutic_areas: string | null;
    retention_period: string | null; team_size: string | null; created_at: string };
  onboarding: Step[];
  users: { user_id: string; email: string | null; full_name: string | null; role: string | null; is_active: boolean | null; created_at: string; last_sign_in_at: string | null; is_founder: boolean }[];
  studies: { id: string; study_id: string; protocol: string | null; phase: string | null; status: string | null; created_at: string; document_count: number; storage_bytes: number; last_upload_at: string | null }[];
  tickets: { id: string; title: string | null; status: string | null; priority: string | null; created_by_email: string | null; created_at: string }[];
  invitations: { email: string | null; status: string | null; created_at: string; accepted_at: string | null }[];
  totals: { documents: number; storage_bytes: number; open_tickets: number };
};

const fmtBytes = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`;
const fmtWhen = (s: string | null) => s ? new Date(s).toLocaleString() : "-";
const th = { textAlign: "left" as const, padding: "9px 12px", fontSize: "12.5px", fontWeight: 500, color: C.textSec };
const td = { padding: "9px 12px", fontSize: "12.5px", color: C.textSec };
const card = { background: C.bg, border: `1px solid ${C.border}`, borderRadius: "12px", overflow: "hidden" as const };
const h2 = { fontSize: "13px", fontWeight: 600, color: C.text, padding: "12px 14px", borderBottom: `1px solid ${C.border}` };

export default function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true); setError("");
    try { setData(await apiFetch<Detail>(`/admin/orgs/${id}`)); }
    catch (e) {
      setError(e instanceof ApiClientError
        ? e.status === 401 ? "Sign in to the Admin Portal first." : e.status === 403 ? "You do not have admin access." : e.message
        : "The client could not be loaded. Check your connection and try again.");
    }
    setLoading(false);
  }
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = data ? data.onboarding.filter((s) => s.at).length : 0;

  return (
    <div style={{ minHeight: "100vh", background: C.page, fontFamily: FONT, color: C.text, padding: "28px 24px" }}>
      <link rel="stylesheet" href={FONTS_CSS} />
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <div style={{ maxWidth: "1100px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "14px" }}>
        <a href="/admin" style={{ fontSize: "13.5px", color: C.primary, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "4px" }}>
          <i className="ti ti-arrow-left" style={{ fontSize: "14px" }} /> Back to Admin Portal
        </a>

        {loading && <div role="status" style={{ fontSize: "13.5px", color: C.textTert }}>Loading client…</div>}
        {error && (
          <div role="alert" style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "13.5px", padding: "10px 12px", borderRadius: "12px", background: C.dangerLight, color: C.danger }}>
            <span style={{ flex: 1 }}>{error}</span>
            <button onClick={load} style={{ fontSize: "12.5px", padding: "4px 10px", border: `1px solid ${C.danger}`, borderRadius: "999px", background: C.bg, color: C.danger, cursor: "pointer" }}>Try again</button>
          </div>
        )}

        {data && (<>
          {/* Header */}
          <div style={{ ...card, padding: "16px", display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" as const }}>
            <div style={{ width: "44px", height: "44px", borderRadius: "14px", background: C.primaryLight, color: C.primary, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>
              {(data.org.code || data.org.name || "?").slice(0, 2).toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: "200px" }}>
              <h1 style={{ fontSize: "18px", fontWeight: 700, color: C.text, margin: 0 }}>{data.org.name || "Unnamed organisation"}</h1>
              <div style={{ fontSize: "12.5px", color: C.textTert, marginTop: "2px" }}>
                {[data.org.type, data.org.country, data.org.code, data.org.timezone].filter(Boolean).join(" · ")} · set up {fmtWhen(data.org.created_at)}
              </div>
            </div>
            <span style={{ fontSize: "12.5px", padding: "3px 10px", borderRadius: "999px", background: done === data.onboarding.length ? C.successLight : C.blueLight, color: done === data.onboarding.length ? C.successDark : "#1D4ED8", fontWeight: 500 }}>
              Onboarding {done}/{data.onboarding.length}
            </span>
          </div>

          {/* Totals */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: "10px" }}>
            {[
              { v: data.users.length, l: "Users", c: C.blue, bg: C.blueLight, i: "ti-users" },
              { v: data.studies.length, l: "Studies", c: C.purple, bg: C.purpleLight, i: "ti-flask" },
              { v: data.totals.documents, l: "Documents", c: C.success, bg: C.successLight, i: "ti-files" },
              { v: fmtBytes(data.totals.storage_bytes), l: "Storage used", c: C.primary, bg: C.primaryLight, i: "ti-database" },
              { v: data.totals.open_tickets, l: "Open tickets", c: C.danger, bg: C.dangerLight, i: "ti-ticket" },
            ].map((m) => (
              <div key={m.l} style={{ background: m.bg, border: `1px solid ${C.border}`, borderRadius: "12px", padding: "12px" }}>
                <i className={`ti ${m.i}`} style={{ fontSize: "16px", color: m.c }} />
                <div style={{ fontSize: "22px", fontWeight: 700, color: m.c, marginTop: "4px" }}>{m.v}</div>
                <div style={{ fontSize: "12.5px", color: C.textSec }}>{m.l}</div>
              </div>
            ))}
          </div>

          {/* Onboarding timeline */}
          <div style={card}>
            <div style={h2}>Onboarding</div>
            <ol style={{ listStyle: "none", margin: 0, padding: "12px 14px", display: "flex", flexDirection: "column", gap: "0" }}>
              {data.onboarding.map((s, i) => (
                <li key={s.key} style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <span style={{ width: "18px", height: "18px", borderRadius: "50%", background: s.at ? C.success : C.bgTert, border: `1.5px solid ${s.at ? C.success : C.border}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      {s.at && <i className="ti ti-check" style={{ fontSize: "12.5px", color: "#fff" }} />}
                    </span>
                    {i < data.onboarding.length - 1 && <span style={{ width: "1.5px", height: "26px", background: s.at ? C.success : C.border }} />}
                  </div>
                  <div style={{ paddingBottom: "8px" }}>
                    <div style={{ fontSize: "13.5px", fontWeight: 500, color: s.at ? C.text : C.textMuted }}>{s.label}</div>
                    <div style={{ fontSize: "12px", color: C.textTert }}>{s.at ? fmtWhen(s.at) : "Not yet"}{s.detail ? ` · ${s.detail}` : ""}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {/* Users */}
          <div style={card}>
            <div style={h2}>Users ({data.users.length})</div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr style={{ borderBottom: `1px solid ${C.border}` }}>{["Name", "Email", "Role", "Status", "Joined", "Last sign-in"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                <tbody>
                  {data.users.length === 0 ? <tr><td colSpan={6} style={{ ...td, textAlign: "center", padding: "1.5rem", color: C.textTert }}>No users.</td></tr>
                    : data.users.map((u) => (
                      <tr key={u.user_id} style={{ borderBottom: `1px solid ${C.bgTert}` }}>
                        <td style={{ ...td, fontWeight: 500, color: C.text }}>{u.full_name || "-"}{u.is_founder && <span style={{ marginLeft: "6px", fontSize: "9px", padding: "1px 6px", borderRadius: "999px", background: C.primaryLight, color: C.primary }}>Founder</span>}</td>
                        <td style={td}>{u.email}</td>
                        <td style={td}>{u.role}</td>
                        <td style={td}><span style={{ fontSize: "12px", padding: "2px 8px", borderRadius: "999px", background: u.is_active ? C.successLight : C.bgTert, color: u.is_active ? C.successDark : C.textTert }}>{u.is_active ? "Active" : "Inactive"}</span></td>
                        <td style={td}>{new Date(u.created_at).toLocaleDateString()}</td>
                        <td style={td}>{u.last_sign_in_at ? fmtWhen(u.last_sign_in_at) : "Never"}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Studies */}
          <div style={card}>
            <div style={h2}>Studies ({data.studies.length})</div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr style={{ borderBottom: `1px solid ${C.border}` }}>{["Study ID", "Protocol", "Phase", "Status", "Documents", "Storage", "Last upload", "Created"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                <tbody>
                  {data.studies.length === 0 ? <tr><td colSpan={8} style={{ ...td, textAlign: "center", padding: "1.5rem", color: C.textTert }}>No studies yet.</td></tr>
                    : data.studies.map((s) => (
                      <tr key={s.id} style={{ borderBottom: `1px solid ${C.bgTert}` }}>
                        <td style={{ ...td, fontFamily: "monospace", fontWeight: 600, color: C.primary }}>{s.study_id}</td>
                        <td style={{ ...td, maxWidth: "200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }}>{s.protocol || "-"}</td>
                        <td style={td}>{s.phase || "-"}</td>
                        <td style={td}>{s.status || "-"}</td>
                        <td style={td}>{s.document_count}</td>
                        <td style={td}>{fmtBytes(s.storage_bytes)}</td>
                        <td style={td}>{fmtWhen(s.last_upload_at)}</td>
                        <td style={td}>{new Date(s.created_at).toLocaleDateString()}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: "14px" }}>
            {/* Tickets */}
            <div style={card}>
              <div style={h2}>Support tickets ({data.tickets.length})</div>
              <div style={{ padding: "8px 14px" }}>
                {data.tickets.length === 0 ? <div style={{ fontSize: "13.5px", color: C.textTert, padding: "8px 0" }}>No tickets.</div>
                  : data.tickets.map((t) => (
                    <div key={t.id} style={{ padding: "8px 0", borderBottom: `1px solid ${C.bgTert}` }}>
                      <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <span style={{ fontSize: "13.5px", fontWeight: 500, flex: 1 }}>{t.title}</span>
                        <span style={{ fontSize: "12px", padding: "2px 8px", borderRadius: "999px", background: t.status === "Resolved" ? C.successLight : C.blueLight, color: t.status === "Resolved" ? C.successDark : "#1D4ED8" }}>{t.status}</span>
                      </div>
                      <div style={{ fontSize: "12px", color: C.textTert }}>{t.created_by_email} · {fmtWhen(t.created_at)} · {t.priority}</div>
                    </div>
                  ))}
                <div style={{ fontSize: "12px", color: C.textTert, padding: "8px 0" }}>Reply to tickets from Admin Portal → All Tickets.</div>
              </div>
            </div>

            {/* Profile + invitations */}
            <div style={card}>
              <div style={h2}>Profile</div>
              <div style={{ padding: "8px 14px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                {[["Product type", data.org.product_type], ["Regulatory regions", data.org.regulatory_regions], ["Trial phases", data.org.trial_phases],
                  ["Therapeutic areas", data.org.therapeutic_areas], ["Retention", data.org.retention_period], ["Team size", data.org.team_size]].map(([l, v]) => (
                  <div key={l as string} style={{ background: C.bgSec, borderRadius: "12px", padding: "8px 10px" }}>
                    <div style={{ fontSize: "9px", fontWeight: 600, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: ".05em" }}>{l}</div>
                    <div style={{ fontSize: "12.5px", color: C.text, marginTop: "2px" }}>{v || "-"}</div>
                  </div>
                ))}
              </div>
              <div style={{ ...h2, borderTop: `1px solid ${C.border}` }}>Invitations ({data.invitations.length})</div>
              <div style={{ padding: "8px 14px" }}>
                {data.invitations.length === 0 ? <div style={{ fontSize: "13.5px", color: C.textTert, padding: "4px 0 8px" }}>No users invited yet.</div>
                  : data.invitations.map((v, i) => (
                    <div key={i} style={{ fontSize: "12.5px", color: C.textSec, padding: "4px 0" }}>{v.email} · {v.status} · {fmtWhen(v.created_at)}</div>
                  ))}
              </div>
            </div>
          </div>
        </>)}
      </div>
    </div>
  );
}
