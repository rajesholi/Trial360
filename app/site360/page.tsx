'use client';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { apiFetch } from '../../lib/api/client';
import { SITE_MANAGER_ROLES, SITE_ROLES, type Role } from '../../lib/permissions';
import { P360InviteCell, useP360Accounts } from './P360Invite';
import AccountNotice from './AccountNotice';
import { signOutTo, useAccountWatch } from '../../lib/useAccountWatch';
import { ParticipantStatusCell, statusLabel } from './ParticipantStatus';
import StudyTeam from './StudyTeam';
import SiteDashboard from './SiteDashboard';
import SiteSidebar from './SiteSidebar';
import Supplies from './Supplies';
import SupportTickets from './SupportTickets';
import SourceDocs from './SourceDocs';
import Deviations from './Deviations';
import Safety, { AeFormDialog } from './Safety';
import Monitoring from './Monitoring';
import Activation from './Activation';
import { isVisitDone } from '../../lib/site360/monitoring';
import SummaryPanel, { SummaryDialog, type SummaryLinks } from './Summary';
import Tasks from './Tasks';
import VisitsPanel, { NextVisitCell, ParticipantVisitsCard, localToday, useStudyVisits, type DeviationPrefill } from './Visits';
import { isOpenDeviation } from '../../lib/site360/deviations';
import { countsAsAe, isOpenAe } from '../../lib/site360/safety';
import ParticipantDetail from './ParticipantDetail';
import ParticipantLogs from './ParticipantLogs';
import { ConsentOverview, EnrollDialog, ReconsentDialog, consentState, loadConsentData, type ConsentData } from './Consent';
import { SITE360_STUDY_PHASES, SITE360_STUDY_STATUSES, lastSite360Study, rememberSite360Study, site360PageHref, site360StudyHref } from '../../lib/site360Study';

// Design tokens — matched 1:1 to TMF360's palette (app/platform/page.tsx `P` object)
// so Site360 and TMF360 read as one product. Key names kept as before so every
// panel below keeps working unchanged; only the hex values moved to match TMF360.
// Colour tokens: the Trial360 OS house palette (docs/design-system.md). Key names kept so every panel follows.
const C = {
  orange: '#C9470A', orangeLight: '#FDF3EC', orangeDark: '#9A3412', brand: '#F1590F',
  bg: '#FBF8F5', bgCard: '#FFFFFF', bgTert: '#EEF0F5', head: '#F7F7FA',
  border: '#E3E6EE', divider: '#EEF0F5',
  text: '#1F2B4D', textSec: '#4A5370', textMuted: '#5F6784',
  green: '#1F7A4A', greenLight: '#E3F4EA',
  red: '#B4232C', redLight: '#FDECEC',
  blue: '#2349A8', blueLight: '#EAF0FD',
  amber: '#93590A', amberLight: '#FFF4E0',
  purple: '#5B3FB0', purpleLight: '#F1EDFB',
};
const PRIMARY_BG = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';
const PRIMARY_SHADOW = '0 10px 22px -12px rgba(201,71,10,.8)';
const CARD_SHADOW = '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)';

type Panel = 'dashboard' | 'activation' | 'isf' |
  'participants' | 'supplies' | 'safety' | 'monitoring' | 'payments' |
  'tasks' | 'messages' | 'queries' | 'team' | 'users' | 'ticket' | 'studies' | 'sourcedocs' | 'deviations' | 'visits' | 'summary';

// Icon classes are Tabler Icons font classes (`ti ti-*`), loaded via the same
// CDN link TMF360 uses — see the <link> tag in the header below. This is the
// icon system TMF360 uses; Site360 previously used emoji, which is one of the
// two things that made it look like a different, unrelated product.
// Account roles (user_roles) come from SITE_ROLES in lib/permissions — the only
// roles the database accepts for site staff. A study team member's role on a
// study (study_members) can be more specific: SITE360_STUDY_ROLES, used by StudyTeam.tsx.
const ROLE_COLORS: Record<string, [string, string]> = {
  'Site Coordinator': ['#2349A8', '#EAF0FD'],
  'Investigator': ['#5B3FB0', '#F1EDFB'],
  'Regulatory': ['#93590A', '#FFF4E0'],
  'Auditor': ['#4A5370', '#EEF0F5'],
  'System Administrator': ['#C9470A', '#FDF3EC'],
};

// Part 61 (docs/part61-plan.md, D205): Site360 is study-first, like TMF360 (Part 34). Site level: Studies and the
// site's staff accounts. Study level: everything that belongs to one study. ISF and the Participant360 staff pages
// are their own pages (rule 4) and open for the current study with ?study=<uuid>.
type NavItem = { key: string; label: string; icon: string; href?: string; children?: NavItem[] };
const SITE_NAV: { label: string; items: NavItem[] }[] = [
  { label: 'Studies', items: [{ key: 'studies', label: 'Studies', icon: 'ti-flask' }] },
  { label: 'Administration', items: [{ key: 'users', label: 'User management', icon: 'ti-users' }] },
];
const STUDY_NAV: { label: string; items: NavItem[] }[] = [
  { label: 'Overview', items: [
    { key: 'dashboard', label: 'Dashboard', icon: 'ti-layout-dashboard' },
    // Part 69e: the week at a glance (CRC feedback 2026-12-06).
    { key: 'summary', label: 'Summary', icon: 'ti-list-details' },
    { key: 'activation', label: 'Site Activation', icon: 'ti-list-check' },
  ]},
  { label: 'Study', items: [
    { key: 'isf', label: 'ISF', icon: 'ti-files', href: '/site360/isf' },
    // The Participant360 staff pages sit under Participants as sub-items (owner 2026-12-05).
    { key: 'participants', label: 'Participants', icon: 'ti-users', children: [
      // Part 69c: next visits and follow-up contacts for every participant (CRC feedback 2026-12-06).
      { key: 'visits', label: 'Visits & follow-ups', icon: 'ti-calendar-event' },
      { key: 'p360followup', label: 'Diaries', icon: 'ti-phone-call', href: '/site360/participant360/follow-up' },
      { key: 'p360alerts', label: 'Safety alerts', icon: 'ti-alert-triangle', href: '/site360/participant360/alerts' },
      { key: 'questionnaires', label: 'Questionnaires', icon: 'ti-clipboard-text', href: '/site360/participant360/questionnaires' },
    ]},
    // Part 68: the visit worksheets built from the protocol's schedule of assessments.
    { key: 'sourcedocs', label: 'Source documents', icon: 'ti-file-text' },
    { key: 'supplies', label: 'IP & Supplies', icon: 'ti-pill' },
    { key: 'safety', label: 'Safety Reporting', icon: 'ti-shield-exclamation' },
    // Part 69a: deviations have their own page, apart from AEs and SAEs (CRC feedback 2026-12-06).
    { key: 'deviations', label: 'Protocol deviations', icon: 'ti-alert-octagon' },
    { key: 'monitoring', label: 'Monitoring Visits', icon: 'ti-calendar-check' },
    { key: 'payments', label: 'Payments', icon: 'ti-cash' },
  ]},
  // Oversight (Inspection Readiness, Report, Audit Trail, Archived) removed 2026-12-05 (owner): the ISF has them, and its
  // Audit trail also shows the Site360 events (site360_audit_trail).
  { label: 'Team', items: [
    { key: 'tasks', label: 'Tasks', icon: 'ti-checkbox' },
    { key: 'messages', label: 'Messages', icon: 'ti-message-2' },
    { key: 'queries', label: 'Queries', icon: 'ti-help-circle' },
    { key: 'team', label: 'Study team', icon: 'ti-users-group' },
  ]},
];
const SITE_PANELS = new Set<string>(['studies', 'users', 'ticket']);
const STUDY_PANELS = new Set<string>(STUDY_NAV.flatMap(g => g.items.flatMap(i => [i, ...(i.children ?? [])])).filter(i => !i.href).map(i => i.key));
type Workspace = 'site' | 'study';
// A study as the Site360 shell keeps it: the study row plus its link to this site (site_studies).
type SiteStudy = { id: string; study_id: string; protocol?: string | null; phase?: string | null; sponsor?: string | null; status?: string | null; site_study_status?: string | null };

