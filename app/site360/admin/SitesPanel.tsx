"use client";
// Part 43 F: Site360 sites (/site360/admin → Sites).
import { useState } from "react";
import { P, card, fmtDate, h1, td, th } from "../../admin/_kit/theme";

export type SiteRow = {
  id: string; org_id: string; site_name: string | null; site_code: string | null; country: string | null; city: string | null;
  pi_name: string | null; created_at: string; study_count: number; user_count: number;
};

export function SitesPanel({ sites, onNewLink }: { sites: SiteRow[]; onNewLink: () => void }) {
  const [search, setSearch] = useState("");
  const shown = search ? sites.filter((s) => s.site_name?.toLowerCase().includes(search.toLowerCase())) : sites;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h1 style={h1}>All Sites ({sites.length})</h1>
        <div style={{ display: "flex", gap: "8px" }}>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search sites..." style={{ fontSize: "12.5px", border: `1px solid ${P.border}`, borderRadius: "12px", padding: "6px 10px", width: "200px" }} />
          <button onClick={onNewLink} style={{ fontSize: "12.5px", padding: "6px 14px", background: P.primary, color: "#fff", border: "none", borderRadius: "12px", cursor: "pointer" }}>+ Generate Signup Link</button>
        </div>
      </div>
      <div style={{ ...card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13.5px" }}>
          <thead><tr style={{ borderBottom: `1px solid ${P.border}` }}>{["Site", "Country", "PI", "Site Code", "Studies", "Users", "Created"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.length === 0 ? <tr><td colSpan={7} style={{ ...td, textAlign: "center", padding: "2rem", color: P.textTert }}>No sites found.</td></tr>
              : shown.map((s) => (
                <tr key={s.id} style={{ borderBottom: `1px solid ${P.bgTert}` }}>
                  <td style={td}><div style={{ fontWeight: 500, color: P.text, fontSize: "13.5px" }}>{s.site_name}</div><div style={{ fontSize: "12px", color: P.textTert }}>{s.site_code}</div></td>
                  <td style={td}>{[s.country, s.city].filter(Boolean).join(" · ")}</td>
                  <td style={td}>{s.pi_name || "-"}</td>
                  <td style={{ ...td, fontFamily: "monospace" }}>{s.site_code || "-"}</td>
                  <td style={td}><span style={{ fontWeight: 600, color: P.blue }}>{s.study_count}</span></td>
                  <td style={td}><span style={{ fontWeight: 600, color: P.purple }}>{s.user_count}</span></td>
                  <td style={{ ...td, color: P.textTert }}>{fmtDate(s.created_at)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
