"use client";
// Header task badge and notifications (Part 27, PLT-03): open tasks the user can act on (all studies) and their
// notifications (overdue tasks, finished exports). Refreshes every minute.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

type Notice = { id: string; kind: string; title: string; body: string | null; panel: string | null; created_at: string; read_at: string | null };
// Colours and type follow the public site design.
const C = { text: "#1F2B4D", textSec: "#4A5370", textMuted: "#5F6784", border: "#DDE0E8", bg: "#FFFFFF", bgSec: "#EEF0F5", orange: "#F1590F", red: "#D6323B", redLight: "#FDECEC" };
const iconBtn: React.CSSProperties = { position: "relative", display: "flex", alignItems: "center", gap: "6px", height: "34px", boxSizing: "border-box", fontSize: "13.5px", fontWeight: 600, color: "#1F2B4D", background: "#FFFFFF",
  border: "1.5px solid #DDE0E8", borderRadius: "999px", padding: "0 14px", cursor: "pointer", fontFamily: "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif", whiteSpace: "nowrap" };
const dot = (n: number, bg: string): React.CSSProperties => ({ fontSize: "10.5px", fontWeight: 700, minWidth: "16px", padding: "0 5px", borderRadius: "999px", background: n ? bg : C.bgSec, color: n ? "#fff" : C.textMuted, textAlign: "center" });

// showTasks is false at platform level (Studies, Administration): tasks belong to the study workspace.
export default function HeaderNotices({ onOpenPanel, showTasks = true }: { onOpenPanel: (panel: string) => void; showTasks?: boolean }) {
  const [tasks, setTasks] = useState<{ open: number; overdue: number } | null>(null);
  const [notices, setNotices] = useState<{ data: Notice[]; unread: number } | null>(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(() => {
    apiFetch<{ open: number; overdue: number }>("/me/tasks-count").then(setTasks).catch(() => undefined);
    apiFetch<{ data: Notice[]; unread: number }>("/me/notifications").then(setNotices).catch(() => undefined);
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);

  async function openNotice(n: Notice) {
    if (!n.read_at) await apiFetch("/me/notifications", { method: "POST", body: JSON.stringify({ ids: [n.id] }) }).catch(() => undefined);
    setOpen(false); load();
    if (n.panel) onOpenPanel(n.panel);
  }
  async function readAll() {
    await apiFetch("/me/notifications", { method: "POST", body: JSON.stringify({ all: true }) }).catch(() => undefined);
    load();
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: "6px", position: "relative" }}>
      {showTasks && <button aria-label={`My tasks: ${tasks?.open ?? 0} open${tasks?.overdue ? `, ${tasks.overdue} overdue` : ""}`} onClick={() => onOpenPanel("tasks")} style={iconBtn}>
        <i className="ti ti-checklist" /> Tasks <span style={dot(tasks?.open ?? 0, tasks?.overdue ? C.red : C.orange)}>{tasks?.open ?? 0}</span>
      </button>}
      <button aria-label={`Notifications: ${notices?.unread ?? 0} unread`} aria-expanded={open} onClick={() => setOpen((o) => !o)} style={iconBtn}>
        <i className="ti ti-bell" /> <span style={dot(notices?.unread ?? 0, C.red)}>{notices?.unread ?? 0}</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" style={{ position: "absolute", top: "calc(100% + 8px)", right: 0, width: "340px", maxHeight: "420px", overflowY: "auto", background: C.bg,
          border: `0.5px solid ${C.border}`, borderRadius: "10px", boxShadow: "0 10px 30px rgba(0,0,0,0.12)", zIndex: 60 }}>
          <div style={{ display: "flex", alignItems: "center", padding: "8px 12px", borderBottom: `0.5px solid ${C.border}` }}>
            <span style={{ fontSize: "12px", fontWeight: 600, color: C.text, flex: 1 }}>Notifications</span>
            {!!notices?.unread && <button onClick={readAll} style={{ fontSize: "11px", color: C.orange, background: "transparent", border: "none", cursor: "pointer" }}>Mark all read</button>}
          </div>
          {!notices?.data.length && <div style={{ padding: "16px 12px", fontSize: "12px", color: C.textMuted }}>No notifications yet.</div>}
          {notices?.data.map((n) => (
            <button key={n.id} onClick={() => openNotice(n)} style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 12px", border: "none",
              borderBottom: `0.5px solid ${C.bgSec}`, background: n.read_at ? C.bg : "#FFF7ED", cursor: "pointer", fontFamily: "inherit" }}>
              <div style={{ fontSize: "12px", fontWeight: n.read_at ? 400 : 600, color: C.text }}>
                <i className={n.kind === "task_overdue" ? "ti ti-clock-exclamation" : n.kind === "export_failed" ? "ti ti-alert-triangle" : "ti ti-file-zip"} /> {n.title}
              </div>
              {n.body && <div style={{ fontSize: "11px", color: C.textSec }}>{n.body}</div>}
              <div style={{ fontSize: "10px", color: C.textMuted }}>{new Date(n.created_at).toLocaleString()}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
