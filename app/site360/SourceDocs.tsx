'use client';
// Part 68 (docs/part68-plan.md): Site360 source document builder. One plan per study at this site, kept in versions:
// the draft is edited here (schedule grid of visits x assessments, assessments with their fields), saved whole through
// /api/v1/site360/source-docs; the PI approves with a password re-check; approved worksheets are downloaded as PDF or
// filed into the ISF (Site Level Source Data Worksheet). AI-drafted items (68c) are labelled until a person checks them.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, authHeaders } from '../../lib/api/client';
import {
  ASSESSMENT_LIBRARY, FIELD_TYPES, FIELD_TYPE_LABEL, TASK_CODES, VISIT_KINDS, VISIT_KIND_LABEL, contentProblems, fromLibrary, newKey, timingText,
  type Assessment, type Content, type Field, type FieldType, type Schedule, type Visit, type VisitKind,
} from '../../lib/site360/sourceDocs';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  orange: '#C9470A', peach: '#FDF3EC', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC',
  amber: '#93590A', amberBg: '#FFF4E0', blue: '#2349A8', blueBg: '#EAF0FD', purple: '#5B3FB0', purpleBg: '#F1EDFB', white: '#FFFFFF',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const primaryBtn = (off = false): React.CSSProperties => ({ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap' });
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '8px 14px', background: C.white, color: C.ink, border: '1px solid #DDE0E8', borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '6px' };
const smallBtn: React.CSSProperties = { ...secondaryBtn, padding: '5px 10px', fontSize: '12px' };
const iconBtn: React.CSSProperties = { background: 'none', border: 'none', cursor: 'pointer', color: C.inkFaint, padding: '4px', fontSize: '15px', display: 'inline-flex' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '14px', fontFamily: FONT, padding: '9px 12px', border: '1px solid #CBD0DB', borderRadius: '12px', background: C.white, color: C.ink };
const cellInput: React.CSSProperties = { ...inputStyle, fontSize: '13px', padding: '6px 9px', borderRadius: '9px' };
const labelStyle: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: 700, color: C.ink, margin: '12px 0 5px' };
const th: React.CSSProperties = { textAlign: 'left', padding: '10px 12px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', whiteSpace: 'nowrap', background: C.head };
const td: React.CSSProperties = { padding: '9px 12px', fontSize: '13.5px', color: C.inkSoft, borderTop: `1px solid ${C.lineSoft}`, verticalAlign: 'middle' };
const pill = (text: string, color: string, bg: string) => <span style={{ fontSize: '12px', fontWeight: 600, color, background: bg, borderRadius: '999px', padding: '3px 10px', whiteSpace: 'nowrap' }}>{text}</span>;

type VersionStatus = 'draft' | 'approved' | 'retired' | 'discarded';
type Version = {
  id: string; plan_id: string; version_no: number; status: VersionStatus; protocol_label: string | null; protocol_record_id: string | null; crf_record_id: string | null;
  content: Content; row_version: number; ai_draft_id: string | null; created_by_email: string | null; created_at: string; updated_by_email: string | null; updated_at: string;
  approved_by_email: string | null; approved_at: string | null; retired_at: string | null; discarded_at: string | null; discard_reason: string | null;
};
type IsfRecord = { id: string; title: string; subartifact_code: string; status: string; version_no: number | null };
type Filing = { id: string; version_id: string; visit_key: string; isf_record_id: string; file_hash: string; filed_by_email: string | null; filed_at: string };
type State = {
  site: { id: string; name: string; code: string | null; pi: string | null };
  plan: { id: string; name: string; created_by_email: string | null; created_at: string } | null;
  versions: Version[]; filings: Filing[];
  can: { write: boolean; approve: boolean };
  isf: { ready: boolean; reason: string | null; protocols: IsfRecord[]; crfs: IsfRecord[] };
  ai: { enabled: boolean };
};
type Meta = { protocol_label: string; protocol_record_id: string | null; crf_record_id: string | null };

