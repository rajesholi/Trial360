"use client";
// Part 43 F: TMF360 client organisations (/admin → Clients). Clicking a client opens /admin/clients/[id].
import { useState } from "react";
import { useRouter } from "next/navigation";
import { P, card, fmtDate, h1, td, th } from "./_kit/theme";

export type OrgRow = {
  id: string; name: string | null; type: string | null; country: string | null; code: string | null;
  created_at: string; user_count: number; study_count: number;
};

export function ClientsPanel({ orgs, onNewLink }: { orgs: OrgRow[]; onNewLink: () => void }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const shown = search ? orgs.filter((o) => o.name?.toLowerCase().includes(search.toLowerCase())) : orgs;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h1 style={h1}>All Organisations ({orgs.length})</h1>
        <div style={{ display: "flex", gap: "8px" }}>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search organisations..." style={{ fontSize: "12.5px", border: `1px solid ${P.border}`, borderRadius: "12px", padding: "6px 10px", width: "200px" }} />
          <button onClick={onNewLink} style={{ fontSize: "12.5px", padding: "6px 14px", background: P.primary, color: "#fff", border: "none", borderRadius: "12px", cursor: "pointer" }}>+ Generate Signup Link</button>
        </div>
      </div>
      <div style={{ ...card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13.5px" }}>
          <thead><tr style={{ borderBottom: `1px solid ${P.border}` }}>{["Organisation", "Type", "Country", "Code", "Studies", "Users", "Created"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.length === 0 ? <tr><td colSpan={7} style={{ ...td, textAlign: "center", padding: "2rem", color: P.textTert }}>No organisations found.</td></tr>
              : shown.map((o) => (
                <tr key={o.id} onClick={() => router.push(`/admin/clients/${o.id}`)} title="Open client" style={{ borderBottom: `1px solid ${P.bgTert}`, cursor: "pointer" }}>
                  <td style={td}><div style={{ fontWeight: 500, color: P.text, fontSize: "13.5px" }}>{o.name}</div><div style={{ fontSize: "12px", color: P.textTert }}>{o.code}</div></td>
                  <td style={td}>{o.type}</td>
                  <td style={td}>{o.country}</td>
                  <td style={{ ...td, fontFamily: "monospace" }}>{o.code}</td>
                  <td style={td}><span style={{ fontWeight: 600, color: P.blue }}>{o.study_count}</span></td>
                  <td style={td}><span style={{ fontWeight: 600, color: P.purple }}>{o.user_count}</span></td>
                  <td style={{ ...td, color: P.textTert }}>{fmtDate(o.created_at)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
