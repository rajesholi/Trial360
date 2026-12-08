'use client';
// Investigator Site File, rebuilt on the CDISC ISF Reference Model v1.0 (docs/isf/plan.md). One ISF per study per
// site. Reads go through RLS; every change goes through /api/v1/isf/* and ISF database functions.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useFileError } from '../../../lib/files';
import { SITE360_NO_STUDY_ACCESS, pickSite360Study, site360BackHref } from '../../../lib/site360Study';
import { signOutTo, useAccountWatch } from '../../../lib/useAccountWatch';
import AccountNotice from '../AccountNotice';
import SiteSidebar, { type SidebarGroup } from '../SiteSidebar';
import { C, FONT, Notice, errorText, isfApi, type Controls, type IndexData, type IsfRecord, type Item, type Me, type Site, type Study } from './ui';
import IndexPanel from './IndexPanel';
import RecordDialog from './RecordDialog';
import DashboardPanel from './DashboardPanel';
import InspectionsPanel from './InspectionsPanel';
import TrinityPanel from './TrinityPanel';
import {
  AuditPanel, QueriesPanel, RecordsPanel, ReviewsPanel, SettingsPanel, StartIndex,
  type AiSetting, type AuditRow, type IsfConfig, type QueryRow,
} from './Panels';

type Panel = 'dashboard' | 'trinity' | 'index' | 'records' | 'reviews' | 'queries' | 'inspections' | 'audit' | 'archived' | 'settings';
const ISF_NAV: SidebarGroup[] = [
  { label: 'Overview', items: [{ key: 'dashboard', label: 'Dashboard', icon: 'ti-layout-dashboard' }, { key: 'trinity', label: 'Ask Trinity', icon: 'ti-sparkles' }] },
  { label: 'ISF', items: [
    { key: 'index', label: 'ISF Index', icon: 'ti-folders' },
    { key: 'records', label: 'Records', icon: 'ti-files' },
    { key: 'reviews', label: 'Reviews', icon: 'ti-checkup-list' },
    { key: 'queries', label: 'Queries', icon: 'ti-help-circle' },
  ]},
  { label: 'Records control', items: [
    { key: 'inspections', label: 'Inspections', icon: 'ti-user-search' },
    { key: 'audit', label: 'Audit trail', icon: 'ti-lock' },
    { key: 'archived', label: 'Archived', icon: 'ti-archive' },
    { key: 'settings', label: 'Settings', icon: 'ti-adjustments' },
  ]},
];
const RECORD_COLUMNS = 'id, org_id, site_id, study_id, title, status, zone, section, artifact_num, artifact_name, index_item_id, subartifact_code, record_label, paper_location, received_date, effective_date, expiry_date, version, version_no, file_path, file_name, file_size, file_hash, filed_name, comments, uploaded_by, uploaded_by_email, created_at, updated_at, submitted_at, submitted_by_email, approved_at, approved_by_email, archived_at, archived_by, archive_reason, pre_archive_status';

