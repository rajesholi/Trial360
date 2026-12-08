"use client";
// Admin portal → Sales → Website Chats: conversations visitors had with Trinity on the public homepage.
// Read with the admin's own session (platform-admin policy on site_chat_conversations / site_chat_messages); read-only.
import { useState } from "react";
import { P, card, fmtWhen, h1, td, th } from "./_kit/theme";

export type ChatMessage = { role: "user" | "assistant"; content: string; created_at: string };
export type ChatRow = {
  id: string; visitor_id: string; page: string; message_count: number; created_at: string; last_message_at: string;
  site_chat_messages: ChatMessage[];
};

const C = {
  visitorBg: P.navy, visitorText: "#fff", trinityBg: P.bgSec, trinityText: P.text,
};

/** Chats from the last 24 hours count as new in the sidebar badge. */
export const isRecentChat = (r: ChatRow) => Date.now() - new Date(r.last_message_at).getTime() < 86_400_000;

export function ChatsPanel({ rows, onRefresh }: { rows: ChatRow[]; onRefresh: () => void }) {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const q = search.trim().toLowerCase();
  const sorted = (r: ChatRow) => [...r.site_chat_messages].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const firstQuestion = (r: ChatRow) => sorted(r).find((m) => m.role === "user")?.content ?? "(no question saved)";
  const shown = rows.filter((r) => !q || r.site_chat_messages.some((m) => m.content.toLowerCase().includes(q)));
  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const visitors = new Set(rows.map((r) => r.visitor_id)).size;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
        <div>
          <h1 style={h1}>Website Chats ({rows.length})</h1>
          <p style={{ fontSize: "12.5px", color: P.textTert, marginTop: "2px" }}>
            Conversations with Trinity on the homepage · {visitors} visitor{visitors === 1 ? "" : "s"}. Visitors are shown by an anonymous number, never an IP address.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search what was said..."
            style={{ fontSize: "12.5px", border: `1px solid ${P.border}`, borderRadius: "12px", padding: "6px 10px", width: "220px" }} />
          <button onClick={onRefresh} title="Refresh" style={{ fontSize: "12.5px", padding: "6px 10px", border: `1px solid ${P.border}`, borderRadius: "12px", background: P.bg, cursor: "pointer" }}>
            <i className="ti ti-refresh" /> Refresh
          </button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: selected ? "minmax(0,1fr) minmax(0,1.15fr)" : "1fr", gap: "12px", alignItems: "start" }}>
        <div style={{ ...card, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13.5px" }}>
            <thead><tr style={{ borderBottom: `1px solid ${P.border}` }}>{["Visitor", "First question", "Messages", "Last message"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {shown.length === 0 ? (
                <tr><td colSpan={4} style={{ ...td, textAlign: "center", padding: "2rem", color: P.textTert }}>
                  {rows.length === 0 ? "No chats yet. They appear here as soon as a visitor asks Trinity a question on the homepage." : "No chats match this search."}
                </td></tr>
              ) : shown.map((r) => (
                <tr key={r.id} onClick={() => setSelectedId(r.id)} title="Open conversation"
                  style={{ borderBottom: `1px solid ${P.bgTert}`, cursor: "pointer", background: r.id === selectedId ? P.primaryLight : undefined }}>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    <div style={{ fontWeight: isRecentChat(r) ? 600 : 500, color: P.text }}>Visitor {r.visitor_id.slice(0, 6).toUpperCase()}</div>
                    <div style={{ fontSize: "12px", color: P.textTert }}>{r.page}</div>
                  </td>
                  <td style={{ ...td, maxWidth: "340px" }}>
                    <div style={{ color: P.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{firstQuestion(r)}</div>
                  </td>
                  <td style={td}>{r.message_count}</td>
                  <td style={{ ...td, color: P.textTert, whiteSpace: "nowrap" }}>{fmtWhen(r.last_message_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {selected && (
          <div style={{ ...card, padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: "14px", fontWeight: 600, color: P.text }}>Visitor {selected.visitor_id.slice(0, 6).toUpperCase()}</div>
                <div style={{ fontSize: "12.5px", color: P.textTert, marginTop: "2px" }}>
                  Started {fmtWhen(selected.created_at)} · {selected.message_count} message{selected.message_count === 1 ? "" : "s"} · on {selected.page}
                </div>
              </div>
              <button onClick={() => setSelectedId(null)} title="Close" style={{ border: "none", background: "none", cursor: "pointer", color: P.textTert, fontSize: "16px" }}>
                <i className="ti ti-x" />
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "560px", overflowY: "auto", paddingRight: "4px" }}>
              {sorted(selected).map((m, i) => {
                const visitor = m.role === "user";
                return (
                  <div key={i} style={{ alignSelf: visitor ? "flex-end" : "flex-start", maxWidth: "88%" }}>
                    <div style={{ fontSize: "11.5px", color: P.textTert, margin: visitor ? "0 6px 3px 0" : "0 0 3px 6px", textAlign: visitor ? "right" : "left" }}>
                      {visitor ? "Visitor" : "Trinity"} · {fmtWhen(m.created_at)}
                    </div>
                    <div style={{ background: visitor ? C.visitorBg : C.trinityBg, color: visitor ? C.visitorText : C.trinityText,
                      border: visitor ? "none" : `1px solid ${P.border}`, borderRadius: visitor ? "14px 14px 4px 14px" : "14px 14px 14px 4px",
                      padding: "9px 12px", fontSize: "13.5px", lineHeight: 1.55, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                      {m.content}
                    </div>
                  </div>
                );
              })}
            </div>
            {selected.visitor_id && rows.filter((r) => r.visitor_id === selected.visitor_id).length > 1 && (
              <p style={{ fontSize: "12.5px", color: P.textSec, margin: 0 }}>
                This visitor has {rows.filter((r) => r.visitor_id === selected.visitor_id).length} conversations in the list.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
