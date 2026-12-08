"use client";
// Part 43 F: the panels both platform-admin portals share. Each portal passes its own data and actions; the panels
// hold only their own view state (selection, confirmation, typed text). Every action returns an error message or
// null, and the panel shows it — nothing is treated as saved unless the server said so.
import { useState, type ReactNode } from "react";
import { BTN_BG, FONT, FONTS_CSS, NAVY_BG, P, SHADOW, WARM_BG, card, fmtDate, fmtWhen, h1, priorityColor, smallBtn, statusBg, statusColor, td, th } from "./theme";

export type Reply = { id: string; author_email: string; is_staff: boolean; body: string; created_at: string };
export type Ticket = {
  id: string; title: string | null; description: string | null; priority: string | null; status: string | null;
  created_by_email: string | null; created_at: string; org_name?: string | null; earlier_replies?: string | null; replies?: Reply[];
};
export type UserRow = {
  user_id: string; email: string | null; full_name: string | null; role: string | null; org_id: string | null;
  org_name: string | null; is_active: boolean | null; created_at: string; last_sign_in_at: string | null;
};
export type TokenRow = {
  id: string; token: string; email: string | null; created_at: string; expires_at: string;
  used_at: string | null; used?: boolean | null; revoked_at: string | null; revoked_by: string | null;
  org_name?: string | null; site_name?: string | null;
};
export type DemoRow = {
  id: string; status: string; notes: string | null; created_at: string; email: string | null; message: string | null;
  selected_date: string | null; selected_time: string | null; [key: string]: unknown;
};
type Action = Promise<string | null>; // null = done; otherwise the message to show

export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const [copyError, setCopyError] = useState("");
  async function copy(key: string, text: string) {
    setCopyError("");
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000); }
    catch { setCopyError("Could not copy. Select the link and copy it by hand."); }
  }
  return { copied, copyError, copy };
}

// ---------- Login and layout ----------

