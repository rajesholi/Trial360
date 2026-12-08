"use client";
// My activity (Part 24, PLT-04): the signed-in user's background jobs across all studies — exports, archive packages
// and imports — with their status, so long-running work can be followed from one place.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

type Item = { id: string; type: "export" | "archive" | "import"; label: string; status: string; detail: string | null; study: string | null;
  created_at: string; finished_at: string | null; expires_at: string | null };

const C = { text: "#111827", textSec: "#374151", textMuted: "#6B7280", border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF",
  green: "#065F46", greenLight: "#ECFDF5", amber: "#92400E", amberLight: "#FFFBEB", red: "#991B1B", redLight: "#FEF2F2", blue: "#1E40AF", blueLight: "#EFF6FF" };
const th: React.CSSProperties = { textAlign: "left", padding: "8px 12px", fontSize: "11px", fontWeight: 600, color: C.textSec };
const td: React.CSSProperties = { padding: "8px 12px", fontSize: "12px", color: C.text, borderTop: `0.5px solid ${C.border}` };
const ICON = { export: "ti-file-zip", archive: "ti-building-warehouse", import: "ti-database-import" } as const;

function tone(status: string): [string, string] {
  if (/^(done|completed|complete|accepted|ready)$/i.test(status)) return [C.green, C.greenLight];
  if (/^(failed|error|cancelled|canceled|rejected)$/i.test(status)) return [C.red, C.redLight];
  if (/^(queued|running|processing|dry_run|staging|reconciling|pending)$/i.test(status)) return [C.blue, C.blueLight];
  return [C.amber, C.amberLight];
}

export default function MyActivity() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    apiFetch<{ data: Item[] }>("/activity").then((r) => { setItems(r.data); setError(null); }).catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);   // follow running jobs
    return () => clearInterval(t);
  }, [load]);

  return (
    <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "14px" }}>
      <div>
        <div style={{ fontSize: "16px", fontWeight: 600, color: C.text }}>My activity</div>
        <div style={{ fontSize: "12px", color: C.textMuted }}>Your exports, archive packages and imports from the last 30 days, across all studies. Updates every 15 seconds; you also get an email when an export finishes.</div>
      </div>
      {error && <div role="alert" style={{ fontSize: "12px", color: C.red, background: C.redLight, borderRadius: "8px", padding: "8px 10px" }}>{error}</div>}
      {!items && !error && <div style={{ fontSize: "12px", color: C.textMuted }}>Loading…</div>}
      {items && items.length === 0 && (
        <div style={{ textAlign: "center", padding: "2.5rem", color: C.textMuted, background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", fontSize: "12px" }}>
          <i className="ti ti-activity" style={{ fontSize: "24px" }} /><br />No background jobs yet. Start an export in Reports &amp; exports or an import in Migration &amp; import.
        </div>
      )}
      {items && items.length > 0 && (
        <div style={{ background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr style={{ background: C.bg }}>{["Job", "Study", "Status", "Started", "Finished", ""].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {items.map((i) => {
                const [fg, bg] = tone(i.status);
                return (
                  <tr key={`${i.type}-${i.id}`}>
                    <td style={td}><i className={`ti ${ICON[i.type]}`} style={{ color: C.textMuted }} /> {i.label}</td>
                    <td style={td}>{i.study ?? "-"}</td>
                    <td style={td}><span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", color: fg, background: bg }}>{i.status}</span></td>
                    <td style={td}>{new Date(i.created_at).toLocaleString()}</td>
                    <td style={td}>{i.finished_at ? new Date(i.finished_at).toLocaleString() : "-"}</td>
                    <td style={{ ...td, color: C.textMuted }}>{i.detail ?? ""}{i.expires_at && new Date(i.expires_at) > new Date() ? ` · download until ${new Date(i.expires_at).toLocaleDateString()}` : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