export default function ISFPage() {
  const [panel, setPanel] = useState<Panel>('dashboard');
  const [me, setMe] = useState<Me | null>(null);
  const [site, setSite] = useState<Site | null>(null);
  const [study, setStudy] = useState<Study | null>(null);
  const [data, setData] = useState<IndexData | null>(null);
  const [records, setRecords] = useState<IsfRecord[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [queries, setQueries] = useState<QueryRow[]>([]);
  const [config, setConfig] = useState<IsfConfig>(null);
  const [ai, setAi] = useState<AiSetting>({ filing_suggestions: false, ask_trinity: false, updated_at: null, updated_by_email: null });
  const [controls, setControls] = useState<Controls | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [wrongAccount, setWrongAccount] = useState<string | null>(null);
  // Fix 24: another tab signed in as someone else, or signed out, while the ISF was open.
  const accountChange = useAccountWatch(me?.id);
  const [openRecordId, setOpenRecordId] = useState<string | null>(null);
  // Part 67: a Trinity source opens its record at the cited page.
  const [openPage, setOpenPage] = useState<number | null>(null);
  const [focusItem, setFocusItem] = useState<Item | null>(null);
  // Phase 6c: open requests from inspection-link visitors (badge on Inspections).
  const [openVisitorRequests, setOpenVisitorRequests] = useState(0);
  const [fileError, clearFileError] = useFileError();

  // Open on the view named in the address (?panel=audit), e.g. from the Site360 study dashboard.
  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get('panel');
    const views: Panel[] = ['dashboard', 'trinity', 'index', 'records', 'reviews', 'queries', 'inspections', 'audit', 'archived', 'settings'];
    if (want && (views as string[]).includes(want)) setPanel(want as Panel); // eslint-disable-line react-hooks/set-state-in-effect
  }, []);

  // Who is signed in, their site and the site's studies.
  useEffect(() => {
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) { window.location.href = '/site360/login'; return; }
        const { data: ur } = await supabase.from('user_roles').select('org_id, full_name, role').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle();
        // Signed in, but not as a Site360 user (a TMF360 or platform admin login): say so here instead of sending the
        // person to the Site360 login, which passes a live TMF360 session on to /platform and looks like a dead link.
        const { data: org } = ur ? await supabase.from('organizations').select('type').eq('id', ur.org_id).maybeSingle() : { data: null };
        if (!ur || org?.type !== 'Site') { setWrongAccount(user.email ?? 'this account'); setLoading(false); return; }
        setMe({ id: user.id, email: user.email ?? '', role: ur.role, name: ur.full_name || user.email?.split('@')[0] || '' });
        const { data: s } = await supabase.from('sites').select('id, org_id, site_name, site_code, pi_name, status').eq('org_id', ur.org_id).limit(1).maybeSingle();
        if (!s) { setLoading(false); return; }
        setSite(s as Site);
        const { data: ss } = await supabase.from('site_studies').select('studies(id, study_id, protocol)').eq('site_id', s.id).eq('org_id', ur.org_id);
        const list = (ss ?? []).map((r) => r.studies as unknown as Study).filter(Boolean);
        // Part 61: the ISF opens on the study in the address (?study=<uuid>) chosen in the Site360 workspace.
        const pick = pickSite360Study(list);
        if (pick.denied) { setError(SITE360_NO_STUDY_ACCESS); setLoading(false); return; }
        setStudy(pick.study);
        if (!list.length) setLoading(false);
      } catch (e) { setError(errorText(e)); setLoading(false); }
    })();
  }, []);

  const load = useCallback(async () => {
    if (!site || !study) return;
    try {
      const idx = await isfApi<IndexData>(`/index?site_id=${site.id}&study_id=${study.id}`);
      setError('');
      setData(idx);
      const [rec, aud, s360, qs, cfg, aiRow] = await Promise.all([
        supabase.from('isf_documents').select(RECORD_COLUMNS).eq('site_id', site.id).or(`study_id.eq.${study.id},study_id.is.null`).order('created_at', { ascending: false }).limit(5000),
        supabase.from('isf_audit_trail').select('id, created_at, actor_email, action, document_id, previous_value, new_value, signature_reason')
          .eq('site_id', site.id).or(`study_id.eq.${study.id},study_id.is.null`).order('sequence_no', { ascending: false }).limit(300),
        // Site360 events for this study (activation, safety, delegation, supplies...), shown in the same Audit trail.
        // Read only: the ISF never writes site360_audit_trail.
        supabase.from('site360_audit_trail').select('id, created_at, actor_email, action, entity, old_value, new_value, reason')
          .eq('study_id', study.id).order('created_at', { ascending: false }).limit(300),
        supabase.from('isf_queries').select('id, query_number, description, raised_by_name, assigned_to_name, status, priority, due_date, document_id, response, created_at, resolved_at')
          .eq('site_id', site.id).or(`study_id.eq.${study.id},study_id.is.null`).order('created_at', { ascending: false }),
        supabase.from('isf_config').select('isf_name, pi_name, irb_number, effective_date').eq('site_id', site.id).limit(1).maybeSingle(),
        supabase.from('isf_ai_settings').select('filing_suggestions, ask_trinity, source_documents, updated_at, updated_by_email').eq('site_id', site.id).maybeSingle(),
      ]);
      const failed = [rec, aud, s360, qs].find((r) => r.error);
      if (failed?.error) throw new Error(failed.error.message);
      setRecords((rec.data ?? []) as IsfRecord[]);
      setAudit([
        ...((aud.data ?? []) as Omit<AuditRow, 'source' | 'entity'>[]).map((r) => ({ ...r, source: 'ISF' as const, entity: null })),
        ...(s360.data ?? []).map((r) => ({ id: r.id, created_at: r.created_at, actor_email: r.actor_email, action: r.action, document_id: null,
          previous_value: r.old_value, new_value: r.new_value, signature_reason: r.reason, source: 'Site360' as const, entity: r.entity })),
      ].sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at)));
      setQueries((qs.data ?? []) as QueryRow[]);
      setConfig((cfg.data ?? null) as IsfConfig);
      setAi((aiRow.data as AiSetting | null) ?? { filing_suggestions: false, ask_trinity: false, updated_at: null, updated_by_email: null });
      // Access controls (Settings, Dashboard reminder, locks in the tree) load after the rest so they never hold it up.
      if (idx.index) {
        const { count } = await supabase.from('isf_inspection_requests').select('id', { count: 'exact', head: true }).eq('index_id', idx.index.id).eq('status', 'open');
        setOpenVisitorRequests(count ?? 0);
        setControls(await isfApi<Controls>(`/index/${idx.index.id}/controls`));
      }
    } catch (e) { setError(errorText(e)); }
    setLoading(false);
  }, [site, study]);

  // Load after the render that picked the study (load's state updates then happen outside the effect body).
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const signOut = () => signOutTo('/site360/login');

  if (wrongAccount) return <AccountNotice kind="not-site360" email={wrongAccount} />;
  if (loading && !data) return <Centered>Loading ISF…</Centered>;
  if (!site || !me) return <Centered>No site found for your account. <a href="/site360" style={{ color: C.orange }}>Back to Site360</a></Centered>;
  if (!study) return <Centered>{error || 'This site has no studies yet. Add the study in Site360, then open the ISF again.'} <a href="/site360" style={{ color: C.orange }}>Go to Studies</a></Centered>;

  const all = (data?.zones ?? []).flatMap((z) => z.sections.flatMap((s) => s.artifacts.flatMap((a) => a.items)));
  const reviewCount = records.filter((r) => r.status === 'Under Review').length + all.filter((i) => (i.na_proposed_by && i.applicability === 'Applicable') || i.reassess_due).length;
  const openRecord = records.find((r) => r.id === openRecordId) ?? null;

  // House design top bar (docs/design-system.md, ISF-D36); the sidebar is the Site360 glass sidebar.
  // Top bar pill, as Site360's hdrBtn (app/site360/page.tsx): 34px, navy text, white with a clear rim.
  const hdrBtn: React.CSSProperties = { height: '34px', fontSize: '13.5px', fontWeight: 600, fontFamily: FONT, color: C.text, background: C.white, border: '1.5px solid #DDE0E8', borderRadius: '999px', padding: '0 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', textDecoration: 'none', boxSizing: 'border-box' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: C.bg, fontFamily: FONT, color: C.text }}>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <link rel="stylesheet" href="/fonts/fonts.css" />
      {accountChange && <AccountNotice kind={accountChange.kind} email={accountChange.kind === 'switched' ? accountChange.email : null} wasEmail={me.email} />}
      {/* Top bar in the Site360 look (owner 2026-12-05): 56px frosted glass, 34px pills. Fits at 1366px: the subtitle hides
          below 1500px and the long email truncates (full value on hover). */}
      <style>{`@media (max-width:1499px){[data-isf-sub]{display:none}}`}</style>
      <header style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '0 20px', height: '56px', borderBottom: '1px solid rgba(31,43,77,.06)', background: 'linear-gradient(90deg,rgba(255,247,241,.95) 0%,rgba(255,255,255,.82) 42%,rgba(255,255,255,.74) 100%)', backdropFilter: 'blur(12px) saturate(1.8)', WebkitBackdropFilter: 'blur(12px) saturate(1.8)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.95), 0 14px 32px -22px rgba(31,43,77,.40), 0 2px 6px -4px rgba(31,43,77,.10)', flexShrink: 0, color: C.text, position: 'relative', zIndex: 30 }}>
        <a href={site360BackHref(study.id)} aria-label="Back to Site360" style={{ display: 'flex', alignItems: 'center', gap: '12px', textDecoration: 'none', flexShrink: 0 }}>
          <img src="/images/home/logo-mark.png" alt="" width={32} height={28} style={{ width: '32px', height: 'auto', display: 'block' }} />
          <span style={{ fontSize: '21px', fontWeight: 700, color: C.text, letterSpacing: '-0.02em' }}>ISF<span style={{ color: C.brand }}>360</span></span>
        </a>
        <span data-isf-sub="" style={{ fontSize: '12.5px', color: C.textMuted, whiteSpace: 'nowrap' }}>Investigator Site File</span>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <a href={site360BackHref(study.id)} style={hdrBtn}><i className="ti ti-arrow-left" style={{ fontSize: '15px' }} />Back to {study.study_id}</a>
          <span aria-label="Study" style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginLeft: '4px', whiteSpace: 'nowrap', minWidth: 0 }}>
            <span style={{ fontSize: '15px', fontWeight: 700, color: C.text, letterSpacing: '-0.01em' }}>{study.study_id}</span>
            {study.protocol && <span title={study.protocol} style={{ fontSize: '12.5px', color: C.textMuted, maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis' }}>{study.protocol}</span>}
          </span>
          <span style={{ fontSize: '12.5px', padding: '4px 12px', borderRadius: '999px', background: C.orangeLight, color: C.orange, fontWeight: 700, border: '1px solid rgba(241,89,15,.25)', whiteSpace: 'nowrap' }}>{site.site_name}{site.site_code ? ` (${site.site_code})` : ''}</span>
          <span title={`${me.email} · ${me.role}`} style={{ ...hdrBtn, cursor: 'default' }}><i className="ti ti-user-circle" style={{ fontSize: '16px' }} /><span style={{ maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.email}</span><span style={{ color: C.textMuted, fontWeight: 500 }}>· {me.role}</span></span>
          <button type="button" onClick={signOut} style={{ height: '34px', fontSize: '13.5px', fontWeight: 600, fontFamily: FONT, color: C.white, background: C.orange, border: 'none', borderRadius: '999px', padding: '0 18px', cursor: 'pointer', whiteSpace: 'nowrap', boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>Sign out</button>
        </div>
      </header>

      {fileError && <div style={{ padding: '10px 24px 0' }}><Notice kind="error" onClose={clearFileError}>{fileError}</Notice></div>}
      {error && <div style={{ padding: '10px 24px 0' }}><Notice kind="error" onClose={() => setError('')}>{error}</Notice></div>}

      {data && !data.index ? (
        <main style={{ flex: 1, overflowY: 'auto', padding: '24px' }}>
          <StartIndex site={site} study={study} me={me} start={async () => { await isfApi('/index', { site_id: site.id, study_id: study.id }); await load(); setPanel('index'); }} />
        </main>
      ) : data?.index ? (
        <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
          {/* The Site360 glass sidebar (look and fold only; owner 2026-12-05). */}
          <SiteSidebar label="ISF navigation" search={false} groups={ISF_NAV} active={panel}
            badge={(k) => k === 'records' ? records.filter((r) => r.status === 'Draft').length : k === 'reviews' ? reviewCount : k === 'queries' ? queries.filter((q) => q.status === 'Open').length : k === 'inspections' ? openVisitorRequests : 0}
            onSelect={(i) => { setPanel(i.key as Panel); if (i.key !== 'index') setFocusItem(null); }} />
          <main style={{ flex: 1, overflow: panel === 'index' ? 'hidden' : 'auto', padding: '24px' }}>
            {panel === 'dashboard' && <DashboardPanel data={data} records={records} audit={audit} site={site} study={study} me={me} go={setPanel} nextReviewDue={controls?.next_review_due ?? null}
              openRecord={(r) => setOpenRecordId(r.id)} openItem={(i) => { setFocusItem(i); setPanel('index'); }}
              startReassessment={async (reason) => { await isfApi(`/index/${data.index!.id}/items`, { action: 'start_reassessment', reason }); await load(); }} />}
            {panel === 'trinity' && <TrinityPanel key={study.id} site={site} study={study} me={me} goSettings={() => setPanel('settings')}
              openRecord={(id, page) => { setOpenPage(page); setOpenRecordId(id); }} />}
            {panel === 'index' && <IndexPanel key={`${study.id}-${focusItem?.id ?? ''}`} data={data} records={records} site={site} study={study} me={me} onChanged={load}
              openRecord={(r) => setOpenRecordId(r.id)} focus={focusItem} aiOn={ai.filing_suggestions} restrictions={controls?.restrictions} />}
            {panel === 'records' && <RecordsPanel records={records} data={data} openRecord={(r) => setOpenRecordId(r.id)} />}
            {panel === 'reviews' && <ReviewsPanel data={data} records={records} me={me} openRecord={(r) => setOpenRecordId(r.id)} openItem={(i) => { setFocusItem(i); setPanel('index'); }} />}
            {panel === 'queries' && <QueriesPanel queries={queries} site={site} study={study} me={me} records={records} onChanged={load} />}
            {panel === 'inspections' && <InspectionsPanel data={data} records={records} me={me} study={study} controls={controls} onCountChange={setOpenVisitorRequests} />}
            {panel === 'audit' && <AuditPanel rows={audit} site={site} records={records} />}
            {panel === 'archived' && <RecordsPanel records={records} data={data} openRecord={(r) => setOpenRecordId(r.id)} archivedOnly />}
            {panel === 'settings' && <SettingsPanel site={site} study={study} config={config} data={data} me={me} ai={ai} controls={controls} onChanged={load} />}
          </main>
        </div>
      ) : <Centered>Could not load the ISF.</Centered>}

      {openRecord && data?.zones && <RecordDialog record={openRecord} zones={data.zones} me={me} page={openPage} onClose={() => { setOpenRecordId(null); setOpenPage(null); }} onChanged={load} />}
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT, background: C.bg, color: C.textSec, fontSize: '14px', padding: '20px', textAlign: 'center' }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <div>{children}</div>
    </div>
  );
}
