"use client";
// Site360 platform-admin portal (/site360/admin). Part 43 F: reads every Site360 site through
// /api/v1/admin/site360/* (platform admins only, logged), uses Site360's own tables only (Rule 2), and shares its
// panels with /admin through the admin kit.
import { useState } from "react";
import { supabase } from "../../../lib/supabase";
import { ApiClientError, apiFetch, authHeaders } from "../../../lib/api/client";
import { P } from "../../admin/_kit/theme";
import { useAdminSession } from "../../admin/_kit/session";
import { MfaScreen } from "../../admin/_kit/mfa";
import {
  AdminShell, DemosPanel, LoginScreen, OpenTicketsCard, RecentCard, SignupPanel, StatCards, StudiesPanel, TicketsPanel, TokensPanel, UsersPanel,
  type DemoRow, type StudyRow, type Ticket, type TokenRow, type UserRow,
} from "../../admin/_kit/ui";
import { SitesPanel, type SiteRow } from "./SitesPanel";

type Counts = { sites: number; users: number; studies: number; isf_documents: number; open_tickets: number };

const brandLogin = <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", fontSize: "28px", fontWeight: 700, color: P.text, letterSpacing: "-0.02em" }}><img src="/images/home/logo-mark.png" alt="" width={36} height={32} style={{ display: "block" }} /><span>Site<span style={{ color: P.brand }}>360</span></span></div>;
const brandSidebar = <div style={{ display: "flex", alignItems: "center", gap: "9px", fontSize: "20px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}><img src="/images/home/logo-mark-light.png" alt="" width={28} height={25} style={{ display: "block", flexShrink: 0 }} /><span>Site<span style={{ color: P.brand }}>360</span></span></div>;

async function act(path: string, body: unknown, what: string): Promise<string | null> {
  try { await apiFetch(path, { method: "POST", body: JSON.stringify(body) }); return null; }
  catch (e) { return `${what} was not saved. ${e instanceof ApiClientError ? e.message : "Check your connection and try again."}`; }
}

async function makeLink(body: Record<string, unknown>): Promise<{ url?: string; error?: string }> {
  try {
    const res = await fetch("/api/generate-site360-token", { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeaders()) }, body: JSON.stringify(body) });
    const data = await res.json();
    return data.signup_url ? { url: data.signup_url } : { error: data.error?.details?.[0]?.message ?? data.error?.message ?? "The link could not be generated." };
  } catch {
    return { error: "The link could not be generated. Check your connection and try again." };
  }
}