export function LoginScreen(props: {
  brand: ReactNode; email: string; setEmail: (v: string) => void; password: string; setPassword: (v: string) => void;
  error: string; busy: boolean; onSignIn: () => void; backHref: string; backLabel: string;
}) {
  const enter = (e: React.KeyboardEvent) => { if (e.key === "Enter") props.onSignIn(); };
  return (
    <AuthFrame>
      <div style={{ textAlign: "center", marginBottom: "26px" }}>
        {props.brand}
        <div style={{ fontSize: "15px", color: P.textSec, marginTop: "8px", fontWeight: 500 }}>Admin Portal</div>
        <div style={{ fontSize: "11.5px", fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", color: P.textTert, marginTop: "10px", padding: "4px 12px", background: "rgba(31,43,77,.06)", borderRadius: "999px", display: "inline-block" }}>Internal use only</div>
      </div>
      <div style={{ marginBottom: "14px" }}>
        <label style={authLabel}>Email</label>
        <input value={props.email} onChange={(e) => props.setEmail(e.target.value)} type="email" placeholder="admin@trial360os.com" style={authInput} onKeyDown={enter} />
      </div>
      <div style={{ marginBottom: "20px" }}>
        <label style={authLabel}>Password</label>
        <input value={props.password} onChange={(e) => props.setPassword(e.target.value)} type="password" placeholder="••••••••" style={authInput} onKeyDown={enter} />
      </div>
      {props.error && <div role="alert" style={{ fontSize: "13px", marginBottom: "14px", padding: "10px 14px", borderRadius: "12px", background: P.dangerLight, color: P.danger }}>{props.error}</div>}
      <button onClick={props.onSignIn} disabled={props.busy} style={{ ...authButton(!props.busy) }}>{props.busy ? "Signing in..." : "Sign in to Admin Portal"}</button>
      <div style={{ textAlign: "center", marginTop: "18px", fontSize: "14px" }}>
        <a href={props.backHref} style={{ color: P.primary, textDecoration: "none", fontWeight: 600 }}>← {props.backLabel}</a>
      </div>
    </AuthFrame>
  );
}

// Sign-in and two-factor screens share this frame: warm site background, glass card, site font.
export const authLabel = { fontSize: "13px", fontWeight: 600, color: P.text, display: "block", marginBottom: "6px" };
export const authInput = { width: "100%", boxSizing: "border-box" as const, fontSize: "15px", fontFamily: FONT, padding: "12px 16px", border: `1px solid ${P.borderSec}`, borderRadius: "12px", outline: "none", background: "rgba(255,255,255,.9)", color: P.text };
export const authButton = (enabled: boolean) => ({ width: "100%", height: "50px", background: BTN_BG, color: "#fff", border: "none", borderRadius: "999px", fontSize: "16px", fontWeight: 600, fontFamily: FONT,
  cursor: enabled ? "pointer" : "not-allowed", opacity: enabled ? 1 : 0.6, boxShadow: "0 10px 22px -12px rgba(201,71,10,.8)" });

export function AuthFrame({ children, width = 420 }: { children: ReactNode; width?: number }) {
  return (
    <div style={{ minHeight: "100vh", background: WARM_BG, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px", boxSizing: "border-box", fontFamily: FONT, color: P.text }}>
      <link rel="stylesheet" href={FONTS_CSS} />
      <div style={{ width: `min(${width}px, 100%)`, boxSizing: "border-box", padding: "36px 34px 30px", borderRadius: "24px",
        background: "linear-gradient(150deg, rgba(255,255,255,.88) 0%, rgba(255,255,255,.66) 50%, rgba(255,255,255,.8) 100%)",
        backdropFilter: "blur(16px) saturate(1.6)", WebkitBackdropFilter: "blur(16px) saturate(1.6)",
        boxShadow: "inset 0 0 0 1px rgba(31,43,77,.08), inset 0 2px 1px -1px #fff, 0 30px 60px -30px rgba(31,43,77,.45), 0 8px 18px -10px rgba(31,43,77,.14)" }}>
        {children}
      </div>
    </div>
  );
}

export type NavSection = { title: string; items: { id: string; label: string; icon: string; badge?: number }[] };

export function AdminShell(props: {
  brand: ReactNode; sections: NavSection[]; panel: string; setPanel: (p: string) => void; adminEmail: string; onSignOut: () => void;
  loading: boolean; dataError: string; onRetry: () => void; actionError: string; onDismiss: () => void; children: ReactNode;
}) {
  const banner = (text: string, button: string, onClick: () => void) => (
    <div role="alert" style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "13px", marginBottom: "14px", padding: "10px 14px", borderRadius: "12px", background: P.dangerLight, color: P.danger }}>
      <span style={{ flex: 1 }}>{text}</span>
      <button onClick={onClick} style={smallBtn(P.bg, P.danger, `1px solid ${P.danger}`)}>{button}</button>
    </div>
  );
  return (
    <div style={{ display: "flex", height: "100vh", fontFamily: FONT, color: P.text, background: P.page }}>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <link rel="stylesheet" href={FONTS_CSS} />
      <aside style={{ width: "236px", background: NAVY_BG, display: "flex", flexDirection: "column", flexShrink: 0, padding: "0 12px 12px", boxShadow: "inset -1px 0 0 rgba(255,255,255,.06)" }}>
        <div style={{ padding: "20px 10px 10px" }}>
          {props.brand}
          <div style={{ fontSize: "11.5px", fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "#9AA6C4", marginTop: "6px" }}>Admin Portal</div>
        </div>
        <nav style={{ display: "flex", flexDirection: "column", gap: "2px", flex: 1, minHeight: 0, overflowY: "auto", scrollbarWidth: "none", msOverflowStyle: "none" }}>
          {props.sections.map((s) => (
            <div key={s.title} style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <p style={{ fontSize: "11px", fontWeight: 700, color: "#7F8BAA", padding: "12px 10px 4px", textTransform: "uppercase", letterSpacing: ".07em", margin: 0 }}>{s.title}</p>
              {s.items.map((it) => {
                const on = props.panel === it.id;
                return (
                  <button key={it.id} onClick={() => props.setPanel(it.id)} aria-current={on ? "page" : undefined}
                    style={{ display: "flex", alignItems: "center", gap: "10px", padding: "8px 12px", borderRadius: "12px", border: "none", cursor: "pointer", width: "100%", textAlign: "left", fontSize: "14px", fontFamily: FONT,
                      background: on ? "rgba(241,89,15,.18)" : "transparent", color: on ? "#FFB27F" : "#C9D1E6", fontWeight: on ? 700 : 500,
                      boxShadow: on ? "inset 0 0 0 1px rgba(241,89,15,.35)" : "none" }}>
                    <i className={`ti ${it.icon}`} style={{ fontSize: "18px", color: on ? "#FF9142" : "#8E9BBE" }} />
                    {it.label}
                    {it.badge ? <span style={{ marginLeft: "auto", fontSize: "11px", padding: "1px 8px", borderRadius: "999px", background: P.brand, color: "#fff", fontWeight: 700 }}>{it.badge}</span> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div style={{ borderTop: "1px solid rgba(255,255,255,.12)", paddingTop: "10px", marginTop: "8px" }}>
          <div style={{ fontSize: "12.5px", color: "#C9D1E6", padding: "6px 10px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{props.adminEmail}</div>
          <button onClick={props.onSignOut} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: 600, fontFamily: FONT, color: "#FFB27F", background: "transparent", border: "none", cursor: "pointer", padding: "6px 10px", textAlign: "left", width: "100%" }}><i className="ti ti-logout" style={{ fontSize: "16px" }} />Sign out</button>
        </div>
      </aside>
      <main style={{ flex: 1, overflowY: "auto", padding: "28px 32px", background: "radial-gradient(600px 360px at 100% 0%, rgba(253,228,208,.55), transparent 70%), radial-gradient(520px 340px at 0% 100%, rgba(124,140,232,.10), transparent 70%)" }}>
        {props.loading && <div role="status" style={{ fontSize: "13px", marginBottom: "12px", color: P.textTert }}>Loading client data…</div>}
        {props.dataError && banner(props.dataError, "Try again", props.onRetry)}
        {props.actionError && banner(props.actionError, "Dismiss", props.onDismiss)}
        {props.children}
      </main>
    </div>
  );
}

export function StatCards({ items }: { items: { value: number | string; label: string; color: string; bg: string; icon: string }[] }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fit,minmax(170px,1fr))`, gap: "16px" }}>
      {items.map((m) => (
        <div key={m.label} style={{ background: P.bg, border: `1px solid ${P.border}`, borderRadius: "18px", padding: "18px 20px", boxShadow: SHADOW }}>
          <div style={{ width: "40px", height: "40px", borderRadius: "12px", background: m.bg, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "12px" }}>
            <i className={`ti ${m.icon}`} style={{ fontSize: "20px", color: m.color }} />
          </div>
          <div style={{ fontSize: "32px", fontWeight: 760, color: P.text, letterSpacing: "-0.03em", lineHeight: 1.1 }}>{m.value}</div>
          <div style={{ fontSize: "13px", color: P.textTert, marginTop: "4px", fontWeight: 500 }}>{m.label}</div>
        </div>
      ))}
    </div>
  );
}

export function OpenTicketsCard({ tickets, onOpen }: { tickets: Ticket[]; onOpen: (t: Ticket) => void }) {
  const open = tickets.filter((t) => t.status === "Open").slice(0, 5);
  return (
    <div style={{ ...card, padding: "16px" }}>
      <h2 style={{ fontSize: "16px", fontWeight: 700, margin: "0 0 14px" }}>Open Support Tickets</h2>
      {open.map((t) => (
        <div key={t.id} onClick={() => onOpen(t)} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "8px 0", borderBottom: `1px solid ${P.bgTert}`, cursor: "pointer" }}>
          <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: priorityColor(t.priority), flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: "13.5px", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</div>
            <div style={{ fontSize: "12px", color: P.textTert }}>{t.org_name ? `${t.org_name} · ` : ""}{t.created_by_email}</div>
          </div>
          <span style={{ fontSize: "12px", padding: "2px 8px", borderRadius: "999px", background: statusBg(t.status), color: statusColor(t.status) }}>{t.status}</span>
        </div>
      ))}
      {open.length === 0 && <div style={{ fontSize: "13.5px", color: P.success }}>No open tickets.</div>}
    </div>
  );
}

// ---------- Tickets ----------

export function TicketsPanel(props: {
  tickets: Ticket[]; selectedId: string | null; onSelect: (id: string | null) => void; onRefresh: () => void;
  onStatus: (id: string, status: string) => Action; onReply: (id: string, body: string) => Action;
  supportLabel: string; textRepliesLabel: string; audience: string;
}) {
  const [filter, setFilter] = useState("All");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shown = filter === "All" ? props.tickets : props.tickets.filter((t) => t.status === filter);
  const sel = props.tickets.find((t) => t.id === props.selectedId) ?? null;
  const run = async (fn: () => Action, after?: () => void) => {
    setBusy(true); setError("");
    const msg = await fn();
    setBusy(false);
    if (msg) setError(msg); else after?.();
  };
  return (
    <div style={{ display: "flex", gap: "12px", height: "calc(100vh - 80px)" }}>
      <div style={{ width: "360px", flexShrink: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h1 style={h1}>Support Tickets</h1>
          <button onClick={props.onRefresh} style={{ fontSize: "12.5px", padding: "4px 10px", border: `1px solid ${P.border}`, borderRadius: "999px", background: P.bg, cursor: "pointer" }}>Refresh</button>
        </div>
        <div style={{ display: "flex", gap: "4px" }}>
          {["All", "Open", "In progress", "Resolved"].map((f) => (
            <button key={f} onClick={() => setFilter(f)} style={{ fontSize: "12px", padding: "4px 10px", borderRadius: "999px", border: `1px solid ${filter === f ? P.primary : P.border}`, background: filter === f ? P.primaryLight : "transparent", color: filter === f ? P.primary : P.textSec, cursor: "pointer" }}>{f}</button>
          ))}
        </div>
        <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px" }}>
          {shown.map((t) => (
            <div key={t.id} onClick={() => { props.onSelect(t.id); setError(""); }} style={{ background: P.bg, border: `1px solid ${props.selectedId === t.id ? P.primary : P.border}`, borderRadius: "14px", padding: "12px", cursor: "pointer" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px" }}>
                <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: priorityColor(t.priority), flexShrink: 0 }} />
                <span style={{ fontSize: "13.5px", fontWeight: 500, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</span>
                <span style={{ fontSize: "12px", padding: "2px 7px", borderRadius: "999px", background: statusBg(t.status), color: statusColor(t.status), flexShrink: 0 }}>{t.status}</span>
              </div>
              <div style={{ fontSize: "12px", color: P.textTert }}>{t.org_name ? `${t.org_name} · ` : ""}{t.created_by_email} · {fmtDate(t.created_at)}</div>
            </div>
          ))}
          {shown.length === 0 && <div style={{ textAlign: "center", padding: "2rem", fontSize: "13.5px", color: P.textTert }}>No tickets.</div>}
        </div>
      </div>
      {sel ? (
        <div style={{ flex: 1, ...card, display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "14px 18px", borderBottom: `1px solid ${P.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
            <div>
              <div style={{ fontSize: "17px", fontWeight: 700 }}>{sel.title}</div>
              <div style={{ fontSize: "12px", color: P.textTert, marginTop: "2px" }}>{sel.org_name ? `${sel.org_name} · ` : ""}{sel.created_by_email} · {fmtWhen(sel.created_at)}</div>
            </div>
            <div style={{ display: "flex", gap: "6px" }}>
              {["Open", "In progress", "Resolved"].map((s) => (
                <button key={s} disabled={busy || sel.status === s} onClick={() => run(() => props.onStatus(sel.id, s))} style={{ fontSize: "12px", padding: "4px 10px", borderRadius: "999px", border: `1px solid ${sel.status === s ? P.primary : P.border}`, background: sel.status === s ? P.primaryLight : "transparent", color: sel.status === s ? P.primary : P.textSec, cursor: busy ? "not-allowed" : "pointer" }}>{s}</button>
              ))}
            </div>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: "16px 18px", display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ background: P.bgSec, borderRadius: "12px", padding: "12px 14px" }}>
              <div style={{ fontSize: "12px", fontWeight: 600, color: P.textTert, marginBottom: "4px", textTransform: "uppercase", letterSpacing: ".05em" }}>Description</div>
              <div style={{ fontSize: "13.5px", color: P.textSec, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{sel.description}</div>
            </div>
            {sel.earlier_replies && (
              <div>
                <div style={{ fontSize: "12px", fontWeight: 600, color: P.textTert, marginBottom: "8px", textTransform: "uppercase", letterSpacing: ".05em" }}>{props.textRepliesLabel}</div>
                {sel.earlier_replies.split("\n").map((r, i) => {
                  const staff = r.includes(`(${props.supportLabel})`);
                  return <div key={i} style={{ background: staff ? P.primaryLight : P.bgSec, borderRadius: "12px", padding: "8px 12px", marginBottom: "6px", fontSize: "12.5px", color: P.textSec, lineHeight: 1.55, borderLeft: staff ? `3px solid ${P.primary}` : "none" }}>{r}</div>;
                })}
              </div>
            )}
            {(sel.replies ?? []).length > 0 && (
              <div>
                <div style={{ fontSize: "12px", fontWeight: 600, color: P.textTert, marginBottom: "8px", textTransform: "uppercase", letterSpacing: ".05em" }}>Conversation</div>
                {(sel.replies ?? []).map((r) => (
                  <div key={r.id} style={{ background: r.is_staff ? P.primaryLight : P.bgSec, borderRadius: "12px", padding: "8px 12px", marginBottom: "6px", fontSize: "12.5px", color: P.textSec, lineHeight: 1.55, borderLeft: r.is_staff ? `3px solid ${P.primary}` : "none" }}>
                    <div style={{ fontSize: "12px", color: P.textTert, marginBottom: "2px" }}>{r.author_email}{r.is_staff ? ` (${props.supportLabel})` : ""} · {fmtWhen(r.created_at)}</div>
                    <div style={{ whiteSpace: "pre-wrap" }}>{r.body}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div style={{ padding: "14px 18px", borderTop: `1px solid ${P.border}` }}>
            {error && <div role="alert" style={{ fontSize: "12.5px", marginBottom: "8px", padding: "6px 10px", borderRadius: "999px", background: P.dangerLight, color: P.danger }}>{error}</div>}
            <textarea value={reply} onChange={(e) => setReply(e.target.value)} placeholder={`Type your reply to the ${props.audience}...`} rows={3} maxLength={5000} style={{ width: "100%", fontSize: "13.5px", border: `1px solid ${P.border}`, borderRadius: "12px", padding: "8px 10px", resize: "vertical", fontFamily: "inherit", marginBottom: "8px" }} />
            <div style={{ fontSize: "12px", color: P.textTert, marginBottom: "8px" }}><strong>What happens next:</strong> the {props.audience} sees your reply as {props.supportLabel}, and an Open ticket moves to In progress.</div>
            <button onClick={() => run(() => props.onReply(sel.id, reply.trim()), () => setReply(""))} disabled={!reply.trim() || busy} style={{ fontSize: "13.5px", padding: "7px 16px", background: BTN_BG, color: "#fff", border: "none", borderRadius: "12px", cursor: "pointer", opacity: reply.trim() && !busy ? 1 : 0.4 }}>{busy ? "Sending…" : "Send Reply"}</button>
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: P.textTert, fontSize: "13.5px" }}>Select a ticket to view details</div>
      )}
    </div>
  );
}

// ---------- Users ----------

export function UsersPanel(props: { users: UserRow[]; orgColumn: string; onDeactivate: (u: UserRow, reason: string) => Action }) {
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ok = reason.trim().length >= 3 && !busy;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <h1 style={h1}>All Users ({props.users.length})</h1>
      {error && <div role="alert" style={{ fontSize: "13.5px", padding: "8px 12px", borderRadius: "12px", background: P.dangerLight, color: P.danger }}>{error}</div>}
      <div style={{ ...card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13.5px" }}>
          <thead><tr style={{ borderBottom: `1px solid ${P.border}` }}>{["Name", "Email", "Role", props.orgColumn, "Status", "Joined", "Last sign-in", "Action"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {props.users.length === 0 ? <tr><td colSpan={8} style={{ ...td, textAlign: "center", padding: "2rem", color: P.textTert }}>No users yet.</td></tr>
              : props.users.map((u) => {
                const key = `${u.user_id}:${u.org_id}`;
                return (
                  <tr key={key} style={{ borderBottom: `1px solid ${P.bgTert}` }}>
                    <td style={{ ...td, fontWeight: 500, color: P.text }}>{u.full_name || "-"}</td>
                    <td style={td}>{u.email}</td>
                    <td style={td}><span style={{ fontSize: "12px", padding: "2px 8px", borderRadius: "999px", background: P.primaryLight, color: P.primary }}>{u.role}</span></td>
                    <td style={td}>{u.org_name || "-"}</td>
                    <td style={td}><span style={{ fontSize: "12px", padding: "2px 8px", borderRadius: "999px", background: u.is_active ? P.successLight : P.bgTert, color: u.is_active ? P.successDark : P.textTert }}>{u.is_active ? "Active" : "Inactive"}</span></td>
                    <td style={{ ...td, color: P.textTert }}>{fmtDate(u.created_at)}</td>
                    <td style={{ ...td, color: P.textTert }}>{u.last_sign_in_at ? fmtWhen(u.last_sign_in_at) : "Never"}</td>
                    <td style={td}>
                      {u.is_active && u.org_id && (confirmKey === key ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxWidth: "280px", fontSize: "12px" }}>
                          <span><strong>What happens next:</strong> {u.email || "this user"} loses access to {u.org_name || "their organisation"}. Their login and history are kept, and your reason is recorded.</span>
                          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required, at least 3 characters)" maxLength={2000} style={{ fontSize: "12.5px", padding: "5px 8px", border: `1px solid ${P.border}`, borderRadius: "10px" }} />
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button disabled={!ok} onClick={async () => {
                              setBusy(true); setError("");
                              const msg = await props.onDeactivate(u, reason.trim());
                              setBusy(false);
                              if (msg) setError(msg); else { setConfirmKey(null); setReason(""); }
                            }} style={{ ...smallBtn(P.danger, "#fff"), opacity: ok ? 1 : 0.5, cursor: ok ? "pointer" : "not-allowed" }}>{busy ? "Deactivating…" : "Deactivate"}</button>
                            <button disabled={busy} onClick={() => { setConfirmKey(null); setReason(""); }} style={smallBtn(P.bg, P.textSec, `1px solid ${P.border}`)}>Cancel</button>
                          </div>
                        </div>
                      ) : <button onClick={() => { setConfirmKey(key); setReason(""); setError(""); }} style={smallBtn(P.dangerLight, P.danger, "1px solid #FECACA")}>Deactivate</button>)}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Sign-up links ----------

export function SignupPanel(props: {
  nameLabel: string; namePlaceholder: string; emailRequired: boolean; emailPlaceholder: string; emailHint: string; howItWorks: string;
  onGenerate: (name: string, email: string) => Promise<{ url?: string; error?: string }>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const { copied, copyError, copy } = useCopy();
  const ready = name.trim() && (!props.emailRequired || email.trim()) && !busy;
  const input = { width: "100%", fontSize: "13.5px", padding: "9px 12px", border: `1px solid ${P.border}`, borderRadius: "12px", outline: "none" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px", maxWidth: "560px" }}>
      <h1 style={h1}>Generate Signup Link</h1>
      <div style={{ ...card, padding: "20px" }}>
        <div style={{ marginBottom: "12px" }}>
          <label style={{ fontSize: "12.5px", fontWeight: 600, color: P.textSec, display: "block", marginBottom: "4px" }}>{props.nameLabel} <span style={{ color: P.danger }}>*</span></label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={props.namePlaceholder} style={input} />
        </div>
        <div style={{ marginBottom: "16px" }}>
          <label style={{ fontSize: "12.5px", fontWeight: 600, color: P.textSec, display: "block", marginBottom: "4px" }}>Email {props.emailRequired ? <span style={{ color: P.danger }}>*</span> : "(optional)"}</label>
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder={props.emailPlaceholder} style={input} />
          <div style={{ fontSize: "12px", color: P.textTert, marginTop: "4px" }}>{props.emailHint}</div>
        </div>
        {error && <div role="alert" style={{ fontSize: "12.5px", marginBottom: "12px", padding: "8px 12px", borderRadius: "12px", background: P.dangerLight, color: P.danger }}>{error}</div>}
        <button disabled={!ready} onClick={async () => {
          setBusy(true); setError(""); setLink("");
          const r = await props.onGenerate(name.trim(), email.trim());
          setBusy(false);
          if (r.url) setLink(r.url); else setError(r.error ?? "The link could not be generated.");
        }} style={{ fontSize: "13.5px", padding: "10px 20px", background: BTN_BG, color: "#fff", border: "none", borderRadius: "12px", cursor: "pointer", opacity: ready ? 1 : 0.5, fontWeight: 600 }}>{busy ? "Generating..." : "Generate Signup Link"}</button>
      </div>
      {link && (
        <div style={{ background: P.successLight, border: "1px solid #A7F3D0", borderRadius: "12px", padding: "16px" }}>
          <div style={{ fontSize: "13.5px", fontWeight: 600, color: P.success, marginBottom: "8px" }}>Signup link generated. Valid for 7 days</div>
          <div style={{ fontSize: "12.5px", color: P.textSec, background: P.bg, borderRadius: "12px", padding: "10px 12px", wordBreak: "break-all", marginBottom: "10px", border: `1px solid ${P.border}` }}>{link}</div>
          <button onClick={() => copy("generated", link)} style={{ fontSize: "12.5px", padding: "6px 14px", background: P.success, color: "#fff", border: "none", borderRadius: "999px", cursor: "pointer" }}>{copied === "generated" ? "Copied" : "Copy Link"}</button>
          {copyError && <div role="alert" style={{ fontSize: "12.5px", marginTop: "6px", color: P.danger }}>{copyError}</div>}
        </div>
      )}
      <div style={{ background: P.blueLight, border: "1px solid #BFDBFE", borderRadius: "14px", padding: "12px 14px", fontSize: "12.5px", color: "#1E40AF" }}><strong>How it works:</strong> {props.howItWorks}</div>
    </div>
  );
}

export function TokensPanel(props: {
  tokens: TokenRow[]; nameColumn: string; nameOf: (t: TokenRow) => string | null | undefined; linkPath: string;
  onRevoke: (id: string) => Action; onNew: () => void;
}) {
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const { copied, copyError, copy } = useCopy();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h1 style={h1}>Signup Token History</h1>
        <button onClick={props.onNew} style={{ fontSize: "12.5px", padding: "6px 14px", background: BTN_BG, color: "#fff", border: "none", borderRadius: "12px", cursor: "pointer" }}>+ New Token</button>
      </div>
      {msg && <div role={msg.ok ? "status" : "alert"} style={{ fontSize: "13.5px", padding: "8px 12px", borderRadius: "12px", background: msg.ok ? P.successLight : P.dangerLight, color: msg.ok ? P.successDark : P.danger }}>{msg.text}</div>}
      {copyError && <div role="alert" style={{ fontSize: "13.5px", padding: "8px 12px", borderRadius: "12px", background: P.dangerLight, color: P.danger }}>{copyError}</div>}
      <div style={{ ...card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13.5px" }}>
          <thead><tr style={{ borderBottom: `1px solid ${P.border}` }}>{[props.nameColumn, "Email", "Created", "Expires", "Status", "Action"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {props.tokens.length === 0 ? <tr><td colSpan={6} style={{ ...td, textAlign: "center", padding: "2rem", color: P.textTert }}>No tokens yet.</td></tr>
              : props.tokens.map((t) => {
                const revoked = !!t.revoked_at;
                const used = !revoked && (!!t.used || !!t.used_at);
                const expired = !revoked && !used && new Date(t.expires_at) < new Date();
                const active = !revoked && !used && !expired;
                const s = revoked ? { l: "Revoked", bg: P.bgTert, fg: P.textSec } : used ? { l: "Used", bg: P.successLight, fg: P.successDark } : expired ? { l: "Expired", bg: P.dangerLight, fg: "#991B1B" } : { l: "Active", bg: P.blueLight, fg: P.blueDark };
                return (
                  <tr key={t.id} style={{ borderBottom: `1px solid ${P.bgTert}` }}>
                    <td style={{ ...td, fontWeight: 500, color: P.text }}>{props.nameOf(t) || "-"}</td>
                    <td style={td}>{t.email || "-"}</td>
                    <td style={{ ...td, color: P.textTert }}>{fmtDate(t.created_at)}</td>
                    <td style={{ ...td, color: P.textTert }}>{fmtDate(t.expires_at)}</td>
                    <td style={td}><span title={revoked ? `Revoked ${fmtWhen(t.revoked_at)} by ${t.revoked_by ?? "-"}` : undefined} style={{ fontSize: "12px", padding: "2px 8px", borderRadius: "999px", background: s.bg, color: s.fg }}>{s.l}</span></td>
                    <td style={td}>
                      {active && revokeId === t.id ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxWidth: "260px" }}>
                          <div style={{ fontSize: "12px" }}><strong>What happens next:</strong> this link stops working at once. {t.email || "The invitee"} will need a new link.</div>
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button disabled={busy} onClick={async () => {
                              setBusy(true); setMsg(null);
                              const err = await props.onRevoke(t.id);
                              setBusy(false); setRevokeId(null);
                              setMsg(err ? { text: err, ok: false } : { text: "Link revoked. It no longer works.", ok: true });
                            }} style={{ ...smallBtn(P.danger, "#fff"), opacity: busy ? 0.6 : 1 }}>{busy ? "Revoking…" : "Revoke link"}</button>
                            <button disabled={busy} onClick={() => setRevokeId(null)} style={smallBtn(P.bg, P.textSec, `1px solid ${P.border}`)}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: "flex", gap: "6px" }}>
                          {active && <button onClick={() => copy(t.id, `${window.location.origin}${props.linkPath}?token=${t.token}`)} style={smallBtn(P.blueLight, P.blue, "1px solid #BFDBFE")}>{copied === t.id ? "Copied" : "Copy Link"}</button>}
                          {active && <button onClick={() => { setRevokeId(t.id); setMsg(null); }} style={smallBtn(P.dangerLight, P.danger, "1px solid #FECACA")}>Revoke</button>}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Demo requests ----------

export function DemosPanel(props: {
  demos: DemoRow[]; onRefresh: () => void; nameOf: (d: DemoRow) => string; placeOf: (d: DemoRow) => string;
  details: (d: DemoRow) => [string, unknown][];
  onStatus: (id: string, status: string, notes?: string) => Action;
  onConvert: (d: DemoRow) => Promise<{ url?: string; error?: string }>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { copied, copyError, copy } = useCopy();
  const sel = props.demos.find((d) => d.id === selectedId) ?? null;
  const badge = (s: string) => ({ background: s === "Pending" ? "#FFF7ED" : s === "Confirmed" || s === "Converted" ? P.successLight : P.bgTert, color: s === "Pending" ? "#C2410C" : s === "Confirmed" || s === "Converted" ? P.successDark : P.textTert });
  const run = async (fn: () => Action) => { setBusy(true); setError(""); const m = await fn(); setBusy(false); if (m) setError(m); };
  return (
    <div style={{ display: "flex", gap: "12px", height: "calc(100vh - 80px)" }}>
      <div style={{ width: "380px", flexShrink: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h1 style={h1}>Demo Requests ({props.demos.length})</h1>
          <button onClick={props.onRefresh} style={{ fontSize: "12.5px", padding: "4px 10px", border: `1px solid ${P.border}`, borderRadius: "999px", background: P.bg, cursor: "pointer" }}>Refresh</button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px" }}>
          {props.demos.length === 0 ? <div style={{ textAlign: "center", padding: "2rem", fontSize: "13.5px", color: P.textTert }}>No demo requests yet.</div>
            : props.demos.map((d) => (
              <div key={d.id} onClick={() => { setSelectedId(d.id); setNotes(d.notes || ""); setError(""); }} style={{ background: P.bg, border: `1px solid ${selectedId === d.id ? P.primary : P.border}`, borderRadius: "14px", padding: "12px", cursor: "pointer" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px" }}>
                  <span style={{ fontSize: "13.5px", fontWeight: 500, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{props.nameOf(d) || "Unknown"}</span>
                  <span style={{ fontSize: "12px", padding: "2px 8px", borderRadius: "999px", fontWeight: 500, ...badge(d.status) }}>{d.status}</span>
                </div>
                <div style={{ fontSize: "12.5px", color: P.textTert }}>{props.placeOf(d)}</div>
                <div style={{ fontSize: "12px", color: P.primary, marginTop: "3px", fontWeight: 500 }}>{d.selected_date} at {d.selected_time}</div>
                <div style={{ fontSize: "12px", color: P.textMuted, marginTop: "2px" }}>{fmtDate(d.created_at)}</div>
              </div>
            ))}
        </div>
      </div>
      {sel ? (
        <div style={{ flex: 1, ...card, display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "14px 18px", borderBottom: `1px solid ${P.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
            <div>
              <div style={{ fontSize: "17px", fontWeight: 700 }}>{props.nameOf(sel)}</div>
              <div style={{ fontSize: "12px", color: P.textTert, marginTop: "2px" }}>{sel.email} · {props.placeOf(sel)}</div>
            </div>
            <div style={{ display: "flex", gap: "6px" }}>
              {["Pending", "Confirmed", "Completed", "Cancelled"].map((s) => (
                <button key={s} disabled={busy || sel.status === s} onClick={() => run(() => props.onStatus(sel.id, s))} style={{ fontSize: "12px", padding: "4px 10px", borderRadius: "999px", border: `1px solid ${sel.status === s ? P.primary : P.border}`, background: sel.status === s ? "#FFF7ED" : "transparent", color: sel.status === s ? P.primary : P.textSec, cursor: busy ? "not-allowed" : "pointer" }}>{s}</button>
              ))}
            </div>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: "16px 18px", display: "flex", flexDirection: "column", gap: "12px" }}>
            {(error || copyError) && <div role="alert" style={{ fontSize: "12.5px", padding: "8px 12px", borderRadius: "12px", background: P.dangerLight, color: P.danger }}>{error || copyError}</div>}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              {[...props.details(sel), ["Submitted", fmtWhen(sel.created_at)] as [string, unknown]].map(([label, value]) => (
                <div key={label} style={{ background: P.bgSec, borderRadius: "12px", padding: "10px 12px" }}>
                  <div style={{ fontSize: "12px", color: P.textMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: "3px" }}>{label}</div>
                  <div style={{ fontSize: "13.5px", color: P.text, fontWeight: 500 }}>{value ? String(value) : "-"}</div>
                </div>
              ))}
            </div>
            {sel.message && (
              <div style={{ background: P.bgSec, borderRadius: "12px", padding: "12px 14px" }}>
                <div style={{ fontSize: "12px", color: P.textMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: "6px" }}>Their message</div>
                <div style={{ fontSize: "13.5px", color: P.textSec, lineHeight: 1.6 }}>{sel.message}</div>
              </div>
            )}
            <div>
              <label style={{ fontSize: "12px", fontWeight: 600, color: P.textMuted, display: "block", marginBottom: "5px", textTransform: "uppercase", letterSpacing: ".05em" }}>Internal Notes</label>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Add internal notes..." rows={3} maxLength={5000} style={{ width: "100%", fontSize: "13.5px", border: `1px solid ${P.border}`, borderRadius: "12px", padding: "8px 10px", resize: "vertical", fontFamily: "inherit" }} />
              <button disabled={busy} onClick={() => run(() => props.onStatus(sel.id, sel.status, notes))} style={{ marginTop: "6px", fontSize: "12.5px", padding: "6px 14px", background: BTN_BG, color: "#fff", border: "none", borderRadius: "12px", cursor: "pointer", opacity: busy ? 0.5 : 1 }}>Save Notes</button>
            </div>
            <div style={{ borderTop: `1px solid ${P.border}`, paddingTop: "12px" }}>
              <div style={{ fontSize: "12.5px", fontWeight: 600, color: P.textSec, marginBottom: "4px" }}>Convert to Client</div>
              <div style={{ fontSize: "12px", color: P.textTert, marginBottom: "8px" }}><strong>What happens next:</strong> a 7-day sign-up link for {sel.email || "this person"} is created and copied, and this request is marked Converted.</div>
              <button disabled={busy} onClick={async () => {
                setBusy(true); setError("");
                const r = await props.onConvert(sel);
                setBusy(false);
                if (r.url) await copy("convert", r.url); else setError(r.error ?? "The sign-up link was not created.");
              }} style={{ fontSize: "12.5px", padding: "8px 16px", background: P.successLight, color: P.successDark, border: "1px solid #A7F3D0", borderRadius: "12px", cursor: "pointer", fontWeight: 500 }}>{copied === "convert" ? "Signup link copied" : "Generate & Copy Signup Link"}</button>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: P.textTert, fontSize: "13.5px" }}>Select a demo request to view details</div>
      )}
    </div>
  );
}

// ---------- Studies ----------

export type StudyRow = {
  id: string; study_id: string | null; protocol: string | null; phase: string | null; status: string | null;
  sponsor: string | null; org_name: string | null; created_at: string;
};

export function StudiesPanel({ studies, orgColumn }: { studies: StudyRow[]; orgColumn: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <h1 style={h1}>All Studies ({studies.length})</h1>
      <div style={{ ...card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13.5px" }}>
          <thead><tr style={{ borderBottom: `1px solid ${P.border}` }}>{["Study ID", "Protocol", "Phase", "Status", "Sponsor", orgColumn, "Created"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {studies.length === 0 ? <tr><td colSpan={7} style={{ ...td, textAlign: "center", padding: "2rem", color: P.textTert }}>No studies yet.</td></tr>
              : studies.map((s) => (
                <tr key={s.id} style={{ borderBottom: `1px solid ${P.bgTert}` }}>
                  <td style={{ ...td, fontFamily: "monospace", fontWeight: 600, color: P.primary }}>{s.study_id}</td>
                  <td style={{ ...td, maxWidth: "180px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.protocol || "-"}</td>
                  <td style={td}>{s.phase}</td>
                  <td style={td}><span style={{ fontSize: "12px", padding: "2px 8px", borderRadius: "999px", background: P.primaryLight, color: P.primary }}>{s.status}</span></td>
                  <td style={td}>{s.sponsor || "-"}</td>
                  <td style={td}>{s.org_name || "-"}</td>
                  <td style={{ ...td, color: P.textTert }}>{fmtDate(s.created_at)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** A short "newest first" list for the dashboard. */
export function RecentCard({ title, empty, items }: { title: string; empty: string; items: { key: string; badge: string; name: string; sub: string; date: string; onClick?: () => void }[] }) {
  return (
    <div style={{ ...card, padding: "16px" }}>
      <h2 style={{ fontSize: "16px", fontWeight: 700, margin: "0 0 14px" }}>{title}</h2>
      {items.map((it) => (
        <div key={it.key} onClick={it.onClick} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "8px 0", borderBottom: `1px solid ${P.bgTert}`, cursor: it.onClick ? "pointer" : "default" }}>
          <div style={{ width: "32px", height: "32px", borderRadius: "12px", background: P.primaryLight, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "13.5px", fontWeight: 700, color: P.primary, flexShrink: 0 }}>{it.badge}</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "13.5px", fontWeight: 500 }}>{it.name}</div>
            <div style={{ fontSize: "12px", color: P.textTert }}>{it.sub}</div>
          </div>
          <div style={{ fontSize: "12px", color: P.textTert }}>{fmtDate(it.date)}</div>
        </div>
      ))}
      {items.length === 0 && <div style={{ fontSize: "13.5px", color: P.textTert }}>{empty}</div>}
    </div>
  );
}