// /site360/studies/<uuid>/<panel> is the study workspace; /site360?view=<panel> a site-level page.
// Part 65a: /site360/studies/<uuid>/participants/<participant uuid> is one participant's page.
function readLocation(): { studyUuid: string | null; panel: Panel | null; participantId?: string | null } {
  if (typeof window === 'undefined') return { studyUuid: null, panel: null };
  const m = window.location.pathname.match(/^\/site360\/studies\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?\/?$/);
  if (m) {
    const panel = m[2] && STUDY_PANELS.has(m[2]) ? m[2] as Panel : null;
    return { studyUuid: decodeURIComponent(m[1]), panel, participantId: panel === 'participants' && m[3] ? decodeURIComponent(m[3]) : null };
  }
  const v = new URLSearchParams(window.location.search).get('view');
  return { studyUuid: null, panel: v && SITE_PANELS.has(v) ? v as Panel : null };
}

// Header and sidebar in the TMF360 look (app/platform/page.tsx), so both products read as one platform.
const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
// Top bar pills, in the public header's style (owner 2026-12-05): 34px, navy text, white with a clear rim.
const hdrBtn = (on: boolean): React.CSSProperties => ({ height: '34px', fontSize: '13.5px', fontWeight: 600, fontFamily: FONT, color: on ? '#C9470A' : '#1F2B4D', background: on ? '#FDF3EC' : '#FFFFFF', border: on ? '1.5px solid rgba(241,89,15,.45)' : '1.5px solid #DDE0E8', borderRadius: '999px', padding: '0 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', textDecoration: 'none', boxSizing: 'border-box' });
const hdrMenu: React.CSSProperties = { position: 'absolute', right: 0, top: 'calc(100% + 8px)', zIndex: 50, background: '#FFFFFF', border: '1px solid #E3E6EE', borderRadius: '16px', boxShadow: '0 24px 48px -20px rgba(31,43,77,.38), 0 4px 10px -6px rgba(31,43,77,.10)', padding: '6px', minWidth: '190px', display: 'flex', flexDirection: 'column' };
const hdrMenuItem: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', fontWeight: 500, fontFamily: FONT, color: '#1F2B4D', background: 'transparent', border: 'none', borderRadius: '10px', padding: '9px 12px', cursor: 'pointer', textAlign: 'left' };