export default function Site360AdminPortal() {
  const [panel, setPanel] = useState("dashboard");
  const [counts, setCounts] = useState<Counts>({ sites: 0, users: 0, studies: 0, isf_documents: 0, open_tickets: 0 });
  const [sites, setSites] = useState<SiteRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [studies, setStudies] = useState<StudyRow[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [demos, setDemos] = useState<DemoRow[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dataError, setDataError] = useState("");
  const [actionError, setActionError] = useState("");

  async function loadAll() {
    setLoading(true); setDataError("");
    try {
      const [ov, s, u, st, t] = await Promise.all([
        apiFetch<{ counts: Counts }>("/admin/site360/overview"),
        apiFetch<{ sites: SiteRow[] }>("/admin/site360/sites"),
        apiFetch<{ users: UserRow[] }>("/admin/site360/users"),
        apiFetch<{ studies: StudyRow[] }>("/admin/site360/studies"),
        apiFetch<{ tickets: Ticket[] }>("/admin/site360/tickets"),
      ]);
      setCounts(ov.counts); setSites(s.sites); setUsers(u.users); setStudies(st.studies); setTickets(t.tickets);
    } catch (e) {
      setDataError(e instanceof ApiClientError ? e.message : "Site data could not be loaded. Check your connection and try again.");
    }
    // Site360 demo requests and sign-up links have platform-admin policies, so they are read with the admin's session.
    const [d, k] = await Promise.all([
      supabase.from("site360_demo_requests").select("*").order("created_at", { ascending: false }),
      supabase.from("site360_signup_tokens").select("*").order("created_at", { ascending: false }).limit(20),
    ]);
    if (d.data) setDemos(d.data as DemoRow[]);
    if (k.data) setTokens(k.data as TokenRow[]);
    if (d.error || k.error) setDataError("Demo requests or sign-up links could not be loaded.");
    setLoading(false);
  }

  const session = useAdminSession(loadAll);
  if (!session.adminEmail) {
    return <LoginScreen brand={brandLogin} email={session.email} setEmail={session.setEmail} password={session.password} setPassword={session.setPassword}
      error={session.authError} busy={session.signingIn} onSignIn={session.signIn} backHref="/site360" backLabel="Back to Site360" />;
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
          { id: "sites", label: "Sites", icon: "ti-building", badge: sites.length },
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
        ] },
      ]}>
      {panel === "dashboard" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div>
            <h1 style={{ fontSize: "28px", fontWeight: 760, color: P.text, margin: 0, letterSpacing: "-0.03em" }}>Admin Dashboard</h1>
            <p style={{ fontSize: "13.5px", color: P.textTert, marginTop: "2px" }}>Platform overview across all Site360 sites</p>
          </div>
          <StatCards items={[
            { value: counts.sites, label: "Sites", color: P.primary, bg: P.primaryLight, icon: "ti-building" },
            { value: counts.users, label: "Total Users", color: P.blue, bg: P.blueLight, icon: "ti-users" },
            { value: counts.studies, label: "Studies", color: P.purple, bg: P.purpleLight, icon: "ti-flask" },
            { value: counts.isf_documents, label: "ISF Documents", color: P.success, bg: P.successLight, icon: "ti-files" },
            { value: openTickets, label: "Open Tickets", color: P.danger, bg: P.dangerLight, icon: "ti-ticket" },
          ]} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            <RecentCard title="Recent Sites" empty="No sites yet." items={sites.slice(0, 5).map((s) => ({
              key: s.id, badge: s.site_code || (s.site_name ?? "").slice(0, 2).toUpperCase(), name: s.site_name ?? "",
              sub: [s.country, s.city].filter(Boolean).join(" · "), date: s.created_at,
            }))} />
            <OpenTicketsCard tickets={tickets} onOpen={(t) => { setSelectedTicket(t.id); setPanel("tickets"); }} />
          </div>
        </div>
      )}

      {panel === "sites" && <SitesPanel sites={sites} onNewLink={() => setPanel("signup")} />}
      {panel === "studies" && <StudiesPanel studies={studies} orgColumn="Site" />}

      {panel === "tickets" && (
        <TicketsPanel tickets={tickets} selectedId={selectedTicket} onSelect={setSelectedTicket} onRefresh={loadAll}
          supportLabel="Site360 Support" textRepliesLabel="Conversation" audience="site"
          onStatus={async (id, status) => after(await act(`/admin/site360/tickets/${id}/status`, { status }, "The ticket status"))}
          onReply={async (id, body) => after(await act(`/admin/site360/tickets/${id}/replies`, { body }, "Your reply"))} />
      )}

      {panel === "users" && (
        <UsersPanel users={users} orgColumn="Site"
          onDeactivate={async (u, reason) => after(await act(`/admin/users/${u.user_id}/deactivate`, { org_id: u.org_id, reason }, "The deactivation"))} />
      )}

      {panel === "signup" && (
        <SignupPanel nameLabel="Site Name" namePlaceholder="e.g. Trial360 Research Site" emailRequired emailPlaceholder="coordinator@site.com"
          emailHint="The coordinator signs up with this email; it is locked on the signup page"
          howItWorks="Send the link to the site coordinator. They click it, create their account, and are guided through the site setup. The link expires after 7 days and can only be used once."
          onGenerate={async (name, email) => { const r = await makeLink({ site_name: name, email }); if (r.url) loadAll(); return r; }} />
      )}

      {panel === "tokens" && (
        <TokensPanel tokens={tokens} nameColumn="Site" nameOf={(t) => t.site_name} linkPath="/site360/signup" onNew={() => setPanel("signup")}
          onRevoke={async (id) => {
            try { await apiFetch(`/site360/signup-links/${id}/revoke`, { method: "POST" }); loadAll(); return null; }
            catch (e) { return e instanceof ApiClientError ? e.message : "The link could not be revoked."; }
          }} />
      )}

      {panel === "demos" && (
        <DemosPanel demos={demos} onRefresh={loadAll}
          nameOf={(d) => String(d.name ?? "")} placeOf={(d) => String(d.site_name ?? "")}
          details={(d) => [["Requested Date", d.selected_date], ["Requested Time", d.selected_time ? `${d.selected_time} CST` : null],
            ["Role", d.role], ["Country", d.country], ["Studies at Site", d.studies_count]]}
          onStatus={async (id, status, notes) => after(await act(`/admin/site360/demos/${id}/status`, notes === undefined ? { status } : { status, notes }, "The demo request"))}
          onConvert={async (d) => {
            const r = await makeLink({ site_name: String(d.site_name ?? ""), email: d.email ?? "", demo_request_id: d.id });
            if (r.url) loadAll();
            return r;
          }} />
      )}
    </AdminShell>
  );
}
