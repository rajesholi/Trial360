"use client";
// TMF360 platform-admin portal (/admin). Part 43: every cross-organisation read and every action goes through
// /api/v1/admin/* (platform admins only, logged, actions audited in the client's own trail); panels come from the
// shared admin kit (app/admin/_kit), which /site360/admin uses too.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { ApiClientError, apiFetch, authHeaders } from "../../lib/api/client";
import { P } from "./_kit/theme";
import { useAdminSession } from "./_kit/session";
import { MfaScreen } from "./_kit/mfa";
import {
  AdminShell, DemosPanel, LoginScreen, OpenTicketsCard, RecentCard, SignupPanel, StatCards, StudiesPanel, TicketsPanel, TokensPanel, UsersPanel,
  type DemoRow, type StudyRow, type Ticket, type TokenRow, type UserRow,
} from "./_kit/ui";
import { ClientsPanel, type OrgRow } from "./ClientsPanel";
import { SalesPanel, type SalesRow } from "./SalesPanel";
import { ChatsPanel, isRecentChat, type ChatRow } from "./ChatsPanel";
import { AiCostsPanel } from "./AiCostsPanel";

type Counts = { orgs: number; users: number; studies: number; documents: number; open_tickets: number };

const brandLogin = (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", fontSize: "28px", fontWeight: 700, color: P.text, letterSpacing: "-0.02em" }}>
    <img src="/images/home/logo-mark.png" alt="" width={36} height={32} style={{ display: "block" }} /><span>Trial360 <span style={{ color: P.brand }}>OS</span></span>
  </div>
);
const brandSidebar = (
  <div style={{ display: "flex", alignItems: "center", gap: "9px", fontSize: "20px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>
    <img src="/images/home/logo-mark-light.png" alt="" width={28} height={25} style={{ display: "block", flexShrink: 0 }} />
    <span>Trial360 <span style={{ color: P.brand }}>OS</span></span>
  </div>
);

/** Runs an admin action; returns null when it worked, otherwise the message to show. */
async function act(path: string, body: unknown, what: string): Promise<string | null> {
  try { await apiFetch(path, { method: "POST", body: JSON.stringify(body) }); return null; }
  catch (e) { return `${what} was not saved. ${e instanceof ApiClientError ? e.message : "Check your connection and try again."}`; }
}

async function makeLink(body: Record<string, unknown>): Promise<{ url?: string; error?: string }> {
  try {
    const res = await fetch("/api/generate-token", { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeaders()) }, body: JSON.stringify(body) });
    const data = await res.json();
    return data.signup_url ? { url: data.signup_url } : { error: data.error?.details?.[0]?.message ?? data.error?.message ?? "The link could not be generated." };
  } catch {
    return { error: "The link could not be generated. Check your connection and try again." };
  }
}