export default function Site360Page() {
  const [panel, setPanelRaw] = useState<Panel>('studies');
  // Part 65a: the participant open on the Participants page (null = the list).
  const [participantView, setParticipantView] = useState<string | null>(null);
  // Part 69c: a deviation started from a missed or out-of-window visit (opens the Protocol deviations form, filled in).
  const [devPrefill, setDevPrefill] = useState<DeviationPrefill | null>(null);
  const [workspace, setWorkspace] = useState<Workspace>('site');
  const [routeReady, setRouteReady] = useState(false);
  const [routeNotice, setRouteNotice] = useState('');
  const [headerMenu, setHeaderMenu] = useState<'' | 'help' | 'me'>('');
  const [site, setSite] = useState<any>(null);
  const [studies, setStudies] = useState<any[]>([]);
  const [activeStudy, setActiveStudy] = useState<any>(null);
  // The last study opened, for "Continue <code>" on the Studies page (never decides what is shown).
  const [lastStudyId, setLastStudyId] = useState<string | null>(null);
  const activeStudyRef = useRef<SiteStudy | null>(null);
  // Part 61: the panel decides the level. A study page with no study open falls back to Studies.
  function setPanel(p: Panel) {
    setRouteNotice(''); setParticipantView(null);
    if (SITE_PANELS.has(p)) { setWorkspace('site'); setPanelRaw(p); return; }
    if (activeStudyRef.current?.id) { setWorkspace('study'); setPanelRaw(p); return; }
    setWorkspace('site'); setPanelRaw('studies');
  }
  function openStudy(s: SiteStudy, p: Panel = 'dashboard') {
    activeStudyRef.current = s; setActiveStudy(s); setLastStudyId(s.id); rememberSite360Study(s.id);
    setRouteNotice(''); setWorkspace('study'); setPanelRaw(p);
  }
  // Open the study and page in the URL (D201 to D203). Runs once, when the site's studies are known.
  function resolveRoute(list: SiteStudy[]) {
    const loc = readLocation();
    if (loc.studyUuid) {
      const s = list.find(x => x.id === loc.studyUuid);
      if (s) { openStudy(s, loc.panel || 'dashboard'); setParticipantView(loc.participantId ?? null); }
      else { setWorkspace('site'); setPanelRaw('studies'); setRouteNotice('That study does not exist or you do not have access to it.'); }
    } else if (loc.panel) { setWorkspace('site'); setPanelRaw(loc.panel); }
    else if (list.length === 1) openStudy(list[0], 'dashboard');
    else { setWorkspace('site'); setPanelRaw('studies'); }
    setRouteReady(true);
  }
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [userRole, setUserRole] = useState<any>(null);
  // Part 69c: every participant's next visits for the open study (participant list columns).
  const studyVisits = useStudyVisits(workspace === 'study' && panel === 'participants' ? activeStudy?.id : null);
  const reloadVisits = studyVisits.reload;
  const logDeviation = (p: DeviationPrefill) => { setDevPrefill(p); setPanel('deviations'); };
  // Part 69e: links out of the Summary page and dialog.
  const summaryLinks: SummaryLinks = { onOpenParticipant: (pid) => { setPanel('participants'); setParticipantView(pid); }, onOpenPanel: (p) => setPanel(p) };
  // Part 69e (D229): the once-a-day summary dialog, for users who turned it on. The server decides and records it, once
  // per page load when a study is open; any failure just means no dialog.
  const [summaryPopup, setSummaryPopup] = useState(false);
  const summaryChecked = useRef(false);
  useEffect(() => {
    if (workspace !== 'study' || !activeStudy?.id || summaryChecked.current) return;
    summaryChecked.current = true;
    apiFetch<{ show: boolean }>('/site360/summary', { method: 'POST', body: JSON.stringify({ action: 'check', today: localToday() }) })
      .then((r) => { if (r.show) setSummaryPopup(true); }).catch(() => {});
  }, [workspace, activeStudy?.id]);
  // Fix 24: the browser's one login is not a Site360 user (e.g. a TMF360 sign-in): say so instead of signing it out.
  const [wrongAccount, setWrongAccount] = useState<string | null>(null);
  // Fix 24: another tab signed in as someone else, or signed out, while this page was open.
  const accountChange = useAccountWatch(user?.id);

  // Panel data
  const [participants, setParticipants] = useState<any[]>([]);
  // Part 45: Participant360 account status per participant (read from Participant360's own table).
  const { accounts: p360Accounts, reload: reloadP360 } = useP360Accounts(participants.map((p) => p.id));
  // Part 50: open Participant360 safety alerts for the active study (count on the sidebar link; level and escalation
  // for the dashboard). undefined = loading, null = could not be read.
  const [p360Alerts, setP360Alerts] = useState<{ id: string; level: string; escalated_at: string | null }[] | null | undefined>(undefined);
  const openAlerts = p360Alerts?.length ?? 0;
  useEffect(() => {
    if (!activeStudy?.id) return;
    let live = true;
    void supabase.from('p360_alerts').select('id, level, escalated_at').eq('study_id', activeStudy.id).is('closed_at', null)
      .then(({ data, error }) => { if (live) setP360Alerts(error ? null : (data ?? [])); });
    return () => { live = false; setP360Alerts(undefined); };
  }, [activeStudy?.id]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [visits, setVisits] = useState<any[]>([]);
  const [milestones, setMilestones] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [aeReports, setAeReports] = useState<any[]>([]);
  const [deviations, setDeviations] = useState<any[]>([]);
  const [activationItems, setActivationItems] = useState<any[]>([]);
  const [isfDocs, setIsfDocs] = useState<any[]>([]);
  const [auditTrail, setAuditTrail] = useState<any[]>([]);
  // Part 62a: Site360's own audit trail (supplies, and later monitoring and safety), shown with the ISF entries.
  const [queries, setQueries] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [roleFilter, setRoleFilter] = useState<string | null>(null);

  // Forms
  const [showAddParticipant, setShowAddParticipant] = useState(false);
  // Part 65b: consent records, re-consent requests and the approved consent forms from the ISF.
  const [consentData, setConsentData] = useState<ConsentData | null>(null);
  const [consentErr, setConsentErr] = useState('');
  const [showReconsent, setShowReconsent] = useState(false);
  const [participantNotice, setParticipantNotice] = useState('');
  // Part 62c: the AE form opened from a participant's page (participant id), or null when closed.
  const [aeFor, setAeFor] = useState<string | null>(null);
  const [showNewStudy, setShowNewStudy] = useState(false);
  const [newStudy, setNewStudy] = useState({ study_id: '', protocol: '', sponsor: '', phase: 'Phase I', status: 'Startup' });
  const [creatingStudy, setCreatingStudy] = useState(false);
  const [newStudyError, setNewStudyError] = useState('');
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUser, setNewUser] = useState({ full_name: '', email: '', role: 'Site Coordinator' });
  const [addingUser, setAddingUser] = useState(false);
  // Fix 7: invitation and user-update results are shown in the panel, not in browser dialogs.
  const [userNotice, setUserNotice] = useState<{ kind: 'ok' | 'error' | 'link'; text: string; link?: string } | null>(null);

  useEffect(() => {
    setLastStudyId(lastSite360Study());
    loadData();
  }, []);
  useEffect(() => { if (activeStudy && site) loadStudyData(); }, [activeStudy]);
  useEffect(() => { if (userRole) loadUsers(); }, [userRole]);

  // Keep the address bar in step with the page shown (Next.js syncs native pushState with its router).
  useEffect(() => {
    if (!routeReady) return;
    const url = workspace === 'study' && activeStudy?.id
      ? site360StudyHref(activeStudy.id, panel) + (panel === 'participants' && participantView ? `/${encodeURIComponent(participantView)}` : '')
      : panel === 'studies' ? '/site360' : `/site360?view=${panel}`;
    if (window.location.pathname + window.location.search !== url) window.history.pushState(null, '', url);
  }, [routeReady, panel, workspace, activeStudy?.id, participantView]);

  // Back and forward buttons: show the page in the URL.
  useEffect(() => {
    function onPop() {
      const loc = readLocation();
      if (loc.studyUuid) {
        const s = studies.find(x => x.id === loc.studyUuid);
        if (s) {
          if (s.id !== activeStudyRef.current?.id) { activeStudyRef.current = s; setActiveStudy(s); }
          setWorkspace('study'); setPanelRaw(loc.panel || 'dashboard'); setParticipantView(loc.participantId ?? null); return;
        }
      }
      setWorkspace('site'); setPanelRaw(loc.panel || 'studies'); setParticipantView(null);
    }
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [studies]);

  async function loadData() {
    setLoading(true);
    try {
      const { data: { user: u } } = await supabase.auth.getUser();
      if (!u) { window.location.href = '/site360/login'; return; }
      setUser(u);

      // Backstop for the shared login: a session that's already live (e.g. someone signed into TMF360 in this browser)
      // can land here without going through Site360's login. Verify the org type before showing anything. Fix 24: show
      // a message rather than signing out, which also signed the person out of their TMF360 tab.
      const { data: ur } = await supabase.from('user_roles').select('org_id, full_name, role').eq('user_id', u.id).maybeSingle();
      const { data: org } = ur ? await supabase.from('organizations').select('type').eq('id', ur.org_id).maybeSingle() : { data: null };
      if (!ur || org?.type !== 'Site') { setWrongAccount(u.email ?? 'this account'); setLoading(false); return; }
      setUserRole(ur);

      const { data: siteData } = await supabase.from('sites').select('*').eq('org_id', ur.org_id).single();
      if (!siteData) { setLoading(false); return; }
      setSite({ ...siteData, user_name: ur.full_name || u.email?.split('@')[0], user_role: ur.role });

      // Load all studies for this site via bridge table
      const { data: siteStudies } = await supabase
        .from('site_studies')
        .select('*, studies(*)')
        .eq('site_id', siteData.id)
        .eq('org_id', ur.org_id);

      const studyList = (siteStudies ?? []).filter(ss => ss.studies).map(ss => ({ ...ss.studies, site_study_id: ss.id, site_study_status: ss.status, activation_date: ss.activation_date }))
        .sort((a, b) => String(a.study_id).localeCompare(String(b.study_id)));
      setStudies(studyList);
      resolveRoute(studyList);
    } catch (e) { console.error(e); }
    setLoading(false);
  }

  async function loadStudyData() {
    if (!activeStudy || !site) return;
    void loadConsentData(site.id, activeStudy.id).then((d) => { setConsentData(d); setConsentErr(''); }).catch((e) => setConsentErr(e instanceof Error ? e.message : 'Consent records could not be loaded.'));
    try {
      const [
        { data: pData }, { data: tData }, { data: vData }, { data: mData },
        { data: invData }, { data: aeData }, { data: devData }, { data: actData },
        { data: isfData }, { data: auditData }, { data: queryData },
      ] = await Promise.all([
        supabase.from('participants').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id).order('created_at', { ascending: false }),
        supabase.from('site_tasks').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id).order('due_date', { ascending: true }),
        supabase.from('monitoring_visits').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id).order('scheduled_date', { ascending: false }),
        supabase.from('payment_milestones').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id).order('due_date', { ascending: true }),
        supabase.from('ip_inventory').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id),
        supabase.from('ae_reports').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id).order('created_at', { ascending: false }),
        supabase.from('protocol_deviations').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id).order('created_at', { ascending: false }),
        supabase.from('site_activation_items').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id).order('position', { ascending: true }),
        supabase.from('isf_documents').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id).order('created_at', { ascending: false }),
        supabase.from('isf_audit_trail').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id).order('created_at', { ascending: false }).limit(30),
        supabase.from('isf_queries').select('*').eq('site_id', site.id).eq('study_id', activeStudy.id).order('created_at', { ascending: false }),
      ]);

      if (pData) setParticipants(pData);
      if (tData) setTasks(tData);
      if (vData) setVisits(vData);
      if (mData) setMilestones(mData);
      if (invData) setInventory(invData);
      if (aeData) setAeReports(aeData);
      if (devData) setDeviations(devData);
      if (isfData) setIsfDocs(isfData);
      if (auditData) setAuditTrail(auditData);
      if (queryData) setQueries(queryData);

      // Part 70: read only here (dashboard and health score); the checklist is set up and changed in Activation.tsx.
      if (actData) setActivationItems(actData);
    } catch (e) { console.error(e); }
  }


  // --- User Management ---
  async function loadUsers() {
    if (!userRole) return;
    const { data } = await supabase.from('user_roles').select('*').eq('org_id', userRole.org_id).order('created_at', { ascending: false });
    if (data) setUsers(data);
  }

  // Sends an invitation (POST /api/v1/invitations). The person sets their own
  // password from the emailed single-use link; the account appears here once accepted.
  async function addUser() {
    if (!newUser.full_name || !newUser.email || !userRole) return;
    setAddingUser(true);
    try {
      const r = await apiFetch<{ emailed: boolean; inviteUrl: string }>('/invitations', {
        method: 'POST', body: JSON.stringify({ email: newUser.email, full_name: newUser.full_name, role: newUser.role }),
      });
      setShowAddUser(false);
      setNewUser({ full_name: '', email: '', role: 'Site Coordinator' });
      if (r.emailed) setUserNotice({ kind: 'ok', text: `Invitation sent to ${newUser.email}.` });
      else setUserNotice({ kind: 'link', text: 'The invitation email could not be sent. Pass this single-use link to the person:', link: r.inviteUrl });
    } catch (e) {
      setUserNotice({ kind: 'error', text: 'Could not invite: ' + (e as Error).message });
    }
    setAddingUser(false);
    loadUsers();
  }

  async function updateUser(id: string, fields: Record<string, any>) {
    const { error } = await supabase.from('user_roles').update(fields).eq('id', id);
    if (error) setUserNotice({ kind: 'error', text: 'Could not update user: ' + error.message });
    loadUsers();
  }

  // Part 61 (D204): New study goes through the server (role check, duplicate check, server date).
  async function addStudy() {
    if (!newStudy.study_id.trim()) return;
    setCreatingStudy(true); setNewStudyError('');
    try {
      const r = await apiFetch<{ id: string; study_id: string }>('/site360/studies', { method: 'POST', body: JSON.stringify(newStudy) });
      setShowNewStudy(false);
      setNewStudy({ study_id: '', protocol: '', sponsor: '', phase: 'Phase I', status: 'Startup' });
      await reloadStudies();
      setRouteNotice(`Study ${r.study_id} added. Open it to start working.`);
    } catch (e) { setNewStudyError((e as Error).message); }
    setCreatingStudy(false);
  }

  async function reloadStudies() {
    if (!site || !userRole) return;
    const { data } = await supabase.from('site_studies').select('*, studies(*)').eq('site_id', site.id).eq('org_id', userRole.org_id);
    setStudies((data ?? []).filter(ss => ss.studies).map(ss => ({ ...ss.studies, site_study_id: ss.id, site_study_status: ss.status, activation_date: ss.activation_date }))
      .sort((a, b) => String(a.study_id).localeCompare(String(b.study_id))));
  }


  // Computed
  // Statuses arrive in mixed case ('Enrolled' from Participant360, 'enrolled' from Site360): compare normalised.
  const normStatus = (s?: string | null) => (s || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  // Part 69d: the nav badge counts the open tasks assigned to me.
  const openTasks = tasks.filter(t => t.status === 'Open' && t.assigned_to === user?.id).length;
  const openAEs = aeReports.filter(a => countsAsAe(a.status) && isOpenAe(a.status)).length;
  const openDeviations = deviations.filter(d => isOpenDeviation(d.status)).length;
  const openQueries = queries.filter(q => q.status === 'Open').length;
  const isfApproved = isfDocs.filter(d => d.status === 'Approved').length;
  const healthScore = Math.min(100, Math.round(
    (activationItems.filter(i => i.status === 'Closed').length / Math.max(activationItems.filter(i => i.status !== 'N/A').length, 1)) * 20 +
    (isfApproved / Math.max(isfDocs.length, 1)) * 25 +
    (aeReports.filter(a => countsAsAe(a.status) && !isOpenAe(a.status)).length / Math.max(aeReports.filter(a => countsAsAe(a.status)).length, 1)) * 20 +
    (participants.filter(p => normStatus(p.status) !== 'withdrawn').length / Math.max(participants.length, 1)) * 20 +
    (visits.filter(v => isVisitDone(v.status)).length / Math.max(visits.filter(v => v.status !== 'Cancelled').length, 1)) * 15
  ));

  // UI helpers
  const card = (extra: React.CSSProperties = {}): React.CSSProperties => ({ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: '18px', padding: '18px 20px', boxShadow: CARD_SHADOW, ...extra });
  const badge = (text: string, color: string, bg: string) => <span style={{ fontSize: '12px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' as const }}>{text}</span>;
  const priorityColor = (p: string) => p === 'High' ? C.red : p === 'Medium' ? C.amber : C.green;
  const priorityBg = (p: string) => p === 'High' ? C.redLight : p === 'Medium' ? C.amberLight : C.greenLight;
  const STATUS_GREEN = ['active', 'enrolled', 'completed', 'resolved', 'paid', 'approved', 'report_finalized'];
  const STATUS_BLUE = ['screening', 'pending', 'open', 'scheduled', 'draft', 'under_review'];
  const STATUS_RED = ['withdrawn', 'overdue', 'screen_failed'];
  const statusColor = (s: string) => { const k = normStatus(s); return STATUS_GREEN.includes(k) ? C.green : STATUS_BLUE.includes(k) ? C.blue : STATUS_RED.includes(k) ? C.red : C.amber; };
  const statusBg = (s: string) => { const k = normStatus(s); return STATUS_GREEN.includes(k) ? C.greenLight : STATUS_BLUE.includes(k) ? C.blueLight : STATUS_RED.includes(k) ? C.redLight : C.amberLight; };

  const input = (value: string, onChange: (v: string) => void, placeholder = '', type = 'text') => (
    <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
      style={{ width: '100%', fontSize: '14px', padding: '9px 12px', border: '1px solid #CBD0DB', borderRadius: '12px', fontFamily: 'inherit', color: C.text, boxSizing: 'border-box' as const }} />
  );

  const sel = (value: string, onChange: (v: string) => void, options: string[]) => (
    <select value={value} onChange={e => onChange(e.target.value)}
      style={{ width: '100%', fontSize: '14px', padding: '9px 12px', border: '1px solid #CBD0DB', borderRadius: '12px', fontFamily: 'inherit', color: C.text, background: C.bgCard }}>
      {options.map(o => <option key={o}>{o}</option>)}
    </select>
  );

  const field = (label: string, el: React.ReactNode) => (
    <div style={{ marginBottom: '12px' }}>
      <label style={{ fontSize: '13px', fontWeight: 700, color: C.text, display: 'block', marginBottom: '5px' }}>{label}</label>
      {el}
    </div>
  );

  const modal = (title: string, onClose: () => void, children: React.ReactNode, onSave: () => void, saving = false) => (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-label={title} style={{ background: C.bgCard, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: '500px', maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{ fontSize: '19px', fontWeight: 720, letterSpacing: '-0.02em', color: C.text }}>{title}</div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.textMuted }}>×</button>
        </div>
        {children}
        <div style={{ display: 'flex', gap: '8px', marginTop: '18px' }}>
          <button onClick={onClose} style={{ flex: 1, padding: '11px', border: '1px solid #DDE0E8', borderRadius: '999px', background: C.bgCard, color: C.text, cursor: 'pointer', fontSize: '14px', fontWeight: 600, fontFamily: 'inherit' }}>Cancel</button>
          <button onClick={onSave} disabled={saving} style={{ flex: 2, padding: '11px', background: PRIMARY_BG, color: '#fff', border: 'none', borderRadius: '999px', cursor: 'pointer', fontSize: '14px', fontWeight: 600, fontFamily: 'inherit', boxShadow: PRIMARY_SHADOW, opacity: saving ? 0.7 : 1 }}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );

  const tableHead = (cols: string[]) => (
    <thead><tr style={{ borderBottom: `1px solid ${C.border}`, background: C.head }}>
      {cols.map(h => <th key={h} style={{ textAlign: 'left', padding: '11px 14px', fontSize: '11px', fontWeight: 700, color: C.textMuted, textTransform: 'uppercase' as const, letterSpacing: '.05em' }}>{h}</th>)}
    </tr></thead>
  );

  const emptyRow = (cols: number, msg: string) => (
    <tr><td colSpan={cols} style={{ textAlign: 'center', padding: '2.25rem', color: C.textMuted, fontSize: '14px' }}>{msg}</td></tr>
  );

  const comingSoon = (title: string) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.text }}>{title}</div>
      <div style={{ ...card(), textAlign: 'center' as const, padding: '60px' }}>
        <i className="ti ti-tool" aria-hidden="true" style={{ fontSize: '36px', color: C.brand, display: 'block', marginBottom: '14px' }} />
        <div style={{ fontSize: '17px', fontWeight: 700, color: C.text, marginBottom: '8px' }}>{title} is coming soon</div>
        <div style={{ fontSize: '14px', color: C.textMuted }}>This page is being built. Nothing here is lost in the meantime.</div>
      </div>
    </div>
  );

  if (wrongAccount) return <AccountNotice kind="not-site360" email={wrongAccount} />;
  if (loading) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui, sans-serif', background: C.bg }}>
      <div style={{ textAlign: 'center', color: C.textMuted }}>Loading Site360...</div>
    </div>
  );

  if (!site) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui, sans-serif', background: C.bg }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: '16px', color: C.text, marginBottom: '8px' }}>No site found for your account.</div>
        <div style={{ fontSize: '13px', color: C.textMuted, marginBottom: '16px' }}>Contact your administrator to be assigned to a site.</div>
        <button onClick={() => window.location.href = '/site360/login'} style={{ background: PRIMARY_BG, color: '#fff', border: 'none', borderRadius: '999px', boxShadow: PRIMARY_SHADOW, padding: '10px 20px', cursor: 'pointer', fontSize: '13px' }}>Sign in again</button>
      </div>
    </div>
  );

  const canManageStudies = SITE_MANAGER_ROLES.includes(userRole?.role as Role);
  const signOut = () => signOutTo('/site360/login');
  // Sidebar counts: work waiting on the team.
  const navBadge = (key: string) => key === 'tasks' ? openTasks : key === 'safety' ? openAEs : key === 'deviations' ? openDeviations : key === 'queries' ? openQueries : key === 'p360alerts' ? openAlerts : 0;
  const openNav = (item: NavItem) => {
    // ISF and the Participant360 staff pages are their own pages; they open on this study (Part 61b).
    if (item.href) { if (activeStudy?.id) window.location.href = site360PageHref(item.href, activeStudy.id); return; }
    setPanel(item.key as Panel);
  };
  const inStudy = workspace === 'study' && !!activeStudy;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: C.bg, fontFamily: FONT, color: C.text }}>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <link rel="stylesheet" href="/fonts/fonts.css" />
      {accountChange && <AccountNotice kind={accountChange.kind} email={accountChange.kind === 'switched' ? accountChange.email : null} wasEmail={user?.email} />}

      {/* Header: the TMF360 header (app/platform/page.tsx). Inside a study it names the study and leads back to all
          studies; another study is chosen on the Studies page (Part 61, D205). */}
      <header style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '0 20px', height: '56px', borderBottom: '1px solid rgba(31,43,77,.06)', background: 'linear-gradient(90deg,rgba(255,247,241,.95) 0%,rgba(255,255,255,.82) 42%,rgba(255,255,255,.74) 100%)', backdropFilter: 'blur(12px) saturate(1.8)', WebkitBackdropFilter: 'blur(12px) saturate(1.8)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.95), 0 14px 32px -22px rgba(31,43,77,.40), 0 2px 6px -4px rgba(31,43,77,.10)', flexShrink: 0, fontFamily: FONT, color: '#1F2B4D', position: 'relative', zIndex: 30 }}>
        <a href="/site360" aria-label="Site360 home" style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}><img src="/images/home/logo-mark.png" alt="Trial360" width={32} height={28} style={{ width: '32px', height: 'auto', display: 'block' }} /></a>
        <span style={{ fontSize: '21px', fontWeight: 700, letterSpacing: '-0.02em', color: '#1F2B4D', flexShrink: 0 }}>Site<span style={{ color: '#F1590F' }}>360</span></span>
        <span style={{ fontSize: '12.5px', color: '#5F6784', whiteSpace: 'nowrap' }}>Site Operations Platform</span>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          {inStudy && (<>
            <button onClick={() => setPanel('studies')} style={hdrBtn(false)}>All studies</button>
            <span aria-label="Current study" style={{ fontSize: '15px', marginLeft: '4px', fontWeight: 700, color: '#1F2B4D', whiteSpace: 'nowrap', letterSpacing: '-0.01em' }}>{activeStudy.study_id}</span>
            {activeStudy.phase && <span style={{ fontSize: '12.5px', color: '#5F6784', whiteSpace: 'nowrap' }}>{activeStudy.phase}</span>}
            <span style={{ fontSize: '12.5px', padding: '4px 12px', borderRadius: '999px', background: '#FDF3EC', color: '#C9470A', fontWeight: 700, border: '1px solid rgba(241,89,15,.25)', whiteSpace: 'nowrap' }}>{activeStudy.site_study_status || activeStudy.status || 'Active'}</span>
          </>)}
          <div style={{ position: 'relative' }}>
            <button aria-label="Help" aria-expanded={headerMenu === 'help'} onClick={() => setHeaderMenu(m => m === 'help' ? '' : 'help')} style={hdrBtn(panel === 'ticket')}><i className="ti ti-lifebuoy" style={{ fontSize: '16px' }} />Help</button>
            {headerMenu === 'help' && <div role="menu" style={hdrMenu}>
              <button role="menuitem" onClick={() => { setHeaderMenu(''); setPanel('ticket'); }} style={hdrMenuItem}><i className="ti ti-ticket" style={{ fontSize: '16px' }} />Support ticket</button>
            </div>}
          </div>
          {/* The signed-in email and Sign out live in the sidebar's user card (owner 2026-12-05). */}
          {headerMenu && <div onClick={() => setHeaderMenu('')} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />}
        </div>
      </header>

      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>

      {/* Sidebar: site level or study level (Part 61, D205), in SiteSidebar.tsx. */}
      <SiteSidebar groups={inStudy ? STUDY_NAV : SITE_NAV} active={panel} badge={navBadge} onSelect={openNav}
        site={{ name: site.site_name, code: site.site_code }} user={{ name: site.user_name || user?.email || 'You', role: site.user_role, email: user?.email }}
        onSupport={() => setPanel('ticket')} onSignOut={signOut} />

      {/* Main */}
      <main style={{ flex: 1, overflowY: 'auto', padding: '1.5rem 1.75rem 2.5rem' }}>

          {/* DASHBOARD: the TMF360 study dashboard layout (SiteDashboard.tsx). */}
          {panel === 'dashboard' && activeStudy && (
            <SiteDashboard key={activeStudy.id} study={activeStudy} siteName={site.site_name} userFirstName={(site.user_name || '').split(' ')[0]}
              activationItems={activationItems} isfDocs={isfDocs} aeReports={aeReports} participants={participants} visits={visits} tasks={tasks}
              inventory={inventory} queries={queries} auditTrail={auditTrail} readiness={healthScore} p360Alerts={p360Alerts}
              openPage={(path: string) => { window.location.href = site360PageHref(path, activeStudy.id); }}
              setPanel={(p) => setPanel(p as Panel)} openIsf={(isfPanel?: string) => { window.location.href = site360PageHref('/site360/isf', activeStudy.id) + (isfPanel ? `&panel=${isfPanel}` : ''); }} />
          )}


          {/* STUDIES: the site-level landing page (Part 61). Choose a study to open its workspace. */}
          {panel === 'studies' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontFamily: FONT }}>
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' as const }}>
                <div>
                  <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: '#1F2B4D', margin: 0 }}>Studies</h1>
                  <p style={{ fontSize: '14px', color: '#5F6784', margin: '4px 0 0' }}>Choose a study to open its workspace.</p>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {(() => { const last = studies.find(x => x.id === lastStudyId); return last ? (
                    <button onClick={() => openStudy(last)} style={{ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 16px', background: '#FFFFFF', color: '#C9470A', border: '1px solid #C9470A', borderRadius: '999px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>Continue {last.study_id}<i className="ti ti-arrow-right" style={{ fontSize: '14px' }} /></button>
                  ) : null; })()}
                  {canManageStudies && <button onClick={() => { setNewStudyError(''); setShowNewStudy(true); }} style={{ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: '#fff', border: 'none', borderRadius: '999px', cursor: 'pointer', boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', display: 'flex', alignItems: 'center', gap: '6px' }}><i className="ti ti-plus" style={{ fontSize: '14px' }} />New study</button>}
                </div>
              </div>
              {routeNotice && <div role="status" style={{ background: routeNotice.startsWith('Study ') ? '#E3F4EA' : '#FFF4E0', border: `1px solid ${routeNotice.startsWith('Study ') ? '#BFE3CC' : '#F5D9A8'}`, borderRadius: '12px', padding: '10px 14px', fontSize: '13px', color: routeNotice.startsWith('Study ') ? '#1F7A4A' : '#93590A' }}>{routeNotice}</div>}
              {studies.length === 0 ? (
                <div style={{ textAlign: 'center' as const, padding: '3rem 1rem', color: '#5F6784', fontSize: '14px', background: '#FFFFFF', border: '1px solid #E3E6EE', borderRadius: '18px' }}>
                  {canManageStudies ? 'No studies yet. Add your first study with New study.' : 'This site has no studies yet. Ask your site coordinator to add one.'}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: '14px' }}>
                  {studies.map(s => {
                    const last = s.id === lastStudyId;
                    const status = s.site_study_status || s.status || 'Active';
                    return (
                      <div key={s.id} role="button" tabIndex={0} aria-label={`Open study ${s.study_id}`} onClick={() => openStudy(s)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openStudy(s); } }}
                        style={{ background: '#FFFFFF', border: `1px solid ${last ? '#F1590F' : '#E3E6EE'}`, borderRadius: '18px', padding: '18px 20px', cursor: 'pointer', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' }}>
                        <div style={{ fontSize: '17px', fontWeight: 720, letterSpacing: '-0.02em', color: '#1F2B4D' }}>{s.study_id}</div>
                        <div style={{ fontSize: '14px', color: '#4A5370', marginTop: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }} title={s.protocol || ''}>{s.protocol || 'Protocol not entered'}</div>
                        <div style={{ fontSize: '13px', color: '#5F6784', marginTop: '3px' }}>{s.phase ? `Phase: ${String(s.phase).replace(/^Phase /, '')}` : 'Phase not entered'}{s.sponsor ? ` · ${s.sponsor}` : ''}</div>
                        <span style={{ display: 'inline-block', marginTop: '12px', fontSize: '12px', fontWeight: 700, padding: '3px 12px', borderRadius: '999px', background: '#FDF3EC', color: '#C9470A' }}>{status}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SITE ACTIVATION: the regulatory checklist (Part 70, Activation.tsx) */}
          {panel === 'activation' && activeStudy && <Activation key={activeStudy.id} studyId={activeStudy.id} studyCode={activeStudy.study_id}
            userName={site?.user_name ?? ''} onChanged={() => void loadStudyData()} />}

          {/* PARTICIPANTS */}
          {panel === 'participants' && participantView && activeStudy && (
            <ParticipantDetail key={participantView} participant={participants.find(p => p.id === participantView) ?? null} account={p360Accounts[participantView]}
              studyUuid={activeStudy.id} studyCode={activeStudy.study_id} siteName={site?.site_name ?? ''} aes={aeReports} deviations={deviations}
              canRecordIp={['Site Coordinator', 'Investigator', 'Regulatory', 'System Administrator'].includes(userRole?.role)}
              consentData={consentData} canRecordConsent={['Site Coordinator', 'Investigator', 'PI', 'Regulatory', 'System Administrator'].includes(userRole?.role)}
              onBack={() => setParticipantView(null)} onChanged={() => { void loadStudyData(); void reloadP360(); }}
              onReportAe={(pid) => setAeFor(pid)}
              visitsCard={<ParticipantVisitsCard studyId={activeStudy.id} participantId={participantView}
                participantCode={participants.find(p => p.id === participantView)?.participant_code ?? 'Participant'}
                onLogDeviation={logDeviation} onOpenSourceDocs={() => setPanel('sourcedocs')} onChanged={() => void reloadVisits()} />} />
          )}
          {panel === 'participants' && !participantView && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.text }}>Participants ({participants.length})</div>
                  <div style={{ fontSize: '14px', color: C.textMuted, marginTop: '4px' }}>{activeStudy?.study_id} · {site.site_name}</div>
                </div>
                <button onClick={() => setShowAddParticipant(true)} style={{ fontSize: '13px', fontWeight: 600, padding: '9px 18px', background: PRIMARY_BG, color: '#fff', border: 'none', borderRadius: '999px', boxShadow: PRIMARY_SHADOW, cursor: 'pointer' }}>+ Enroll Participant</button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: '10px' }}>
                {[['Screening', 'screening'], ['Enrolled', 'enrolled'], ['Active', 'active'], ['Follow-up', 'follow_up'], ['Withdrawn', 'withdrawn']].map(([l, s], i) => (
                  <div key={i} style={{ ...card(), textAlign: 'center' as const, padding: '12px' }}>
                    <div style={{ fontSize: '22px', fontWeight: 700, color: statusColor(s) }}>{participants.filter(p => normStatus(p.status) === s).length}</div>
                    <div style={{ fontSize: '12.5px', color: C.textMuted }}>{l}</div>
                  </div>
                ))}
              </div>
              {participantNotice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13.5px', borderRadius: '12px', padding: '10px 14px', background: C.greenLight, color: C.green }}>
                <span style={{ flex: 1 }}>{participantNotice}</span>
                <button onClick={() => setParticipantNotice('')} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
              </div>}
              {consentErr && <div role="alert" style={{ ...card(), padding: '12px 16px', color: C.red, fontSize: '13.5px' }}>Consent records could not be loaded: {consentErr}</div>}
              <ConsentOverview participants={participants} data={consentData} onOpen={(pid) => setParticipantView(pid)} onAsk={() => setShowReconsent(true)}
                canAsk={['Site Coordinator', 'Investigator', 'PI', 'Regulatory', 'System Administrator'].includes(userRole?.role)} />
              <div style={{ ...card(), padding: 0, overflow: 'hidden', overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
                  {tableHead(['Code', 'Name', 'Email', 'Status', 'Consent', 'Next visit', 'Enrolled', 'Participant360'])}
                  <tbody>
                    {participants.length === 0 ? emptyRow(8, 'No participants enrolled yet.') : participants.map((p, i) => (
                      <tr key={i} style={{ borderBottom: `1px solid ${C.divider}` }}>
                        <td style={{ padding: '10px 14px' }}><button onClick={() => setParticipantView(p.id)} aria-label={`Open ${p.participant_code || 'participant'}`} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'monospace', fontSize: '13.5px', color: C.orange, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: '3px', textDecorationColor: 'rgba(201,71,10,.35)' }}>{p.participant_code || 'Open'}</button></td>
                        <td style={{ padding: '10px 14px', fontWeight: 500 }}><button onClick={() => setParticipantView(p.id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: '13.5px', fontWeight: 600, color: C.text, textAlign: 'left' }}>{p.full_name || '-'}</button></td>
                        <td style={{ padding: '10px 14px', color: C.textSec }}>{p.email}</td>
                        <td style={{ padding: '10px 14px' }}><ParticipantStatusCell participant={p} badge={badge(statusLabel(p.status), statusColor(p.status), statusBg(p.status))} onChange={() => { void loadStudyData(); void reloadP360(); }} /></td>
                        <td style={{ padding: '10px 14px' }}>{(() => { const cs = consentState(p.id, consentData); return <span title={cs.sub}>{badge(cs.label, cs.color, cs.bg)}</span>; })()}</td>
                        {(() => { const v = studyVisits.data?.participants.find(x => x.id === p.id); const ov = v?.overdue[0];
                          const none = !studyVisits.data ? '...' : !studyVisits.data.plan ? 'No schedule yet' : v?.ended ? 'Ended' : v?.waiting ?? '-';
                          const after = ov ? (v?.next ?? null) : (v?.then ?? null);
                          // Part 69c: the next visit, then the one after it (smaller), in one column.
                          return <td style={{ padding: '8px 14px' }}>
                            {ov ? <span><span style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: C.red, textTransform: 'uppercase', letterSpacing: '.05em' }}>Overdue</span><NextVisitCell occ={ov} /></span> : <NextVisitCell occ={v?.next ?? null} strong empty={none} />}
                            {after && <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: `1px dashed ${C.divider}` }}><span style={{ fontSize: '10.5px', fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: '.05em' }}>Then</span><NextVisitCell occ={after} /></div>}
                          </td>; })()}
                        <td style={{ padding: '10px 14px', color: C.textMuted }}>{p.enrolled_at ? new Date(p.enrolled_at).toLocaleDateString() : '-'}</td>
                        <td style={{ padding: '10px 14px' }}><P360InviteCell participant={p} account={p360Accounts[p.id]} onChange={() => void reloadP360()} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {site && activeStudy && ['Site Coordinator', 'Investigator', 'PI', 'Regulatory', 'System Administrator'].includes(userRole?.role) &&
                <ParticipantLogs siteId={site.id} studyId={activeStudy.id} studyCode={activeStudy.study_id} siteName={site.site_name ?? ''} />}
            </div>
          )}

          {/* SUMMARY: the week at a glance (Part 69e, Summary.tsx) */}
          {panel === 'summary' && activeStudy && <SummaryPanel key={activeStudy.id} studyId={activeStudy.id} studyCode={activeStudy.study_id} links={summaryLinks} />}
          {summaryPopup && activeStudy && <SummaryDialog studyId={activeStudy.id} studyCode={activeStudy.study_id} links={summaryLinks} onClose={() => setSummaryPopup(false)} />}

          {/* VISITS & FOLLOW-UPS: every participant's next visits (Part 69c, Visits.tsx) */}
          {panel === 'visits' && activeStudy && <VisitsPanel key={activeStudy.id} studyId={activeStudy.id} studyCode={activeStudy.study_id}
            onOpenParticipant={(pid) => { setPanel('participants'); setParticipantView(pid); }} onOpenSourceDocs={() => setPanel('sourcedocs')} />}

          {/* SOURCE DOCUMENTS: visit worksheets from the protocol's schedule (Part 68, SourceDocs.tsx) */}
          {panel === 'sourcedocs' && activeStudy && <SourceDocs key={activeStudy.id} studyUuid={activeStudy.id} studyCode={activeStudy.study_id} />}

          {/* IP & SUPPLIES: drug accountability (Part 62a, Supplies.tsx) */}
          {panel === 'supplies' && activeStudy && <Supplies key={activeStudy.id} studyUuid={activeStudy.id} studyCode={activeStudy.study_id}
            canRecord={['Site Coordinator', 'Investigator', 'Regulatory', 'System Administrator'].includes(userRole?.role)}
            participants={participants} onChange={() => void loadStudyData()} />}

          {/* PROTOCOL DEVIATIONS (Part 69a, Deviations.tsx) */}
          {panel === 'deviations' && activeStudy && <Deviations key={activeStudy.id} studyUuid={activeStudy.id} studyCode={activeStudy.study_id}
            participants={participants} aes={aeReports} deviations={deviations}
            canWrite={['Site Coordinator', 'Investigator', 'Regulatory', 'System Administrator'].includes(userRole?.role)}
            onChanged={() => loadStudyData()} onOpenParticipant={(pid) => { setPanel('participants'); setParticipantView(pid); }}
            diariesHref={site360PageHref('/site360/participant360/follow-up', activeStudy.id)}
            prefill={devPrefill ?? undefined} onPrefillUsed={() => setDevPrefill(null)} />}

          {/* SAFETY REPORTING: AEs and SAEs, follow-ups and the SAE 24-hour clock (Part 62c, Safety.tsx) */}
          {panel === 'safety' && activeStudy && <Safety key={activeStudy.id} studyUuid={activeStudy.id} studyCode={activeStudy.study_id}
            participants={participants} aes={aeReports}
            canWrite={['Site Coordinator', 'Investigator', 'Regulatory', 'System Administrator'].includes(userRole?.role)}
            onChanged={() => loadStudyData()} onOpenParticipant={(pid) => { setPanel('participants'); setParticipantView(pid); }} />}

          {/* MONITORING: visits, findings, follow-up letters and action items (Part 62b, Monitoring.tsx) */}
          {panel === 'monitoring' && activeStudy && <Monitoring key={activeStudy.id} studyId={activeStudy.id} studyCode={activeStudy.study_id}
            onChanged={() => void loadStudyData()} />}

          {/* PAYMENTS */}
          {panel === 'payments' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.text }}>Payments</div>
              <div style={{ ...card(), padding: 0, overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
                  {tableHead(['Milestone', 'Amount', 'Due Date', 'Status'])}
                  <tbody>
                    {milestones.length === 0 ? emptyRow(4, 'No payment milestones.') : milestones.map((m, i) => (
                      <tr key={i} style={{ borderBottom: `1px solid ${C.divider}` }}>
                        <td style={{ padding: '10px 14px', fontWeight: 500 }}>{m.milestone_name}</td>
                        <td style={{ padding: '10px 14px', fontWeight: 700, color: C.green }}>${m.amount?.toLocaleString()} {m.currency}</td>
                        <td style={{ padding: '10px 14px', color: C.textMuted }}>{m.due_date ? new Date(m.due_date).toLocaleDateString() : '-'}</td>
                        <td style={{ padding: '10px 14px' }}>{badge(m.status, statusColor(m.status), statusBg(m.status))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TASKS: assigned to study team members (Part 69d, Tasks.tsx) */}
          {panel === 'tasks' && activeStudy && <Tasks key={activeStudy.id} studyId={activeStudy.id} studyCode={activeStudy.study_id} participants={participants}
            onChanged={() => void loadStudyData()} onOpenParticipant={(pid) => { setPanel('participants'); setParticipantView(pid); }} />}

          {/* QUERIES */}
          {panel === 'queries' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.text }}>Monitoring Queries ({openQueries} open)</div>
              <div style={{ ...card(), padding: 0, overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
                  {tableHead(['#', 'Description', 'Priority', 'Assigned To', 'Status', 'Due'])}
                  <tbody>
                    {queries.length === 0 ? emptyRow(6, 'No queries yet.') : queries.map((q, i) => (
                      <tr key={i} style={{ borderBottom: `1px solid ${C.divider}` }}>
                        <td style={{ padding: '10px 14px', fontFamily: 'monospace', color: C.orange, fontSize: '12.5px' }}>{q.query_number || `Q-${String(i + 1).padStart(3, '0')}`}</td>
                        <td style={{ padding: '10px 14px', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }}>{q.description}</td>
                        <td style={{ padding: '10px 14px' }}>{badge(q.priority, priorityColor(q.priority), priorityBg(q.priority))}</td>
                        <td style={{ padding: '10px 14px', color: C.textSec }}>{q.assigned_to_name || '-'}</td>
                        <td style={{ padding: '10px 14px' }}>{badge(q.status, statusColor(q.status), statusBg(q.status))}</td>
                        <td style={{ padding: '10px 14px', color: C.textMuted }}>{q.due_date ? new Date(q.due_date).toLocaleDateString() : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TICKET (Part 62d) */}
          {panel === 'ticket' && <SupportTickets />}

          {/* USER MANAGEMENT */}
          {panel === 'users' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.text }}>User Management</div>
                <button onClick={() => setShowAddUser(true)} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, padding: '9px 18px', background: PRIMARY_BG, color: '#fff', border: 'none', borderRadius: '999px', boxShadow: PRIMARY_SHADOW, cursor: 'pointer' }}><i className="ti ti-plus" style={{ fontSize: '14px' }} />Add User</button>
              </div>

              {userNotice && (
                <div role={userNotice.kind === 'error' ? 'alert' : 'status'} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '12px', borderRadius: '10px', padding: '10px 14px',
                  background: userNotice.kind === 'error' ? C.redLight : userNotice.kind === 'link' ? C.amberLight : C.greenLight, color: userNotice.kind === 'error' ? C.red : userNotice.kind === 'link' ? C.amber : C.green }}>
                  <div style={{ flex: 1 }}>
                    {userNotice.text}
                    {userNotice.link && <input readOnly value={userNotice.link} onFocus={(e) => e.target.select()} aria-label="Invitation link" style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: '6px', fontSize: '12px', padding: '6px 8px', border: '1px solid #F5D9A8', borderRadius: '10px', background: '#fff' }} />}
                  </div>
                  <button onClick={() => setUserNotice(null)} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', lineHeight: 1, color: 'inherit' }}>×</button>
                </div>
              )}

              {/* Role filter pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap' as const, gap: '8px' }}>
                {SITE_ROLES.map(r => {
                  const [c, bg] = ROLE_COLORS[r];
                  const active = roleFilter === r;
                  return (
                    <button key={r} onClick={() => setRoleFilter(active ? null : r)} style={{ fontSize: '12.5px', fontWeight: 600, padding: '5px 12px', borderRadius: '20px', border: active ? `1.5px solid ${c}` : '1.5px solid transparent', background: bg, color: c, cursor: 'pointer' }}>{r}</button>
                  );
                })}
              </div>

              {/* Users table */}
              <div style={{ ...card(), padding: 0, overflow: 'hidden', overflowX: 'auto' as const }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px', minWidth: '1000px' }}>
                  {tableHead(['Name / Email', 'Role', 'Status', 'Added', 'Upload', 'Download', 'Notifications', 'Can Delete', 'Activate / Deactivate'])}
                  <tbody>
                    {users.filter(u => !roleFilter || u.role === roleFilter).length === 0 ? emptyRow(9, 'No users found.') : users.filter(u => !roleFilter || u.role === roleFilter).map((u, i) => {
                      const [rc, rbg] = ROLE_COLORS[u.role] || [C.textMuted, C.bgTert];
                      return (
                        <tr key={u.id || i} style={{ borderBottom: `1px solid ${C.border}` }}>
                          <td style={{ padding: '10px 14px' }}>
                            <div style={{ fontWeight: 600, color: C.text }}>{u.full_name}</div>
                            <div style={{ fontSize: '12.5px', color: C.textMuted }}>{u.email}</div>
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <select value={u.role} onChange={e => updateUser(u.id, { role: e.target.value })} style={{ fontSize: '12.5px', fontWeight: 600, padding: '5px 10px', borderRadius: '20px', border: `1px solid ${rc}`, background: rbg, color: rc, cursor: 'pointer' }}>
                              {SITE_ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                            </select>
                          </td>
                          <td style={{ padding: '10px 14px' }}>{badge(u.status || 'Active', u.status === 'Inactive' ? C.red : u.status === 'Invited' ? C.blue : C.green, u.status === 'Inactive' ? C.redLight : u.status === 'Invited' ? C.blueLight : C.greenLight)}</td>
                          <td style={{ padding: '10px 14px', color: C.textMuted }}>{u.created_at ? new Date(u.created_at).toLocaleDateString() : '-'}</td>
                          {(['can_upload', 'can_download', 'notifications_enabled', 'can_delete'] as const).map(f => (
                            <td key={f} style={{ padding: '10px 14px' }}>
                              <button onClick={() => updateUser(u.id, { [f]: !u[f] })} style={{ fontSize: '12px', fontWeight: 700, padding: '3px 10px', borderRadius: '20px', border: 'none', cursor: 'pointer', color: u[f] ? C.green : C.red, background: u[f] ? C.greenLight : C.redLight }}>{u[f] ? (f === 'notifications_enabled' ? 'ON' : 'YES') : (f === 'notifications_enabled' ? 'OFF' : 'NO')}</button>
                            </td>
                          ))}
                          <td style={{ padding: '10px 14px' }}>
                            <button onClick={() => updateUser(u.id, { status: u.status === 'Inactive' ? 'Active' : 'Inactive' })} style={{ fontSize: '12.5px', fontWeight: 600, color: u.status === 'Inactive' ? C.green : C.red, background: 'none', border: 'none', cursor: 'pointer' }}>{u.status === 'Inactive' ? 'Activate' : 'Deactivate'}</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div style={{ fontSize: '12.5px', color: C.textMuted }}>"Add User" creates the account record and role here. Sending sign-in credentials still needs an invite step; tell me if you want that wired up next.</div>

            </div>
          )}

          {/* STUDY TEAM (Fix 21) */}
          {panel === 'team' && activeStudy && <StudyTeam key={activeStudy.id} studyUuid={activeStudy.id} studyCode={activeStudy.study_id} canManage={canManageStudies} siteUsers={users} />}

          {/* PLACEHOLDER PANELS */}
          {panel === 'messages' && comingSoon('Messages')}

        </main>
      </div>

      {/* MODALS */}

      {showAddParticipant && site && activeStudy && <EnrollDialog siteId={site.id} studyId={activeStudy.id} forms={consentData?.forms ?? []}
        onClose={() => setShowAddParticipant(false)}
        onDone={(code) => { setShowAddParticipant(false); setParticipantNotice(`${code} added in Screening with their signed consent on record.`); void loadStudyData(); }} />}
      {showReconsent && site && activeStudy && consentData && <ReconsentDialog siteId={site.id} studyId={activeStudy.id} forms={consentData.forms}
        participants={participants} data={consentData} onClose={() => setShowReconsent(false)}
        onDone={(n) => { setShowReconsent(false); setParticipantNotice(n === 1 ? '1 participant asked to re-consent.' : `${n} participants asked to re-consent.`); void loadStudyData(); }} />}

      {aeFor && activeStudy && <AeFormDialog studyUuid={activeStudy.id} participants={participants} ae={null} participantId={aeFor}
        onClose={() => setAeFor(null)} onSaved={() => { setAeFor(null); void loadStudyData(); }} />}

      {showNewStudy && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div role="dialog" aria-label="New study" style={{ background: '#FFFFFF', borderRadius: '20px', padding: '24px', width: '100%', maxWidth: '460px', fontFamily: FONT, boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div style={{ fontSize: '19px', fontWeight: 720, letterSpacing: '-0.02em', color: '#1F2B4D' }}>New study</div>
              <button onClick={() => setShowNewStudy(false)} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: '#5F6784' }}>×</button>
            </div>
            {field('Study ID *', input(newStudy.study_id, v => setNewStudy(p => ({ ...p, study_id: v })), 'e.g. T360-101'))}
            {field('Protocol title', input(newStudy.protocol, v => setNewStudy(p => ({ ...p, protocol: v })), 'e.g. A Phase I Study of...'))}
            {field('Sponsor', input(newStudy.sponsor, v => setNewStudy(p => ({ ...p, sponsor: v })), 'e.g. Trial360 OS'))}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>{field('Phase', sel(newStudy.phase, v => setNewStudy(p => ({ ...p, phase: v })), [...SITE360_STUDY_PHASES]))}</div>
              <div>{field('Status', sel(newStudy.status, v => setNewStudy(p => ({ ...p, status: v })), [...SITE360_STUDY_STATUSES]))}</div>
            </div>
            <div style={{ fontSize: '13px', color: '#4A5370', background: '#FDF3EC', borderRadius: '12px', padding: '10px 12px' }}><strong>What happens next:</strong> the study is added to {site.site_name} and appears on the Studies page. Its ISF, participants and checklist start empty.</div>
            {newStudyError && <div role="alert" style={{ marginTop: '10px', fontSize: '13px', color: '#B4232C', background: '#FDECEC', borderRadius: '12px', padding: '10px 12px' }}>{newStudyError}</div>}
            <div style={{ display: 'flex', gap: '8px', marginTop: '18px' }}>
              <button onClick={() => setShowNewStudy(false)} style={{ flex: 1, padding: '11px', border: '1px solid #DDE0E8', borderRadius: '999px', background: '#FFFFFF', color: '#1F2B4D', cursor: 'pointer', fontSize: '14px', fontWeight: 600, fontFamily: FONT }}>Cancel</button>
              <button onClick={addStudy} disabled={creatingStudy || !newStudy.study_id.trim()} style={{ flex: 2, padding: '11px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: '#fff', border: 'none', borderRadius: '999px', cursor: creatingStudy || !newStudy.study_id.trim() ? 'not-allowed' : 'pointer', fontSize: '14px', fontWeight: 600, fontFamily: FONT, opacity: creatingStudy || !newStudy.study_id.trim() ? 0.6 : 1 }}>
                {creatingStudy ? 'Adding...' : 'Add study'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddUser && modal('Add User', () => setShowAddUser(false), (
        <>
          {field('Full Name *', input(newUser.full_name, v => setNewUser(p => ({ ...p, full_name: v })), 'Jane Smith'))}
          {field('Email *', input(newUser.email, v => setNewUser(p => ({ ...p, email: v })), 'jane@site.com', 'email'))}
          {field('Role', sel(newUser.role, v => setNewUser(p => ({ ...p, role: v })), [...SITE_ROLES]))}
          <div style={{ fontSize: '12.5px', color: C.textMuted, padding: '8px 10px', background: C.bg, borderRadius: '8px' }}>This creates the user's record and role. Sign-in credentials are issued separately.</div>
        </>
      ), addUser, addingUser)}

    </div>
  );
}