const STATUS_PILL: Record<VersionStatus, [string, string, string]> = {
  draft: ['Draft', C.amber, C.amberBg], approved: ['Approved', C.green, C.greenBg], retired: ['Retired', C.inkSoft, C.lineSoft], discarded: ['Discarded', C.inkSoft, C.lineSoft],
};
const TASK_LABEL: Record<string, string> = {
  consent: 'Consent', eligibility: 'Eligibility', medical_history: 'Medical history', physical_exam: 'Physical exam', vitals: 'Vital signs', ecg: 'ECG',
  sample_collection: 'Sample collection', sample_processing: 'Sample processing', ip_dispensing: 'Study drug dispensing', ip_accountability: 'Study drug accountability',
  ae_assessment: 'AE assessment', crf_entry: 'CRF entry', questionnaires: 'Questionnaires', scheduling: 'Scheduling', other: 'Other',
};
const when = (d: string | null) => (d ? new Date(d).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
/** Editing an AI-drafted item counts as a person checking it. */
const touched = <T extends { ai?: { pages: number[]; confirmed: boolean; note?: string } }>(x: T): T => (x.ai && !x.ai.confirmed ? { ...x, ai: { ...x.ai, confirmed: true } } : x);
const move = <T,>(list: T[], i: number, d: -1 | 1): T[] => { const j = i + d; if (j < 0 || j >= list.length) return list; const c = [...list]; [c[i], c[j]] = [c[j], c[i]]; return c; };

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
async function downloadPdf(versionId: string, visit?: string) {
  const res = await fetch(`/api/v1/site360/source-docs/versions/${versionId}/pdf${visit ? `?visit=${encodeURIComponent(visit)}` : ''}`, { headers: await authHeaders() });
  if (!res.ok) { const b = await res.json().catch(() => null); throw new Error(b?.error?.message ?? 'The PDF could not be made'); }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'source-documents.pdf';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export default function SourceDocs({ studyUuid, studyCode }: { studyUuid: string; studyCode: string }) {
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [meta, setMeta] = useState<Meta>({ protocol_label: '', protocol_record_id: null, crf_record_id: null });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<'schedule' | 'assessments' | 'history'>('schedule');
  const [dialog, setDialog] = useState<null | { kind: 'visit'; key: string | null } | { kind: 'approve' } | { kind: 'discard' } | { kind: 'file' } | { kind: 'ai' } | { kind: 'quick' }>(null);

  const load = useCallback(async (keepSelection?: string | null) => {
    try {
      const s = await apiFetch<State>(`/site360/source-docs?study=${studyUuid}`);
      setLoadError(''); setState(s);
      const pick = s.versions.find((v) => v.id === keepSelection) ?? s.versions.find((v) => v.status === 'draft') ?? s.versions.find((v) => v.status === 'approved') ?? s.versions[0] ?? null;
      setSelectedId(pick?.id ?? null);
      setContent(pick ? structuredClone(pick.content) : null);
      setMeta({ protocol_label: pick?.protocol_label ?? '', protocol_record_id: pick?.protocol_record_id ?? null, crf_record_id: pick?.crf_record_id ?? null });
      setDirty(false);
    } catch (e) { setLoadError((e as Error).message); }
  }, [studyUuid]);
  useEffect(() => { void Promise.resolve().then(() => load()); }, [load]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const version = state?.versions.find((v) => v.id === selectedId) ?? null;
  const editable = !!version && version.status === 'draft' && !!state?.can.write;
  const draft = state?.versions.find((v) => v.status === 'draft') ?? null;
  const problems = useMemo(() => (content ? contentProblems(content, true) : []), [content]);

  function edit(fn: (c: Content) => Content) { if (!content || !editable) return; setContent(fn(content)); setDirty(true); setNotice(''); }
  function editMeta(m: Partial<Meta>) { if (!editable) return; setMeta({ ...meta, ...m }); setDirty(true); setNotice(''); }
  function select(id: string) {
    if (dirty) { setErr('Save or undo your changes before opening another version.'); return; }
    const v = state?.versions.find((x) => x.id === id);
    if (!v) return;
    setSelectedId(id); setContent(structuredClone(v.content));
    setMeta({ protocol_label: v.protocol_label ?? '', protocol_record_id: v.protocol_record_id, crf_record_id: v.crf_record_id });
    setErr(''); setNotice(''); setTab('schedule');
  }

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label); setErr(''); setNotice('');
    try { await fn(); } catch (e) { setErr((e as Error).message); }
    setBusy('');
  }
  const save = () => run('save', async () => {
    if (!version || !content) return;
    const r = await apiFetch<{ version: Version; problems: string[] }>(`/site360/source-docs/versions/${version.id}`, {
      method: 'PUT', body: JSON.stringify({ content, row_version: version.row_version, ...meta }),
    });
    await load(r.version.id);
    setNotice('Draft saved.');
  });
  const [rulesKey, setRulesKey] = useState(0);
  const undo = () => { if (version) { setRulesKey((k) => k + 1); setContent(structuredClone(version.content)); setMeta({ protocol_label: version.protocol_label ?? '', protocol_record_id: version.protocol_record_id, crf_record_id: version.crf_record_id }); setDirty(false); setErr(''); } };

  if (loadError) return <Shell><div role="alert" style={{ ...card, padding: '16px', color: C.red, fontSize: '14px' }}>Could not load source documents: {loadError}</div></Shell>;
  if (!state) return <Shell><div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>Loading source documents...</div></Shell>;
  const aiDone = async (r: AiResult) => {
    setDialog(null);
    await load(r.version.id);
    setNotice(`AI draft ready (version ${r.version.version_no}): ${count(r.visits, 'visit')}, ${count(r.assessments, 'assessment')}${r.to_check ? `, ${count(r.to_check, 'point')} to check` : ''}. Check every item marked AI draft against the protocol pages shown, then ask the PI to approve.${r.crf_skipped ? ' The sample CRF was not read because its text is not available yet.' : ''}`);
  };
  if (!state.plan) return <Shell><StartCard studyUuid={studyUuid} studyCode={studyCode} canWrite={state.can.write} ai={state.ai.enabled ? state.isf : null} onDone={() => load()} onAiDone={aiDone} /></Shell>;

  const filingsFor = (vid: string) => state.filings.filter((f) => f.version_id === vid);
  return (
    <Shell right={version && pill(`${STATUS_PILL[version.status][0]} · version ${version.version_no}`, STATUS_PILL[version.status][1], STATUS_PILL[version.status][2])}>
      {notice && <div role="status" style={{ fontSize: '13px', color: C.green, background: C.greenBg, borderRadius: '12px', padding: '10px 14px' }}>{notice}</div>}
      {err && <div role="alert" style={{ fontSize: '13px', color: C.red, background: C.redBg, borderRadius: '12px', padding: '10px 14px' }}>{err}</div>}

      {/* Action bar */}
      <div style={{ ...card, padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '220px' }}>
          <div style={{ fontSize: '15px', fontWeight: 700, color: C.ink }}>{state.plan.name}</div>
          <div style={{ fontSize: '12.5px', color: C.inkFaint, marginTop: '2px' }}>
            {version ? (version.status === 'approved' ? `Approved ${when(version.approved_at)} by ${version.approved_by_email}` : version.status === 'draft' ? `Draft, last saved ${when(version.updated_at)} by ${version.updated_by_email ?? '-'}` : version.status === 'retired' ? `Retired ${when(version.retired_at)}` : `Discarded: ${version.discard_reason ?? ''}`) : 'No version'}
            {version && content ? ` · ${count(content.visits.length, "visit")}, ${count(content.assessments.length, "assessment")}` : ''}
          </div>
        </div>
        {editable && dirty && <button onClick={undo} style={secondaryBtn}>Undo changes</button>}
        {editable && <button onClick={() => void save()} disabled={!dirty || busy === 'save'} style={primaryBtn(!dirty || busy === 'save')}>{busy === 'save' ? 'Saving...' : dirty ? 'Save draft' : 'Saved'}</button>}
        {version && content && content.visits.length > 0 && content.assessments.length > 0 && (
          <button onClick={() => void run('pdf', () => downloadPdf(version.id))} disabled={busy === 'pdf' || dirty} title={dirty ? 'Save first' : undefined} style={{ ...secondaryBtn, opacity: dirty ? 0.6 : 1 }}>
            <i className="ti ti-file-type-pdf" aria-hidden="true" />{busy === 'pdf' ? 'Making PDF...' : version.status === 'approved' ? 'Download worksheets' : 'Preview worksheets'}
          </button>
        )}
        {version?.status === 'draft' && state.can.approve && <button onClick={() => setDialog({ kind: 'approve' })} disabled={dirty} title={dirty ? 'Save first' : undefined} style={{ ...primaryBtn(dirty) }}>Approve (PI)</button>}
        {version?.status === 'draft' && state.can.write && <button onClick={() => setDialog({ kind: 'discard' })} disabled={dirty} style={{ ...secondaryBtn, color: C.red, opacity: dirty ? 0.6 : 1 }}>Discard draft</button>}
        {version?.status === 'approved' && state.can.write && content && content.assessments.length > 0 && <button onClick={() => setDialog({ kind: 'file' })} style={primaryBtn()}>File to ISF</button>}
        {!draft && state.can.write && state.ai.enabled && <button onClick={() => setDialog({ kind: 'ai' })} style={secondaryBtn}><i className="ti ti-sparkles" aria-hidden="true" />Draft with AI</button>}
        {!draft && state.can.write && <button onClick={() => void run('new', async () => { const v = await apiFetch<Version>(`/site360/source-docs/plans/${state.plan!.id}/new-draft`, { method: 'POST' }); await load(v.id); setNotice(`Draft version ${v.version_no} started from the latest version. Make your changes, then ask the PI to approve it.`); })} disabled={busy === 'new'} style={secondaryBtn}><i className="ti ti-pencil-plus" aria-hidden="true" />New draft</button>}
      </div>

      {version?.status === 'draft' && !state.can.approve && state.can.write && (
        <div style={{ fontSize: '13px', color: C.inkSoft, background: C.peach, borderRadius: '12px', padding: '10px 14px' }}>
          <strong>What happens next:</strong> when the draft is ready, ask the study&apos;s PI to open this page and approve it. Only approved worksheets print without the DRAFT mark and can be filed in the ISF.
        </div>
      )}
      {!state.can.write && <div style={{ fontSize: '13px', color: C.inkSoft, background: C.lineSoft, borderRadius: '12px', padding: '10px 14px' }}>Your role can view the source documents but not change them.</div>}
      {version?.status === 'approved' && draft && <div style={{ fontSize: '13px', color: C.amber, background: C.amberBg, borderRadius: '12px', padding: '10px 14px' }}>A newer draft (version {draft.version_no}) is being prepared. <button onClick={() => select(draft.id)} style={{ ...smallBtn, marginLeft: '6px' }}>Open draft</button></div>}

      {/* Protocol */}
      {content && (
        <div style={{ ...card, padding: '14px 18px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
          <div>
            <label htmlFor="sd-proto" style={{ ...labelStyle, marginTop: 0 }}>Protocol (from the ISF)</label>
            <select id="sd-proto" value={meta.protocol_record_id ?? ''} disabled={!editable} onChange={(e) => editMeta({ protocol_record_id: e.target.value || null })} style={inputStyle}>
              <option value="">Not chosen</option>
              {state.isf.protocols.map((r) => <option key={r.id} value={r.id}>{r.title} (v{r.version_no ?? 1}, {r.status})</option>)}
            </select>
            {state.isf.protocols.length === 0 && <div style={{ fontSize: '12px', color: C.inkFaint, marginTop: '4px' }}>File the protocol in the ISF (Protocol, 02.04.01) to choose it here.</div>}
          </div>
          <div>
            <label htmlFor="sd-label" style={{ ...labelStyle, marginTop: 0 }}>Protocol version shown on worksheets</label>
            <input id="sd-label" value={meta.protocol_label} disabled={!editable} maxLength={120} onChange={(e) => editMeta({ protocol_label: e.target.value })} placeholder="For example: v3.0, 12-Oct-2026" style={inputStyle} />
          </div>
          <div>
            <label htmlFor="sd-crf" style={{ ...labelStyle, marginTop: 0 }}>Sample CRF (optional)</label>
            <select id="sd-crf" value={meta.crf_record_id ?? ''} disabled={!editable} onChange={(e) => editMeta({ crf_record_id: e.target.value || null })} style={inputStyle}>
              <option value="">Not chosen</option>
              {state.isf.crfs.map((r) => <option key={r.id} value={r.id}>{r.title} (v{r.version_no ?? 1}, {r.status})</option>)}
            </select>
          </div>
        </div>
      )}

      {/* Before approval */}
      {version?.status === 'draft' && content && problems.length > 0 && (
        <div style={{ ...card, padding: '12px 18px', borderColor: '#F5D9A8' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, color: C.amber }}>Before approval ({problems.length})</div>
          <ul style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '13px', color: C.inkSoft }}>{problems.slice(0, 8).map((p, i) => <li key={i}>{p}</li>)}</ul>
          {problems.length > 8 && <div style={{ fontSize: '12px', color: C.inkFaint, marginTop: '4px' }}>and {problems.length - 8} more</div>}
        </div>
      )}
      {content?.uncertain && content.uncertain.length > 0 && version?.status === 'draft' && (
        <div style={{ ...card, padding: '12px 18px', borderColor: '#DCD3F5' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, color: C.purple }}>The AI was not sure about ({content.uncertain.length})</div>
          <ul style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '13px', color: C.inkSoft }}>{content.uncertain.map((u, i) => <li key={i}>{u.text}{u.page ? ` (protocol page ${u.page})` : ''}</li>)}</ul>
        </div>
      )}

      {/* Tabs */}
      <div role="tablist" style={{ display: 'flex', gap: '6px' }}>
        {([['schedule', 'Schedule'], ['assessments', 'Assessments and fields'], ['history', 'Versions and filing']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} style={{ ...secondaryBtn, ...(tab === k ? { background: C.peach, color: C.orange, border: '1px solid rgba(241,89,15,.45)' } : {}) }}>{l}</button>
        ))}
      </div>

      {content && tab === 'schedule' && <ScheduleRules key={`${version?.id}-${rulesKey}-${content.visits.length ? 1 : 0}`} content={content} editable={editable} onEdit={edit} onQuick={() => setDialog({ kind: 'quick' })} />}
      {content && tab === 'schedule' && <ScheduleGrid content={content} editable={editable} onEdit={edit} onVisit={(key) => setDialog({ kind: 'visit', key })} onAssessments={() => setTab('assessments')} versionId={content.assessments.length ? version?.id ?? null : null} dirty={dirty} onPdf={(k) => version && void run('pdf', () => downloadPdf(version.id, k))} />}
      {content && tab === 'assessments' && <AssessmentEditor content={content} editable={editable} onEdit={edit} />}
      {tab === 'history' && (
        <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Version</th><th style={th}>Status</th><th style={th}>Details</th><th style={th}>Filed in ISF</th><th style={th}></th></tr></thead>
            <tbody>
              {state.versions.map((v) => {
                const f = filingsFor(v.id);
                return (
                  <tr key={v.id} style={{ background: v.id === selectedId ? '#FFFBF7' : undefined }}>
                    <td style={td}>v{v.version_no}</td>
                    <td style={td}>{pill(STATUS_PILL[v.status][0], STATUS_PILL[v.status][1], STATUS_PILL[v.status][2])}</td>
                    <td style={{ ...td, fontSize: '12.5px' }}>
                      {v.status === 'approved' || v.status === 'retired' ? `Approved ${when(v.approved_at)} by ${v.approved_by_email}` : `Started ${when(v.created_at)} by ${v.created_by_email}`}
                      {v.ai_draft_id && ' · drafted by AI'}{v.status === 'retired' && ` · retired ${when(v.retired_at)}`}{v.status === 'discarded' && ` · discarded: ${v.discard_reason}`}
                    </td>
                    <td style={{ ...td, fontSize: '12.5px' }}>{f.length ? `${count(new Set(f.map((x) => x.visit_key)).size, "visit")}, ${when(f[0].filed_at)}` : '-'}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{v.id !== selectedId && <button onClick={() => select(v.id)} style={smallBtn}>Open</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div style={{ padding: '10px 14px', fontSize: '12.5px', color: C.inkFaint, borderTop: `1px solid ${C.lineSoft}` }}>
            Filed worksheets are in the ISF under Site Level Source Data Worksheet (13.03.03). <a href={`/site360/isf?study=${studyUuid}`} style={{ color: C.orange, fontWeight: 600 }}>Open the ISF</a>
          </div>
        </div>
      )}

      {dialog?.kind === 'visit' && content && (
        <VisitDialog content={content} visitKey={dialog.key} editable={editable} onClose={() => setDialog(null)}
          onSave={(v) => { edit((c) => ({ ...c, visits: dialog.key ? c.visits.map((x) => (x.key === dialog.key ? touched(v) : x)) : [...c.visits, v] })); setDialog(null); }}
          onDelete={() => { edit((c) => ({ ...c, visits: c.visits.filter((x) => x.key !== dialog.key) })); setDialog(null); }} />
      )}
      {dialog?.kind === 'quick' && content && editable && <QuickSetupDialog onClose={() => setDialog(null)}
        onApply={(visits, schedule) => { edit((c) => ({ ...c, visits, schedule })); setDialog(null); setNotice(`${count(visits.length, 'visit')} added from Quick setup. Check them, add assessments if you want worksheets, press Save draft, then ask the PI to approve.`); }} />}
      {dialog?.kind === 'approve' && version && <ApproveDialog version={version} problems={problems} onClose={() => setDialog(null)} onDone={async () => { setDialog(null); await load(version.id); setNotice(content && content.assessments.length === 0 ? `Version ${version.version_no} approved. Participants' visit dates now show on the participant list and Visits & follow-ups.` : `Version ${version.version_no} approved. The worksheets can now be downloaded without the DRAFT mark and filed in the ISF. Participants' visit dates follow this version's schedule rules.`); }} />}
      {dialog?.kind === 'discard' && version && <DiscardDialog version={version} onClose={() => setDialog(null)} onDone={async () => { setDialog(null); await load(null); setNotice(`Draft version ${version.version_no} discarded.`); }} />}
      {dialog?.kind === 'ai' && <AiDialog studyUuid={studyUuid} name={null} isf={state.isf} onClose={() => setDialog(null)} onDone={aiDone} />}
      {dialog?.kind === 'file' && version && content && <FileDialog version={version} content={content} isf={state.isf} filed={filingsFor(version.id)} onClose={() => setDialog(null)} onDone={async (n) => { setDialog(null); await load(version.id); setNotice(`${n} worksheet${n === 1 ? '' : 's'} filed in the ISF as Draft records. Review and approve them in the ISF.`); }} />}
    </Shell>
  );
}

function Shell({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: FONT }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
        <div style={{ flex: 1 }}>
          <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.ink }}>Source documents</h1>
          <div style={{ fontSize: '14px', color: C.inkSoft, marginTop: '4px' }}>The worksheets staff fill in at each visit, built from the protocol&apos;s schedule of assessments and approved by the PI.</div>
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

function StartCard({ studyUuid, studyCode, canWrite, ai, onDone, onAiDone }: { studyUuid: string; studyCode: string; canWrite: boolean; ai: State['isf'] | null; onDone: () => void; onAiDone: (r: AiResult) => void }) {
  const [name, setName] = useState(`Source documents ${studyCode}`);
  const [aiOpen, setAiOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const start = async () => {
    setBusy(true); setErr('');
    try { await apiFetch('/site360/source-docs', { method: 'POST', body: JSON.stringify({ study: studyUuid, name: name.trim() }) }); onDone(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div style={{ ...card, padding: '24px', maxWidth: '640px' }}>
      <div style={{ fontSize: '17px', fontWeight: 700, color: C.ink }}>No source documents for this study yet</div>
      <div style={{ fontSize: '14px', color: C.inkSoft, marginTop: '6px', lineHeight: 1.5 }}>
        Add the study&apos;s visits and the assessments done at each one. Start from the library of common assessments (vital signs, ECG, labs, consent and more) and change them to match the protocol and CRF.
      </div>
      {canWrite ? (<>
        <label htmlFor="sd-name" style={labelStyle}>Name</label>
        <input id="sd-name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} style={inputStyle} />
        <div style={{ fontSize: '13px', color: C.inkSoft, background: C.peach, borderRadius: '12px', padding: '10px 12px', marginTop: '14px' }}>
          <strong>What happens next:</strong> an empty draft (version 1) is created. You build it here; the study&apos;s PI approves it; then you print the worksheets or file them in the ISF.
        </div>
        {err && <div role="alert" style={{ marginTop: '10px', fontSize: '13px', color: C.red, background: C.redBg, borderRadius: '12px', padding: '10px 12px' }}>{err}</div>}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '14px' }}>
          <button onClick={() => void start()} disabled={busy || name.trim().length < 2} style={primaryBtn(busy || name.trim().length < 2)}>{busy ? 'Starting...' : 'Start source documents'}</button>
          {ai && <button onClick={() => setAiOpen(true)} disabled={busy || name.trim().length < 2} style={{ ...secondaryBtn, opacity: busy || name.trim().length < 2 ? 0.6 : 1 }}><i className="ti ti-sparkles" aria-hidden="true" />Draft with AI from the protocol</button>}
        </div>
        {aiOpen && ai && <AiDialog studyUuid={studyUuid} name={name.trim()} isf={ai} onClose={() => setAiOpen(false)} onDone={onAiDone} />}
      </>) : <div style={{ fontSize: '13px', color: C.inkFaint, marginTop: '12px' }}>Your role can view source documents but not start them.</div>}
    </div>
  );
}

const AiTag = ({ ai }: { ai?: { pages: number[]; confirmed: boolean } }) => !ai ? null : ai.confirmed
  ? <span title="Drafted by AI, checked by a person" style={{ fontSize: '11px', color: C.green, fontWeight: 600 }}><i className="ti ti-check" aria-hidden="true" /> checked</span>
  : <span title="Drafted by AI. Check it against the protocol" style={{ fontSize: '11px', fontWeight: 600, color: C.purple, background: C.purpleBg, borderRadius: '999px', padding: '2px 8px', whiteSpace: 'nowrap' }}>AI draft{ai.pages.length ? `, p ${ai.pages.join(', ')}` : ''}</span>;

function ScheduleGrid({ content, editable, onEdit, onVisit, onAssessments, versionId, dirty, onPdf }: {
  content: Content; editable: boolean; onEdit: (fn: (c: Content) => Content) => void; onVisit: (key: string | null) => void; onAssessments: () => void;
  versionId: string | null; dirty: boolean; onPdf: (visitKey: string) => void;
}) {
  const toggle = (vk: string, ak: string) => onEdit((c) => ({
    ...c, visits: c.visits.map((v) => {
      if (v.key !== vk) return v;
      if (v.assessments.includes(ak)) return touched({ ...v, assessments: v.assessments.filter((k) => k !== ak) });
      // Keep the visit's assessments in the order of the assessment list.
      const order = c.assessments.map((a) => a.key);
      return touched({ ...v, assessments: [...v.assessments, ak].sort((a, b) => order.indexOf(a) - order.indexOf(b)) });
    }),
  }));
  if (!content.visits.length && !content.assessments.length) {
    return (
      <div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>
        No visits or assessments yet.
        {editable && <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '12px' }}>
          <button onClick={() => onVisit(null)} style={secondaryBtn}><i className="ti ti-plus" aria-hidden="true" />Add a visit</button>
          <button onClick={onAssessments} style={secondaryBtn}><i className="ti ti-plus" aria-hidden="true" />Add assessments</button>
        </div>}
      </div>
    );
  }
  return (
    <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', minWidth: '100%' }}>
          <thead>
            <tr>
              <th style={{ ...th, position: 'sticky', left: 0, zIndex: 1, minWidth: '220px' }}>Assessment</th>
              {content.visits.map((v, i) => (
                <th key={v.key} style={{ ...th, textAlign: 'center', minWidth: '96px', textTransform: 'none', letterSpacing: 0 }}>
                  <button onClick={() => onVisit(v.key)} aria-label={`Visit ${v.code} ${v.name}`} style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: FONT, color: C.ink, padding: 0 }}>
                    <div style={{ fontSize: '12.5px', fontWeight: 700 }}>{v.code}</div>
                    <div style={{ fontSize: '11px', fontWeight: 500, color: C.inkFaint }}>{timingText(v)}</div>
                  </button>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '2px', marginTop: '2px' }}>
                    {editable && <button aria-label={`Move ${v.code} left`} onClick={() => onEdit((c) => ({ ...c, visits: move(c.visits, i, -1) }))} style={{ ...iconBtn, fontSize: '13px' }}><i className="ti ti-chevron-left" aria-hidden="true" /></button>}
                    {versionId && !dirty && <button aria-label={`Worksheet for ${v.code}`} title="Worksheet PDF for this visit" onClick={() => onPdf(v.key)} style={{ ...iconBtn, fontSize: '13px' }}><i className="ti ti-file-type-pdf" aria-hidden="true" /></button>}
                    {editable && <button aria-label={`Move ${v.code} right`} onClick={() => onEdit((c) => ({ ...c, visits: move(c.visits, i, 1) }))} style={{ ...iconBtn, fontSize: '13px' }}><i className="ti ti-chevron-right" aria-hidden="true" /></button>}
                  </div>
                  {v.ai && <div style={{ marginTop: '2px' }}><AiTag ai={v.ai} /></div>}
                </th>
              ))}
              {editable && <th style={{ ...th, textAlign: 'center' }}><button onClick={() => onVisit(null)} style={smallBtn}><i className="ti ti-plus" aria-hidden="true" />Visit</button></th>}
            </tr>
          </thead>
          <tbody>
            {content.assessments.map((a) => (
              <tr key={a.key}>
                <td style={{ ...td, position: 'sticky', left: 0, background: C.white, fontWeight: 600, color: C.ink }}>
                  {a.name} <span style={{ fontWeight: 400, fontSize: '12px', color: C.inkFaint }}>· {a.fields.length} fields</span>
                  {a.ai && <span style={{ marginLeft: '6px' }}><AiTag ai={a.ai} /></span>}
                </td>
                {content.visits.map((v) => {
                  const on = v.assessments.includes(a.key);
                  return (
                    <td key={v.key} style={{ ...td, textAlign: 'center' }}>
                      <input type="checkbox" checked={on} disabled={!editable} onChange={() => toggle(v.key, a.key)} aria-label={`${a.name} at ${v.code}`} style={{ width: '17px', height: '17px', accentColor: C.orange, cursor: editable ? 'pointer' : 'default' }} />
                    </td>
                  );
                })}
                {editable && <td style={td} />}
              </tr>
            ))}
            {content.assessments.length === 0 && <tr><td colSpan={content.visits.length + 2} style={{ ...td, color: C.inkFaint }}>No assessments yet. Add them in Assessments and fields.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AssessmentEditor({ content, editable, onEdit }: { content: Content; editable: boolean; onEdit: (fn: (c: Content) => Content) => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [lib, setLib] = useState('');
  const taken = content.assessments.map((a) => a.key);
  const setA = (key: string, fn: (a: Assessment) => Assessment) => onEdit((c) => ({ ...c, assessments: c.assessments.map((a) => (a.key === key ? touched(fn(a)) : a)) }));
  const setF = (ak: string, fk: string, patch: Partial<Field>) => setA(ak, (a) => ({ ...a, fields: a.fields.map((f) => (f.key === fk ? touched({ ...f, ...patch }) : f)) }));
  const add = (a: Assessment) => { onEdit((c) => ({ ...c, assessments: [...c.assessments, a] })); setOpen((o) => ({ ...o, [a.key]: true })); };
  const remove = (key: string) => onEdit((c) => ({ ...c, assessments: c.assessments.filter((a) => a.key !== key), visits: c.visits.map((v) => ({ ...v, assessments: v.assessments.filter((k) => k !== key) })) }));
  const usedNames = new Set(content.assessments.map((a) => a.name.toLowerCase()));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {editable && (
        <div style={{ ...card, padding: '12px 16px', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <select aria-label="Assessment from the library" value={lib} onChange={(e) => setLib(e.target.value)} style={{ ...inputStyle, width: '280px' }}>
            <option value="">Choose a common assessment...</option>
            {ASSESSMENT_LIBRARY.map((l) => <option key={l.name} value={l.name}>{l.name}{usedNames.has(l.name.toLowerCase()) ? ' (added)' : ''}</option>)}
          </select>
          <button disabled={!lib} onClick={() => { const item = ASSESSMENT_LIBRARY.find((l) => l.name === lib); if (item) add(fromLibrary(item, taken)); setLib(''); }} style={{ ...secondaryBtn, opacity: lib ? 1 : 0.6 }}><i className="ti ti-plus" aria-hidden="true" />Add from library</button>
          <button onClick={() => add({ key: newKey('a', taken), name: 'New assessment', task_code: null, fields: [] })} style={secondaryBtn}><i className="ti ti-plus" aria-hidden="true" />Blank assessment</button>
          <span style={{ fontSize: '12px', color: C.inkFaint }}>Change every assessment to match the protocol and CRF.</span>
        </div>
      )}
      {content.assessments.length === 0 && <div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>No assessments yet.</div>}
      {content.assessments.map((a, i) => {
        const isOpen = !!open[a.key];
        const visits = content.visits.filter((v) => v.assessments.includes(a.key)).map((v) => v.code);
        return (
          <div key={a.key} style={{ ...card, padding: 0, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 16px' }}>
              <button onClick={() => setOpen((o) => ({ ...o, [a.key]: !o[a.key] }))} aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Open'} ${a.name}`} style={iconBtn}><i className={`ti ${isOpen ? 'ti-chevron-down' : 'ti-chevron-right'}`} aria-hidden="true" /></button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '14px', fontWeight: 650, color: C.ink }}>{a.name} <AiTag ai={a.ai} /></div>
                <div style={{ fontSize: '12px', color: C.inkFaint, marginTop: '2px' }}>{a.fields.length} fields · {visits.length ? `at ${visits.join(', ')}` : 'not at any visit yet'}{a.protocol_ref ? ` · ${a.protocol_ref}` : ''}</div>
              </div>
              {editable && a.ai && !a.ai.confirmed && <button onClick={() => setA(a.key, (x) => x)} style={smallBtn}><i className="ti ti-check" aria-hidden="true" />Mark checked</button>}
              {editable && <>
                <button aria-label={`Move ${a.name} up`} onClick={() => onEdit((c) => ({ ...c, assessments: move(c.assessments, i, -1) }))} style={iconBtn}><i className="ti ti-arrow-up" aria-hidden="true" /></button>
                <button aria-label={`Move ${a.name} down`} onClick={() => onEdit((c) => ({ ...c, assessments: move(c.assessments, i, 1) }))} style={iconBtn}><i className="ti ti-arrow-down" aria-hidden="true" /></button>
                <button aria-label={`Remove ${a.name}`} onClick={() => remove(a.key)} style={{ ...iconBtn, color: C.red }}><i className="ti ti-trash" aria-hidden="true" /></button>
              </>}
            </div>
            {isOpen && (
              <div style={{ borderTop: `1px solid ${C.lineSoft}`, padding: '12px 16px 16px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                  <div><label style={{ ...labelStyle, marginTop: 0 }} htmlFor={`an-${a.key}`}>Name</label><input id={`an-${a.key}`} value={a.name} disabled={!editable} maxLength={120} onChange={(e) => setA(a.key, (x) => ({ ...x, name: e.target.value }))} style={inputStyle} /></div>
                  <div><label style={{ ...labelStyle, marginTop: 0 }} htmlFor={`at-${a.key}`}>Delegated task</label>
                    <select id={`at-${a.key}`} value={a.task_code ?? ''} disabled={!editable} onChange={(e) => setA(a.key, (x) => ({ ...x, task_code: (e.target.value || null) as Assessment['task_code'] }))} style={inputStyle}>
                      <option value="">None</option>{TASK_CODES.map((t) => <option key={t} value={t}>{TASK_LABEL[t]}</option>)}
                    </select></div>
                  <div><label style={{ ...labelStyle, marginTop: 0 }} htmlFor={`ar-${a.key}`}>Protocol reference</label><input id={`ar-${a.key}`} value={a.protocol_ref ?? ''} disabled={!editable} maxLength={120} placeholder="For example: Section 8.2" onChange={(e) => setA(a.key, (x) => ({ ...x, protocol_ref: e.target.value || undefined }))} style={inputStyle} /></div>
                </div>
                <label style={labelStyle} htmlFor={`ai-${a.key}`}>Instructions printed on the worksheet</label>
                <input id={`ai-${a.key}`} value={a.instructions ?? ''} disabled={!editable} maxLength={1000} placeholder="For example: seated, after 5 minutes of rest" onChange={(e) => setA(a.key, (x) => ({ ...x, instructions: e.target.value || undefined }))} style={inputStyle} />
                <div style={{ marginTop: '14px', overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={th}>Field</th><th style={th}>Type</th><th style={th}>Unit</th><th style={th}>Options (comma separated)</th><th style={th}>CRF field</th><th style={th}>Required</th>{editable && <th style={th} />}</tr></thead>
                    <tbody>
                      {a.fields.map((f, fi) => (
                        <tr key={f.key}>
                          <td style={{ ...td, minWidth: '180px' }}><input aria-label="Field label" value={f.label} disabled={!editable} maxLength={120} onChange={(e) => setF(a.key, f.key, { label: e.target.value })} style={cellInput} /></td>
                          <td style={{ ...td, minWidth: '130px' }}><select aria-label="Field type" value={f.type} disabled={!editable} onChange={(e) => setF(a.key, f.key, { type: e.target.value as FieldType })} style={cellInput}>{FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_LABEL[t]}</option>)}</select></td>
                          <td style={{ ...td, width: '90px' }}><input aria-label="Unit" value={f.unit ?? ''} disabled={!editable || f.type !== 'number' && f.type !== 'text'} maxLength={30} onChange={(e) => setF(a.key, f.key, { unit: e.target.value || undefined })} style={cellInput} /></td>
                          <td style={{ ...td, minWidth: '180px' }}>{f.type === 'choice' || f.type === 'multi_choice'
                            ? <OptionsInput value={f.options ?? []} disabled={!editable} onChange={(options) => setF(a.key, f.key, { options })} />
                            : <span style={{ color: C.muted, fontSize: '12px' }}>-</span>}</td>
                          <td style={{ ...td, width: '120px' }}><input aria-label="CRF field" value={f.crf_field ?? ''} disabled={!editable} maxLength={80} onChange={(e) => setF(a.key, f.key, { crf_field: e.target.value || undefined })} style={cellInput} /></td>
                          <td style={{ ...td, textAlign: 'center' }}><input type="checkbox" aria-label="Required" checked={f.required} disabled={!editable} onChange={(e) => setF(a.key, f.key, { required: e.target.checked })} style={{ accentColor: C.orange }} /></td>
                          {editable && <td style={{ ...td, whiteSpace: 'nowrap' }}>
                            <button aria-label="Move field up" onClick={() => setA(a.key, (x) => ({ ...x, fields: move(x.fields, fi, -1) }))} style={iconBtn}><i className="ti ti-arrow-up" aria-hidden="true" /></button>
                            <button aria-label="Move field down" onClick={() => setA(a.key, (x) => ({ ...x, fields: move(x.fields, fi, 1) }))} style={iconBtn}><i className="ti ti-arrow-down" aria-hidden="true" /></button>
                            <button aria-label="Remove field" onClick={() => setA(a.key, (x) => ({ ...x, fields: x.fields.filter((y) => y.key !== f.key) }))} style={{ ...iconBtn, color: C.red }}><i className="ti ti-x" aria-hidden="true" /></button>
                          </td>}
                        </tr>
                      ))}
                      {a.fields.length === 0 && <tr><td colSpan={7} style={{ ...td, color: C.inkFaint }}>No fields yet.</td></tr>}
                    </tbody>
                  </table>
                </div>
                {editable && <button onClick={() => setA(a.key, (x) => ({ ...x, fields: [...x.fields, { key: newKey('f', x.fields.map((y) => y.key)), label: 'New field', type: 'text', required: true }] }))} style={{ ...smallBtn, marginTop: '10px' }}><i className="ti ti-plus" aria-hidden="true" />Add field</button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Comma-separated options, kept as typed until the field loses focus. */
function OptionsInput({ value, disabled, onChange }: { value: string[]; disabled: boolean; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  return <input aria-label="Options" value={text} disabled={disabled} maxLength={1200} onChange={(e) => setText(e.target.value)}
    onBlur={() => onChange(text.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 30))} style={cellInput} />;
}

function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: C.white, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: wide ? '620px' : '500px', maxHeight: '90vh', overflowY: 'auto', fontFamily: FONT, boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
          <div style={{ fontSize: '19px', fontWeight: 720, letterSpacing: '-0.02em', color: C.ink }}>{title}</div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.inkFaint }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
const Next = ({ children }: { children: React.ReactNode }) => <div style={{ fontSize: '13px', color: C.inkSoft, background: C.peach, borderRadius: '12px', padding: '10px 12px', marginTop: '14px' }}><strong>What happens next:</strong> {children}</div>;
const ErrorBox = ({ text }: { text: string }) => text ? <div role="alert" style={{ marginTop: '10px', fontSize: '13px', color: C.red, background: C.redBg, borderRadius: '12px', padding: '10px 12px' }}>{text}</div> : null;
const Buttons = ({ onClose, onSave, label, busy, off, danger }: { onClose: () => void; onSave: () => void; label: string; busy: boolean; off: boolean; danger?: boolean }) => (
  <div style={{ display: 'flex', gap: '8px', marginTop: '18px' }}>
    <button onClick={onClose} style={{ ...secondaryBtn, flex: 1, justifyContent: 'center' }}>Cancel</button>
    <button onClick={onSave} disabled={busy || off} style={{ ...primaryBtn(busy || off), flex: 2, ...(danger ? { background: C.red, boxShadow: 'none' } : {}) }}>{busy ? 'Working...' : label}</button>
  </div>
);

function VisitDialog({ content, visitKey, editable, onClose, onSave, onDelete }: { content: Content; visitKey: string | null; editable: boolean; onClose: () => void; onSave: (v: Visit) => void; onDelete: () => void }) {
  const existing = content.visits.find((v) => v.key === visitKey);
  const [v, setV] = useState({
    code: existing?.code ?? '', name: existing?.name ?? '', day: existing?.day == null ? '' : String(existing.day),
    before: String(existing?.window_before ?? 0), after: String(existing?.window_after ?? 0), timing_label: existing?.timing_label ?? '', notes: existing?.notes ?? '',
    kind: (existing?.kind ?? 'fixed') as VisitKind,
  });
  const int = (s: string) => /^-?\d+$/.test(s.trim()) ? Number(s) : NaN;
  const codeTaken = content.visits.some((x) => x.key !== visitKey && x.code.toLowerCase() === v.code.trim().toLowerCase());
  const dayOk = v.kind === 'eot' || v.day.trim() === '' || Number.isInteger(int(v.day));
  const winOk = int(v.before) >= 0 && int(v.after) >= 0;
  const ok = v.code.trim().length > 0 && v.name.trim().length >= 2 && !codeTaken && dayOk && winOk;
  const save = () => onSave({
    ...(existing ?? { assessments: [] }), key: existing?.key ?? newKey('v', content.visits.map((x) => x.key)),
    code: v.code.trim(), name: v.name.trim(), day: v.kind === 'eot' || v.day.trim() === '' ? null : int(v.day), window_before: int(v.before), window_after: int(v.after),
    kind: v.kind === 'fixed' ? undefined : v.kind,
    timing_label: v.timing_label.trim() || undefined, notes: v.notes.trim() || undefined,
  } as Visit);
  return (
    <Dialog title={existing ? `Visit ${existing.code}` : 'Add a visit'} onClose={onClose}>
      {existing?.ai && <div style={{ marginTop: '6px' }}><AiTag ai={existing.ai} /></div>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '10px' }}>
        <div><label htmlFor="vd-code" style={labelStyle}>Code</label><input id="vd-code" value={v.code} disabled={!editable} maxLength={20} placeholder="SCR" onChange={(e) => setV({ ...v, code: e.target.value })} style={inputStyle} /></div>
        <div><label htmlFor="vd-name" style={labelStyle}>Name</label><input id="vd-name" value={v.name} disabled={!editable} maxLength={120} placeholder="Screening" onChange={(e) => setV({ ...v, name: e.target.value })} style={inputStyle} /></div>
      </div>
      {codeTaken && <div style={{ fontSize: '12px', color: C.red, marginTop: '4px' }}>Another visit already has this code.</div>}
      <label htmlFor="vd-kind" style={labelStyle}>When this visit happens</label>
      <select id="vd-kind" value={v.kind} disabled={!editable} onChange={(e) => setV({ ...v, kind: e.target.value as VisitKind })} style={inputStyle}>
        {VISIT_KINDS.map((k) => <option key={k} value={k}>{VISIT_KIND_LABEL[k]}{k === 'fixed' ? ' (once, a set day from Cycle 1 Day 1)' : k === 'cycle' ? ' (repeats in each cycle)' : k === 'eot' ? ' (the date is entered when it happens)' : ' (days after the end of treatment)'}</option>)}
      </select>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
        <div><label htmlFor="vd-day" style={labelStyle}>{v.kind === 'cycle' ? 'Day in the cycle' : v.kind === 'follow_up' ? 'Days after EOT' : 'Study day'}</label><input id="vd-day" value={v.kind === 'eot' ? '' : v.day} disabled={!editable || v.kind === 'eot'} placeholder={v.kind === 'eot' ? 'Not needed' : v.kind === 'fixed' ? 'Empty if unscheduled' : 'For example: 1'} onChange={(e) => setV({ ...v, day: e.target.value })} style={inputStyle} /></div>
        <div><label htmlFor="vd-before" style={labelStyle}>Days before</label><input id="vd-before" value={v.before} disabled={!editable} onChange={(e) => setV({ ...v, before: e.target.value })} style={inputStyle} /></div>
        <div><label htmlFor="vd-after" style={labelStyle}>Days after</label><input id="vd-after" value={v.after} disabled={!editable} onChange={(e) => setV({ ...v, after: e.target.value })} style={inputStyle} /></div>
      </div>
      {(!dayOk || !winOk) && <div style={{ fontSize: '12px', color: C.red, marginTop: '4px' }}>Use whole numbers; the window can&apos;t be negative.</div>}
      <label htmlFor="vd-timing" style={labelStyle}>Timing as written in the protocol (optional)</label>
      <input id="vd-timing" value={v.timing_label} disabled={!editable} maxLength={80} placeholder="For example: Day -28 to Day -1" onChange={(e) => setV({ ...v, timing_label: e.target.value })} style={inputStyle} />
      <label htmlFor="vd-notes" style={labelStyle}>Notes printed on the worksheet (optional)</label>
      <textarea id="vd-notes" rows={2} value={v.notes} disabled={!editable} maxLength={1000} placeholder="For example: fasting from midnight" onChange={(e) => setV({ ...v, notes: e.target.value })} style={{ ...inputStyle, resize: 'vertical' }} />
      {editable ? <>
        <Buttons onClose={onClose} onSave={save} label={existing ? 'Apply' : 'Add visit'} busy={false} off={!ok} />
        {existing && <button onClick={onDelete} style={{ ...smallBtn, color: C.red, marginTop: '10px' }}><i className="ti ti-trash" aria-hidden="true" />Remove this visit</button>}
        <div style={{ fontSize: '12px', color: C.inkFaint, marginTop: '8px' }}>Changes are kept in the draft until you press Save draft.</div>
      </> : <button onClick={onClose} style={{ ...secondaryBtn, marginTop: '16px' }}>Close</button>}
    </Dialog>
  );
}

// Part 69b/69c: the rules that turn the visits into dates for each participant (cycle length, what a cycle counts from,
// follow-up repeats). Kept in the version's content, so the PI approves them with the visits.
const numOrNull = (t: string, min: number, max: number) => { const n = Number(t); return t.trim() === '' ? null : Number.isInteger(n) && n >= min && n <= max ? n : NaN; };
function ScheduleRules({ content, editable, onEdit, onQuick }: { content: Content; editable: boolean; onEdit: (fn: (c: Content) => Content) => void; onQuick: () => void }) {
  const s = content.schedule ?? {};
  const hasCycle = content.visits.some((v) => v.kind === 'cycle');
  const hasFu = content.visits.some((v) => v.kind === 'follow_up');
  const [text, setText] = useState({ len: s.cycle_length_days ? String(s.cycle_length_days) : '', max: s.max_cycles ? String(s.max_cycles) : '', every: s.follow_up_every_days ? String(s.follow_up_every_days) : '', fuMax: s.follow_up_max ? String(s.follow_up_max) : '' });
  const set = (k: keyof typeof text, field: keyof Schedule, min: number, max: number) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const t = e.target.value; setText((x) => ({ ...x, [k]: t }));
    const n = numOrNull(t, min, max);
    if (!Number.isNaN(n)) onEdit((c) => ({ ...c, schedule: { ...(c.schedule ?? {}), [field]: n } }));
  };
  const bad = (t: string, min: number, max: number) => Number.isNaN(numOrNull(t, min, max));
  const none = !content.visits.length;
  return (
    <div style={{ ...card, padding: '14px 18px' }} aria-label="Schedule rules">
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '220px' }}>
          <div style={{ fontSize: '15px', fontWeight: 700, color: C.ink }}>Schedule rules</div>
          <div style={{ fontSize: '12.5px', color: C.inkFaint, marginTop: '2px' }}>Used to work out each participant&apos;s next visits from Cycle 1 Day 1. Entered once; the PI approves them with the visits.</div>
        </div>
        {editable && none && <button onClick={onQuick} style={primaryBtn()}><i className="ti ti-bolt" aria-hidden="true" /> Quick setup</button>}
      </div>
      {none && !editable && <div style={{ fontSize: '13px', color: C.inkFaint, marginTop: '8px' }}>No visits yet.</div>}
      {(hasCycle || hasFu || s.cycle_length_days) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '6px 14px', marginTop: '6px' }}>
          {(hasCycle || !!s.cycle_length_days) && <>
            <div><label htmlFor="sr-len" style={labelStyle}>Cycle length (days)</label><input id="sr-len" inputMode="numeric" value={text.len} disabled={!editable} onChange={set('len', 'cycle_length_days', 1, 365)} placeholder="For example: 28" style={inputStyle} />
              {bad(text.len, 1, 365) && <div style={{ fontSize: '12px', color: C.red, marginTop: '3px' }}>A whole number from 1 to 365.</div>}</div>
            <div><label htmlFor="sr-max" style={labelStyle}>Number of cycles (optional)</label><input id="sr-max" inputMode="numeric" value={text.max} disabled={!editable} onChange={set('max', 'max_cycles', 1, 200)} placeholder="Empty: until end of treatment" style={inputStyle} />
              {bad(text.max, 1, 200) && <div style={{ fontSize: '12px', color: C.red, marginTop: '3px' }}>A whole number from 1 to 200.</div>}</div>
          </>}
          {hasFu && <>
            <div><label htmlFor="sr-every" style={labelStyle}>Repeat the last follow-up every (days, optional)</label><input id="sr-every" inputMode="numeric" value={text.every} disabled={!editable} onChange={set('every', 'follow_up_every_days', 1, 3650)} placeholder="For example: 90" style={inputStyle} />
              {bad(text.every, 1, 3650) && <div style={{ fontSize: '12px', color: C.red, marginTop: '3px' }}>A whole number of days.</div>}</div>
            <div><label htmlFor="sr-fumax" style={labelStyle}>Follow-up contacts in all (optional)</label><input id="sr-fumax" inputMode="numeric" value={text.fuMax} disabled={!editable} onChange={set('fuMax', 'follow_up_max', 1, 200)} placeholder="Empty: no limit" style={inputStyle} />
              {bad(text.fuMax, 1, 200) && <div style={{ fontSize: '12px', color: C.red, marginTop: '3px' }}>A whole number from 1 to 200.</div>}</div>
          </>}
        </div>
      )}
      {(hasCycle || !!s.cycle_length_days) && (
        <fieldset style={{ border: 'none', padding: 0, margin: '10px 0 0' }}>
          <legend style={{ ...labelStyle, margin: '4px 0 6px' }}>The next cycle counts from</legend>
          {([['previous_actual', 'The date the previous cycle actually started', 'If Cycle 2 starts 3 days late, Cycle 3 moves 3 days too. Most oncology protocols work this way.'],
            ['planned', 'The planned dates from Cycle 1 Day 1', 'Every cycle stays on the original calendar, whatever happened before.']] as const).map(([k, l, h]) => (
            <label key={k} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13.5px', color: C.ink, padding: '4px 0', cursor: editable ? 'pointer' : 'default' }}>
              <input type="radio" name="sr-anchor" value={k} checked={s.cycle_anchor === k} disabled={!editable} onChange={() => onEdit((c) => ({ ...c, schedule: { ...(c.schedule ?? {}), cycle_anchor: k } }))} style={{ marginTop: '3px' }} />
              <span><strong style={{ fontWeight: 650 }}>{l}</strong><span style={{ display: 'block', fontSize: '12.5px', color: C.inkFaint }}>{h}</span></span>
            </label>
          ))}
        </fieldset>
      )}
      {!none && !hasCycle && !hasFu && !s.cycle_length_days && <div style={{ fontSize: '12.5px', color: C.inkFaint, marginTop: '8px' }}>Every visit here is on a set study day. To add cycles, open a visit and choose &ldquo;Every cycle&rdquo;.</div>}
    </div>
  );
}

/** Part 69b: build a schedule-only plan in one step (D226), for a site that wants visit dates before worksheets. */
function QuickSetupDialog({ onClose, onApply }: { onClose: () => void; onApply: (visits: Visit[], schedule: Schedule) => void }) {
  const [f, setF] = useState({ len: '28', cycles: '', win: '3', extra: '', screening: true, anchor: 'previous_actual' as 'previous_actual' | 'planned', eot: true, fu: '30', every: '', fuMax: '' });
  const n = (t: string, min: number, max: number) => numOrNull(t, min, max);
  const len = n(f.len, 1, 365); const win = n(f.win, 0, 60); const cycles = n(f.cycles, 1, 200); const fu = n(f.fu, 1, 3650); const every = n(f.every, 1, 3650); const fuMax = n(f.fuMax, 1, 200);
  const extra = f.extra.split(/[ ,;]+/).filter(Boolean).map(Number);
  const extraOk = extra.every((d) => Number.isInteger(d) && d > 1 && (!len || Number.isNaN(len) || d <= len));
  const ok = typeof len === 'number' && !Number.isNaN(len) && typeof win === 'number' && !Number.isNaN(win) && !Number.isNaN(cycles) && extraOk
    && (!f.eot || f.fu.trim() === '' || !Number.isNaN(fu)) && !Number.isNaN(every) && !Number.isNaN(fuMax);
  const apply = () => {
    const visits: Visit[] = [];
    const add = (v: Omit<Visit, 'key' | 'assessments'>) => visits.push({ ...v, key: newKey('v', visits.map((x) => x.key)), assessments: [] } as Visit);
    if (f.screening) add({ code: 'SCR', name: 'Screening', day: -14, window_before: 14, window_after: 13, timing_label: 'Day -28 to Day -1' } as Omit<Visit, 'key' | 'assessments'>);
    add({ code: 'D1', name: 'Day 1', kind: 'cycle', day: 1, window_before: win as number, window_after: win as number } as Omit<Visit, 'key' | 'assessments'>);
    for (const d of [...new Set(extra)].sort((a, b) => a - b)) add({ code: `D${d}`, name: `Day ${d}`, kind: 'cycle', day: d, window_before: win as number, window_after: win as number } as Omit<Visit, 'key' | 'assessments'>);
    if (f.eot) {
      add({ code: 'EOT', name: 'End of treatment', kind: 'eot', day: null, window_before: 0, window_after: 0 } as Omit<Visit, 'key' | 'assessments'>);
      if (typeof fu === 'number' && !Number.isNaN(fu)) add({ code: 'FU', name: 'Follow-up', kind: 'follow_up', day: fu, window_before: win as number, window_after: win as number } as Omit<Visit, 'key' | 'assessments'>);
    }
    const hasFu = f.eot && typeof fu === 'number' && !Number.isNaN(fu);
    onApply(visits, { cycle_length_days: len as number, max_cycles: cycles as number | null, cycle_anchor: f.anchor,
      follow_up_every_days: hasFu ? (every as number | null) : null, follow_up_max: hasFu ? (fuMax as number | null) : null });
  };
  const row: React.CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' };
  return (
    <Dialog title="Quick setup" onClose={onClose} wide>
      <div style={{ fontSize: '13.5px', color: C.inkSoft, marginTop: '4px' }}>Answer a few questions from the protocol. The visits are added to this draft; you can change any of them afterwards.</div>
      <div style={row}>
        <div><label htmlFor="qs-len" style={labelStyle}>Cycle length (days)</label><input id="qs-len" inputMode="numeric" value={f.len} onChange={(e) => setF({ ...f, len: e.target.value })} style={inputStyle} /></div>
        <div><label htmlFor="qs-cycles" style={labelStyle}>Number of cycles (optional)</label><input id="qs-cycles" inputMode="numeric" value={f.cycles} onChange={(e) => setF({ ...f, cycles: e.target.value })} placeholder="Empty: until end of treatment" style={inputStyle} /></div>
      </div>
      <div style={row}>
        <div><label htmlFor="qs-win" style={labelStyle}>Visit window (± days)</label><input id="qs-win" inputMode="numeric" value={f.win} onChange={(e) => setF({ ...f, win: e.target.value })} style={inputStyle} /></div>
        <div><label htmlFor="qs-extra" style={labelStyle}>Other visit days in each cycle (optional)</label><input id="qs-extra" value={f.extra} onChange={(e) => setF({ ...f, extra: e.target.value })} placeholder="For example: 8, 15" style={inputStyle} /></div>
      </div>
      {!extraOk && <div style={{ fontSize: '12px', color: C.red, marginTop: '4px' }}>Other visit days are whole numbers after day 1, within the cycle.</div>}
      <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13.5px', color: C.ink, marginTop: '12px' }}><input type="checkbox" checked={f.screening} onChange={(e) => setF({ ...f, screening: e.target.checked })} /> Add a screening visit (Day -28 to Day -1)</label>
      <fieldset style={{ border: 'none', padding: 0, margin: '8px 0 0' }}>
        <legend style={{ ...labelStyle, margin: '4px 0 4px' }}>The next cycle counts from</legend>
        <label style={{ display: 'flex', gap: '8px', fontSize: '13.5px', color: C.ink, padding: '3px 0' }}><input type="radio" name="qs-anchor" checked={f.anchor === 'previous_actual'} onChange={() => setF({ ...f, anchor: 'previous_actual' })} /> The date the previous cycle actually started</label>
        <label style={{ display: 'flex', gap: '8px', fontSize: '13.5px', color: C.ink, padding: '3px 0' }}><input type="radio" name="qs-anchor" checked={f.anchor === 'planned'} onChange={() => setF({ ...f, anchor: 'planned' })} /> The planned dates from Cycle 1 Day 1</label>
      </fieldset>
      <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13.5px', color: C.ink, marginTop: '10px' }}><input type="checkbox" checked={f.eot} onChange={(e) => setF({ ...f, eot: e.target.checked })} /> Add an end-of-treatment visit and follow-up</label>
      {f.eot && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
        <div><label htmlFor="qs-fu" style={labelStyle}>Follow-up, days after EOT</label><input id="qs-fu" inputMode="numeric" value={f.fu} onChange={(e) => setF({ ...f, fu: e.target.value })} placeholder="Empty: none" style={inputStyle} /></div>
        <div><label htmlFor="qs-every" style={labelStyle}>Then every (days)</label><input id="qs-every" inputMode="numeric" value={f.every} onChange={(e) => setF({ ...f, every: e.target.value })} placeholder="Optional" style={inputStyle} /></div>
        <div><label htmlFor="qs-fumax" style={labelStyle}>Contacts in all</label><input id="qs-fumax" inputMode="numeric" value={f.fuMax} onChange={(e) => setF({ ...f, fuMax: e.target.value })} placeholder="Optional" style={inputStyle} /></div>
      </div>}
      <Next>the visits and rules are added to this draft. Press Save draft, then ask the PI to approve. Once approved, every participant&apos;s next visits show on the participant list and on Visits &amp; follow-ups. Worksheets need assessments as well.</Next>
      <Buttons onClose={onClose} onSave={apply} label="Add visits" busy={false} off={!ok} />
    </Dialog>
  );
}

type AiResult = { version: Version; visits: number; assessments: number; to_check: number; crf_used: boolean; crf_skipped: boolean };

function AiDialog({ studyUuid, name, isf, onClose, onDone }: { studyUuid: string; name: string | null; isf: State['isf']; onClose: () => void; onDone: (r: AiResult) => void }) {
  const [protocol, setProtocol] = useState(isf.protocols[0]?.id ?? '');
  const [crf, setCrf] = useState('');
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);
  const go = async () => {
    setBusy(true); setSeconds(0); setErr('');
    try {
      const r = await apiFetch<AiResult>('/site360/source-docs/ai-draft', { method: 'POST', body: JSON.stringify({ study: studyUuid, protocol_record: protocol, crf_record: crf || null, ...(name ? { name } : {}) }) });
      onDone(r);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <Dialog title="Draft with AI" onClose={() => { if (!busy) onClose(); }}>
      {isf.protocols.length === 0 ? (<>
        <div style={{ fontSize: '14px', color: C.inkSoft, marginTop: '8px' }}>File the protocol in this study&apos;s ISF first (Protocol, 02.04.01). The AI reads it from there.</div>
        <button onClick={onClose} style={{ ...secondaryBtn, marginTop: '14px' }}>Close</button>
      </>) : (<>
        <label htmlFor="ai-proto" style={labelStyle}>Protocol (from the ISF)</label>
        <select id="ai-proto" value={protocol} disabled={busy} onChange={(e) => setProtocol(e.target.value)} style={inputStyle}>
          {isf.protocols.map((r) => <option key={r.id} value={r.id}>{r.title} (v{r.version_no ?? 1}, {r.status})</option>)}
        </select>
        <label htmlFor="ai-crf" style={labelStyle}>Sample CRF (optional)</label>
        <select id="ai-crf" value={crf} disabled={busy} onChange={(e) => setCrf(e.target.value)} style={inputStyle}>
          <option value="">None</option>
          {isf.crfs.map((r) => <option key={r.id} value={r.id}>{r.title} (v{r.version_no ?? 1}, {r.status})</option>)}
        </select>
        <Next>the AI reads the protocol (and the CRF, when the ISF has read its text) and makes a new draft with the visits, assessments and fields it finds. Every item it adds is marked AI draft, with the protocol pages, until a person checks or edits it; the PI can&apos;t approve until all are checked. The protocol is sent to the AI service Trial360 uses (Anthropic Claude).</Next>
        {busy && <div role="status" style={{ marginTop: '10px', fontSize: '13px', color: C.purple, background: C.purpleBg, borderRadius: '12px', padding: '10px 12px' }}>Reading the protocol ({elapsed}). This can take up to 5 minutes; keep this page open.</div>}
        <ErrorBox text={err} />
        <Buttons onClose={() => { if (!busy) onClose(); }} onSave={() => void go()} label="Draft with AI" busy={busy} off={!protocol} />
      </>)}
    </Dialog>
  );
}

function ApproveDialog({ version, problems, onClose, onDone }: { version: Version; problems: string[]; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const approve = async () => {
    setBusy(true); setErr('');
    try { await apiFetch(`/site360/source-docs/versions/${version.id}/approve`, { method: 'POST', body: JSON.stringify({ row_version: version.row_version, password }) }); onDone(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog title={`Approve version ${version.version_no}`} onClose={onClose}>
      {problems.length > 0 ? (<>
        <div style={{ fontSize: '14px', color: C.inkSoft, marginTop: '8px' }}>This draft can&apos;t be approved yet:</div>
        <ul style={{ fontSize: '13px', color: C.red, paddingLeft: '18px' }}>{problems.slice(0, 10).map((p, i) => <li key={i}>{p}</li>)}</ul>
        <button onClick={onClose} style={{ ...secondaryBtn, marginTop: '8px' }}>Close</button>
      </>) : (<>
        <div style={{ fontSize: '14px', color: C.ink, background: C.head, border: `1px solid ${C.line}`, borderRadius: '12px', padding: '12px', marginTop: '10px', lineHeight: 1.5 }}>
          I approve these source documents for use at this site and confirm they match the protocol.
        </div>
        <label htmlFor="ap-pw" style={labelStyle}>Your password</label>
        <input id="ap-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} />
        <Next>your approval is recorded with your name, the meaning above and the server time. Any earlier approved version is retired. The worksheets then print without the DRAFT mark and can be filed in the ISF. Later changes need a new draft and a new approval.</Next>
        <ErrorBox text={err} />
        <Buttons onClose={onClose} onSave={() => void approve()} label="Approve" busy={busy} off={!password} />
      </>)}
    </Dialog>
  );
}

function DiscardDialog({ version, onClose, onDone }: { version: Version; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    try { await apiFetch(`/site360/source-docs/versions/${version.id}/discard`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) }); onDone(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog title={`Discard draft version ${version.version_no}`} onClose={onClose}>
      <label htmlFor="dd-reason" style={labelStyle}>Reason</label>
      <input id="dd-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="For example: started by mistake" style={inputStyle} />
      <Next>the draft is kept in the history as Discarded with your reason and can&apos;t be edited again. The approved version, if any, stays in use.</Next>
      <ErrorBox text={err} />
      <Buttons onClose={onClose} onSave={() => void go()} label="Discard draft" busy={busy} off={reason.trim().length < 3} danger />
    </Dialog>
  );
}

function FileDialog({ version, content, isf, filed, onClose, onDone }: { version: Version; content: Content; isf: State['isf']; filed: Filing[]; onClose: () => void; onDone: (n: number) => void }) {
  const filedKeys = new Set(filed.map((f) => f.visit_key));
  const [keys, setKeys] = useState<string[]>(content.visits.filter((v) => !filedKeys.has(v.key)).map((v) => v.key));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    try {
      const r = await apiFetch<{ filed: { already: boolean }[] }>(`/site360/source-docs/versions/${version.id}/file-to-isf`, { method: 'POST', body: JSON.stringify({ visit_keys: keys }) });
      onDone(r.filed.filter((x) => !x.already).length);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog title="File worksheets in the ISF" onClose={onClose} wide>
      {!isf.ready ? (<>
        <div style={{ fontSize: '14px', color: C.inkSoft, marginTop: '8px' }}>{isf.reason}</div>
        <button onClick={onClose} style={{ ...secondaryBtn, marginTop: '14px' }}>Close</button>
      </>) : (<>
        <div style={{ fontSize: '13.5px', color: C.inkSoft, marginTop: '6px' }}>One ISF record per visit, under Site Level Source Data Worksheet (13.03.03).</div>
        <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {content.visits.map((v) => (
            <label key={v.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', color: C.ink }}>
              <input type="checkbox" checked={keys.includes(v.key)} disabled={filedKeys.has(v.key)} onChange={(e) => setKeys(e.target.checked ? [...keys, v.key] : keys.filter((k) => k !== v.key))} style={{ accentColor: C.orange }} />
              {v.code} {v.name} {filedKeys.has(v.key) && <span style={{ fontSize: '12px', color: C.green }}>(filed from this version)</span>}
            </label>
          ))}
        </div>
        <Next>each worksheet PDF is stored in the ISF as a Draft record (a visit filed from an earlier version gets a new version of its record). Review and approve the records in the ISF as usual.</Next>
        <ErrorBox text={err} />
        <Buttons onClose={onClose} onSave={() => void go()} label={`File ${keys.length} worksheet${keys.length === 1 ? '' : 's'}`} busy={busy} off={keys.length === 0} />
      </>)}
    </Dialog>
  );
}