export default function AdminPortal() {
  const router = useRouter();
  const [panel, setPanel] = useState("dashboard");
  const [counts, setCounts] = useState<Counts>({ orgs: 0, users: 0, studies: 0, documents: 0, open_tickets: 0 });
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [studies, setStudies] = useState<StudyRow[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [demos, setDemos] = useState<DemoRow[]>([]);
  const [sales, setSales] = useState<SalesRow[]>([]);
  const [chats, setChats] = useState<ChatRow[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dataError, setDataError] = useState("");
  const [actionError, setActionError] = useState("");

  async function loadAll() {
    setLoading(true); setDataError("");
    try {
      const [ov, o, u, s, t] = await Promise.all([
        apiFetch<{ counts: Counts }>("/admin/overview"),
        apiFetch<{ orgs: OrgRow[] }>("/admin/orgs"),
        apiFetch<{ users: UserRow[] }>("/admin/users"),
        apiFetch<{ studies: StudyRow[] }>("/admin/studies"),
        apiFetch<{ tickets: Ticket[] }>("/admin/tickets"),
      ]);
      setCounts(ov.counts); setOrgs(o.orgs); setUsers(u.users); setStudies(s.studies); setTickets(t.tickets);
    } catch (e) {
      setDataError(e instanceof ApiClientError ? e.message : "Client data could not be loaded. Check your connection and try again.");
    }
    // Demo requests, sales messages and sign-up links have platform-admin policies, so they are read with the admin's session.
    const [d, k, sm, ch] = await Promise.all([
      supabase.from("demo_requests").select("*").order("created_at", { ascending: false }),
      supabase.from("signup_tokens").select("*").order("created_at", { ascending: false }).limit(20),
      supabase.from("sales_inquiries").select("id,full_name,email,company,subject,message,status,notes,created_at,updated_at")
        .is("deleted_at", null).order("created_at", { ascending: false }).limit(500),
      supabase.from("site_chat_conversations").select("id,visitor_id,page,message_count,created_at,last_message_at,site_chat_messages(role,content,created_at)")
        .is("deleted_at", null).gt("message_count", 0).order("last_message_at", { ascending: false }).limit(300),
    ]);
    if (d.data) setDemos(d.data as DemoRow[]);
    if (k.data) setTokens(k.data as TokenRow[]);
    if (sm.data) setSales(sm.data as SalesRow[]);
    if (ch.data) setChats(ch.data as ChatRow[]);
    if (d.error || k.error || sm.error || ch.error) setDataError("Demo requests, sales messages, website chats or sign-up links could not be loaded.");
    setLoading(false);
  }

  const session = useAdminSession(loadAll);
  if (!session.adminEmail) {
    return <LoginScreen brand={brandLogin} email={session.email} setEmail={session.setEmail} password={session.password} setPassword={session.setPassword}
      error={session.authError} busy={session.signingIn} onSignIn={session.signIn} backHref="/trial360.html" backLabel="Back to Trial360 OS" />;
  }
  if (session.mfa !== "done") {
    return <MfaScreen brand={brandLogin} stage={session.mfa} onDone={session.mfaDone} onSignOut={session.signOut} />;
  }

  const openTickets = tickets.filter((t) => t.status === "Open").length;
  const after = (msg: string | null) => { if (!msg) loadAll(); return msg; };

  return (
    <AdminShell brand={brandSidebar} panel={panel} setPanel={setPanel} adminEmail={session.adminEmail} onSignOut={session.signOut}
      loading={loading} dataError={dataError} onRetry={loadAll} actionError={actionError} onDismiss={() => setActionError("")}
      sections={[
        { title: "Overview", items: [
          { id: "dashboard", label: "Dashboard", icon: "ti-layout-dashboard" },
          { id: "clients", label: "Clients", icon: "ti-building", badge: orgs.length },
          { id: "studies", label: "Studies", icon: "ti-flask", badge: studies.length },
        ] },
        { title: "Support", items: [
          { id: "tickets", label: "All Tickets", icon: "ti-ticket", badge: openTickets || undefined },
          { id: "users", label: "All Users", icon: "ti-users" },
        ] },
        { title: "Onboarding", items: [
          { id: "signup", label: "Signup Links", icon: "ti-link" },
          { id: "tokens", label: "Token History", icon: "ti-history" },
        ] },
        { title: "Sales", items: [
          { id: "demos", label: "Demo Requests", icon: "ti-calendar-event", badge: demos.filter((d) => d.status === "Pending").length || undefined },
          { id: "sales", label: "Sales Messages", icon: "ti-mail", badge: sales.filter((s) => s.status === "New").length || undefined },
          { id: "chats", label: "Website Chats", icon: "ti-message-chatbot", badge: chats.filter(isRecentChat).length || undefined },
        ] },
        { title: "Internal", items: [
          { id: "ai-costs", label: "AI Costs", icon: "ti-coin" },
        ] },
      ]}>
      {panel === "dashboard" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div>
            <h1 style={{ fontSize: "28px", fontWeight: 760, color: P.text, margin: 0, letterSpacing: "-0.03em" }}>Admin Dashboard</h1>
            <p style={{ fontSize: "15px", color: P.textTert, marginTop: "4px" }}>Platform overview across all organisations</p>
          </div>
          <StatCards items={[
            { value: counts.orgs, label: "Organisations", color: P.primary, bg: P.primaryLight, icon: "ti-building" },
            { value: counts.users, label: "Total Users", color: P.blue, bg: P.blueLight, icon: "ti-users" },
            { value: counts.studies, label: "Studies", color: P.purple, bg: P.purpleLight, icon: "ti-flask" },
            { value: counts.documents, label: "Documents", color: P.success, bg: P.successLight, icon: "ti-files" },
            { value: openTickets, label: "Open Tickets", color: P.danger, bg: P.dangerLight, icon: "ti-ticket" },
          ]} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            <RecentCard title="Recent Organisations" empty="No organisations yet." items={orgs.slice(0, 5).map((o) => ({
              key: o.id, badge: o.code || (o.name ?? "").slice(0, 2).toUpperCase(), name: o.name ?? "", sub: [o.type, o.country].filter(Boolean).join(" · "),
              date: o.created_at, onClick: () => router.push(`/admin/clients/${o.id}`),
            }))} />
            <OpenTicketsCard tickets={tickets} onOpen={(t) => { setSelectedTicket(t.id); setPanel("tickets"); }} />
          </div>
        </div>
      )}

      {panel === "clients" && <ClientsPanel orgs={orgs} onNewLink={() => setPanel("signup")} />}
      {panel === "studies" && <StudiesPanel studies={studies} orgColumn="Organisation" />}

      {panel === "tickets" && (
        <TicketsPanel tickets={tickets} selectedId={selectedTicket} onSelect={setSelectedTicket} onRefresh={loadAll}
          supportLabel="TMF360 Support" textRepliesLabel="Earlier replies (before Nov 2026, times from the sender's browser)" audience="client"
          onStatus={async (id, status) => after(await act(`/admin/tickets/${id}/status`, { status }, "The ticket status"))}
          onReply={async (id, body) => after(await act(`/admin/tickets/${id}/replies`, { body }, "Your reply"))} />
      )}

      {panel === "users" && (
        <UsersPanel users={users} orgColumn="Organisation"
          onDeactivate={async (u, reason) => after(await act(`/admin/users/${u.user_id}/deactivate`, { org_id: u.org_id, reason }, "The deactivation"))} />
      )}

      {panel === "signup" && (
        <SignupPanel nameLabel="Organisation Name" namePlaceholder="e.g. Trial360 OS" emailRequired={false} emailPlaceholder="client@organisation.com"
          emailHint="If provided, the email field will be pre-filled and locked on the signup page"
          howItWorks="Send the link to the client. They click it, create their account, and are guided through the organisation setup. The link expires after 7 days and can only be used once."
          onGenerate={async (name, email) => { const r = await makeLink({ org_name: name, email }); if (r.url) loadAll(); return r; }} />
      )}

      {panel === "tokens" && (
        <TokensPanel tokens={tokens} nameColumn="Organisation" nameOf={(t) => t.org_name} linkPath="/signup" onNew={() => setPanel("signup")}
          onRevoke={async (id) => {
            try { await apiFetch(`/signup-links/${id}/revoke`, { method: "POST" }); loadAll(); return null; }
            catch (e) { return e instanceof ApiClientError ? e.message : "The link could not be revoked."; }
          }} />
      )}

      {panel === "demos" && (
        <DemosPanel demos={demos} onRefresh={loadAll}
          nameOf={(d) => String(d.full_name ?? "")} placeOf={(d) => String(d.organisation ?? "")}
          details={(d) => [["Requested Date", d.selected_date], ["Requested Time", d.selected_time ? `${d.selected_time} CST` : null],
            ["Role", d.role], ["Trial Phase", d.trial_phase], ["Team Size", d.team_size]]}
          onStatus={async (id, status, notes) => after(await act(`/admin/demos/${id}/status`, notes === undefined ? { status } : { status, notes }, "The demo request"))}
          onConvert={async (d) => {
            const r = await makeLink({ org_name: String(d.organisation ?? ""), email: d.email ?? "", demo_request_id: d.id });
            if (r.url) loadAll();
            return r;
          }} />
      )}

      {panel === "sales" && (
        <SalesPanel rows={sales} onRefresh={loadAll}
          onSave={async (id, status, notes) => after(await act(`/admin/sales/${id}/status`, { status, notes }, "The sales message"))} />
      )}
      {panel === "chats" && <ChatsPanel rows={chats} onRefresh={loadAll} />}
      {panel === "ai-costs" && <AiCostsPanel />}
    </AdminShell>
  );
}
