'use client';
// ISF panels other than the ISF Index (docs/isf/plan.md ISF-D17).
import { useMemo, useState } from 'react';
import {
  Badge, Button, C, Dialog, Field, Notice, Stat, card, expiryBadge, fmtDate, fmtDateTime, h1, inputStyle, isManager, canApproveNa, isfApi, localToday, muted,
  statusBadge, td, textarea, th, type Controls, type IndexData, type IsfRecord, type Item, type Me, type Site, type Study,
} from './ui';
import AccessPanel from './AccessPanel';

// source: ISF entries (isf_audit_trail, hash-chained) or Site360 entries for the study (site360_audit_trail, read only here).
export type AuditRow = { id: string; created_at: string; actor_email: string | null; action: string; document_id: string | null; previous_value: string | null; new_value: string | null; signature_reason: string | null; source: 'ISF' | 'Site360'; entity: string | null };
export type QueryRow = { id: string; query_number: string | null; description: string; raised_by_name: string | null; assigned_to_name: string | null; status: string; priority: string | null; due_date: string | null; document_id: string | null; response: string | null; created_at: string; resolved_at: string | null };
export type IsfConfig = { isf_name: string | null; pi_name: string | null; irb_number: string | null; effective_date: string | null } | null;

const items = (data: IndexData) => (data.zones ?? []).flatMap((z) => z.sections.flatMap((s) => s.artifacts.flatMap((a) => a.items)));


// ---------------------------------------------------------------------------------------------------------------
export function RecordsPanel({ records, data, openRecord, archivedOnly }: { records: IsfRecord[]; data: IndexData; openRecord: (r: IsfRecord) => void; archivedOnly?: boolean }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [zone, setZone] = useState('');
  const today = localToday();
  const rows = records.filter((r) => (archivedOnly ? r.status === 'Archived' : r.status !== 'Archived'))
    .filter((r) => !status || r.status === status)
    .filter((r) => !zone || r.zone === zone)
    .filter((r) => !q || `${r.title} ${r.filed_name ?? ''} ${r.record_label ?? ''} ${r.subartifact_code ?? ''} ${r.artifact_name ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={h1}>{archivedOnly ? 'Archived records' : 'Records'}</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
          <input aria-label="Search records" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, file name, label" style={{ ...inputStyle, width: '240px' }} />
          <select aria-label="Zone" value={zone} onChange={(e) => setZone(e.target.value)} style={{ ...inputStyle, width: '200px' }}>
            <option value="">All zones</option>
            {(data.zones ?? []).map((z) => <option key={z.code} value={z.code}>{z.code} {z.name}</option>)}
          </select>
          {!archivedOnly && (
            <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...inputStyle, width: '150px' }}>
              <option value="">All statuses</option><option>Draft</option><option>Under Review</option><option>Approved</option>
            </select>
          )}
        </div>
      </div>
      {archivedOnly && <div style={muted}>Archived records keep all their versions and audit history. Open one to restore it.</div>}
      <div style={card({ padding: 0, overflow: 'hidden' })}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={{ background: C.bg }}>{['Record', 'Placeholder', 'Version', 'Status', archivedOnly ? 'Archived' : 'Expires', 'Filed'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={6} style={{ ...td, textAlign: 'center', padding: '2rem', color: C.textMuted }}>{records.length === 0 ? 'No records yet. File one from the ISF Index.' : 'No records match.'}</td></tr>
              : rows.map((r) => (
                <tr key={r.id} onClick={() => openRecord(r)} style={{ borderTop: `0.5px solid ${C.border}`, cursor: 'pointer' }}>
                  <td style={td}><div style={{ color: C.text, fontWeight: 500 }}>{r.title}</div><div style={muted}>{r.filed_name ?? r.file_name}{r.record_label ? ` · ${r.record_label}` : ''}</div></td>
                  <td style={td}>{r.index_item_id ? <><div style={{ fontFamily: 'monospace', fontSize: '11px' }}>{r.subartifact_code}</div><div style={muted}>{r.artifact_name}</div></> : <Badge text="Not in the ISF Index" color={C.amberDark} bg={C.amberLight} />}</td>
                  <td style={td}>v{r.version_no ?? r.version}</td>
                  <td style={td}>{statusBadge(r.status)}</td>
                  <td style={td}>{archivedOnly ? `${fmtDate(r.archived_at)} · ${r.archive_reason ?? ''}` : <>{fmtDate(r.expiry_date)}<div>{expiryBadge(r, today)}</div></>}</td>
                  <td style={td}><div>{r.uploaded_by_email}</div><div style={muted}>{fmtDateTime(r.created_at)}</div></td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
export function ReviewsPanel({ data, records, me, openRecord, openItem }: { data: IndexData; records: IsfRecord[]; me: Me; openRecord: (r: IsfRecord) => void; openItem: (i: Item) => void }) {
  const review = records.filter((r) => r.status === 'Under Review');
  const all = items(data);
  const pending = all.filter((i) => i.na_proposed_by && i.applicability === 'Applicable');
  const reassess = all.filter((i) => i.reassess_due);
  const list = (title: string, hint: string, children: React.ReactNode, empty: boolean) => (
    <div style={card({ padding: 0, overflow: 'hidden' })}>
      <div style={{ padding: '10px 14px' }}><div style={{ fontSize: '13px', fontWeight: 600, color: C.text }}>{title}</div><div style={muted}>{hint}</div></div>
      {empty ? <div style={{ ...muted, padding: '0 14px 14px' }}>Nothing waiting.</div> : children}
    </div>
  );
  const row = (key: string, main: string, sub: string, onClick: () => void, right?: React.ReactNode) => (
    <button key={key} type="button" onClick={onClick} style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', textAlign: 'left', border: 'none', borderTop: `0.5px solid ${C.border}`, padding: '9px 14px', background: 'transparent', cursor: 'pointer', fontFamily: 'inherit' }}>
      <div style={{ flex: 1 }}><div style={{ fontSize: '12px', color: C.text }}>{main}</div><div style={muted}>{sub}</div></div>{right}
    </button>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={h1}>Reviews</div>
      {list('Records waiting for review', isManager(me.role) ? 'Approve or return each one. You can\'t approve a version you uploaded.' : 'A PI or ISF owner reviews these.',
        review.map((r) => row(r.id, r.title, `${r.subartifact_code ?? r.artifact_num} · v${r.version_no ?? r.version} · sent by ${r.submitted_by_email ?? '-'} ${fmtDateTime(r.submitted_at)}`, () => openRecord(r),
          r.uploaded_by === me.id ? <Badge text="Your upload" color={C.textMuted} bg={C.greyLight} /> : undefined)), review.length === 0)}
      {list('Not Applicable proposals', canApproveNa(me.role) ? 'Approve or reject with your password. Someone else must decide your own proposals.' : 'The PI or ISF owner decides these.',
        pending.map((i) => row(i.id, `${i.subartifact_code} ${i.name}`, `${i.na_proposed_by_email}: ${i.na_rationale}`, () => openItem(i),
          i.na_proposed_by === me.id ? <Badge text="Your proposal" color={C.textMuted} bg={C.greyLight} /> : undefined)), pending.length === 0)}
      {list('Not Applicable to reassess', 'Confirm each is still Not Applicable, or make it Applicable.',
        reassess.map((i) => row(i.id, `${i.subartifact_code} ${i.name}`, `${i.reassess_reason ?? ''} · was: ${i.na_rationale ?? ''}`, () => openItem(i))), reassess.length === 0)}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
export function QueriesPanel({ queries, site, study, me, records, onChanged }: { queries: QueryRow[]; site: Site; study: Study; me: Me; records: IsfRecord[]; onChanged: () => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [acting, setActing] = useState<{ q: QueryRow; action: 'resolve' | 'reopen' } | null>(null);
  const [text, setText] = useState('');
  const [show, setShow] = useState<'Open' | 'Resolved' | ''>('Open');
  const [form, setForm] = useState({ query_number: '', description: '', raised_by_name: '', assigned_to_name: '', priority: 'Medium', due_date: '', document_id: '' });
  const today = localToday();
  const open = queries.filter((q) => q.status === 'Open');
  const overdue = open.filter((q) => q.due_date && q.due_date < today);
  const shown = queries.filter((q) => !show || q.status === show);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <div style={h1}>Queries</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
          <select aria-label="Show queries" value={show} onChange={(e) => setShow(e.target.value as typeof show)} style={{ ...inputStyle, width: '140px' }}>
            <option value="Open">Open</option><option value="Resolved">Resolved</option><option value="">All</option>
          </select>
          <Button onClick={() => { setForm({ query_number: '', description: '', raised_by_name: '', assigned_to_name: '', priority: 'Medium', due_date: '', document_id: '' }); setAdding(true); }}>+ New query</Button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
        <Stat value={open.length} label="Open" color={C.blue} /><Stat value={overdue.length} label="Open past due date" color={overdue.length ? C.red : C.grey} />
        <Stat value={queries.length - open.length} label="Resolved" color={C.green} /><Stat value={queries.length} label="All" color={C.orange} />
      </div>
      {shown.length === 0 ? <div style={{ ...card(), ...muted }}>{queries.length === 0 ? 'No queries yet. Raise one for anything a monitor or the team needs answered.' : 'No queries to show.'}</div> : shown.map((q) => (
        <div key={q.id} style={card()}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '4px' }}>
            <Badge text={q.status} color={q.status === 'Open' ? C.blue : C.greenDark} bg={q.status === 'Open' ? C.blueLight : C.greenLight} />
            {q.query_number && <span style={muted}>{q.query_number}</span>}
            <span style={muted}>{q.priority}</span>
            {q.due_date && <span style={{ ...muted, marginLeft: 'auto', color: q.status === 'Open' && q.due_date < today ? C.red : C.textMuted }}>Due {fmtDate(q.due_date)}</span>}
          </div>
          <div style={{ fontSize: '13px', color: C.text, whiteSpace: 'pre-wrap' }}>{q.description}</div>
          {q.response && <div style={{ fontSize: '12px', color: C.textSec, background: C.bg, borderRadius: '8px', padding: '6px 10px', marginTop: '6px', whiteSpace: 'pre-wrap' }}><b>Answer:</b> {q.response}</div>}
          <div style={{ ...muted, marginTop: '6px' }}>Raised by {q.raised_by_name || '-'} · {fmtDateTime(q.created_at)}{q.assigned_to_name ? ` · for ${q.assigned_to_name}` : ''}{q.resolved_at ? ` · resolved ${fmtDateTime(q.resolved_at)}` : ''}
            {q.document_id ? ` · record: ${records.find((r) => r.id === q.document_id)?.title ?? 'archived or unavailable'}` : ''}</div>
          <div style={{ marginTop: '8px' }}>
            {q.status === 'Open'
              ? <Button small kind="secondary" onClick={() => { setText(''); setActing({ q, action: 'resolve' }); }}>Resolve…</Button>
              : <Button small kind="ghost" onClick={() => { setText(''); setActing({ q, action: 'reopen' }); }}>Reopen…</Button>}
          </div>
        </div>
      ))}
      {adding && (
        <Dialog title="New query" onClose={() => setAdding(false)} saveLabel="Add query" canSave={form.description.trim().length >= 3}
          next="The query is added as Open with the server's time and logged in the ISF audit trail. Resolve it here with the answer."
          onSave={async () => {
            await isfApi('/queries', { site_id: site.id, study_id: study.id, ...form, raised_by_name: form.raised_by_name || me.name,
              due_date: form.due_date || null, document_id: form.document_id || null });
            setAdding(false);
            await onChanged();
          }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <Field label="Query number"><input value={form.query_number} onChange={(e) => setForm({ ...form, query_number: e.target.value })} placeholder="Q-001" maxLength={50} style={inputStyle} /></Field>
            <Field label="Priority"><select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} style={inputStyle}><option>High</option><option>Medium</option><option>Low</option></select></Field>
          </div>
          <Field label="Description *" error={form.description && form.description.trim().length < 3 ? 'At least 3 characters' : undefined}>{textarea(form.description, (v) => setForm({ ...form, description: v }), '', 3, 4000)}</Field>
          <Field label="Record (optional)">
            <select value={form.document_id} onChange={(e) => setForm({ ...form, document_id: e.target.value })} style={inputStyle}>
              <option value="">None</option>{records.filter((r) => r.status !== 'Archived' && r.study_id === study.id).map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
            </select>
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
            <Field label="Raised by"><input value={form.raised_by_name} onChange={(e) => setForm({ ...form, raised_by_name: e.target.value })} placeholder={me.name} maxLength={200} style={inputStyle} /></Field>
            <Field label="For"><input value={form.assigned_to_name} onChange={(e) => setForm({ ...form, assigned_to_name: e.target.value })} maxLength={200} style={inputStyle} /></Field>
            <Field label="Due"><input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} style={inputStyle} /></Field>
          </div>
        </Dialog>
      )}
      {acting && (
        <Dialog title={acting.action === 'resolve' ? 'Resolve query' : 'Reopen query'} onClose={() => setActing(null)}
          saveLabel={acting.action === 'resolve' ? 'Resolve' : 'Reopen'} canSave={text.trim().length >= 3}
          next={acting.action === 'resolve' ? 'The query is Resolved with your answer; the database records the time and the audit trail records who resolved it.' : 'The query is Open again; your reason is recorded in the audit trail.'}
          onSave={async () => {
            await isfApi(`/queries/${acting.q.id}`, acting.action === 'resolve' ? { action: 'resolve', response: text } : { action: 'reopen', reason: text });
            setActing(null);
            await onChanged();
          }}>
          <div style={{ fontSize: '12px', color: C.textSec, marginBottom: '10px', whiteSpace: 'pre-wrap' }}>{acting.q.description}</div>
          <Field label={acting.action === 'resolve' ? 'Answer *' : 'Reason *'}>{textarea(text, setText, acting.action === 'resolve' ? 'e.g. Signed delegation log filed on 12 Oct' : '', 3, 4000)}</Field>
        </Dialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
export function AuditPanel({ rows, site, records }: { rows: AuditRow[]; site: Site; records: IsfRecord[] }) {
  const [q, setQ] = useState('');
  const [source, setSource] = useState<'All' | 'ISF' | 'Site360'>('All');
  const titles = useMemo(() => new Map(records.map((r) => [r.id, r.title])), [records]);
  const shown = rows.filter((a) => (source === 'All' || a.source === source)
    && (!q || `${a.action} ${a.actor_email} ${a.new_value} ${a.previous_value} ${a.signature_reason} ${a.entity}`.toLowerCase().includes(q.toLowerCase())));
  const cols = ['Time', 'Source', 'User', 'Action', 'Record', 'Old value', 'New value', 'Reason'];
  const cells = (a: AuditRow) => [fmtDateTime(a.created_at), a.source, a.actor_email ?? '', a.action,
    a.document_id ? titles.get(a.document_id) ?? a.document_id : (a.entity ?? '').replace(/_/g, ' '), a.previous_value ?? '', a.new_value ?? '', a.signature_reason ?? ''];
  const csv = () => {
    const text = [cols, ...shown.map(cells)].map((r) => r.map((v) => JSON.stringify(v)).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    const link = document.createElement('a'); link.href = url; link.download = `ISF_AuditTrail_${site.site_code ?? site.id}.csv`; link.click(); URL.revokeObjectURL(url);
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <div style={h1}>Audit trail</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
          <div role="group" aria-label="Source" style={{ display: 'flex', gap: '4px' }}>
            {(['All', 'ISF', 'Site360'] as const).map((s) => (
              <Button key={s} small kind={source === s ? 'primary' : 'secondary'} onClick={() => setSource(s)}>{s}</Button>
            ))}
          </div>
          <input aria-label="Search audit trail" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" style={{ ...inputStyle, width: '220px' }} />
          <Button kind="secondary" onClick={csv}><i className="ti ti-download" />CSV</Button>
        </div>
      </div>
      <Notice kind="warn">Read-only. ISF entries are tamper-evident: each is chained to the one before it with SHA-256. Site360 entries (activation, safety, delegation, supplies and other site work) are written by the database and can&apos;t be changed or removed by anyone. Times are the server&apos;s.</Notice>
      <div style={card({ padding: 0, overflow: 'auto' })}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={{ background: C.bg }}>{cols.map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{shown.length === 0 ? <tr><td colSpan={8} style={{ ...td, textAlign: 'center', padding: '2rem', color: C.textMuted }}>No entries.</td></tr>
            : shown.map((a) => (
              <tr key={a.id} style={{ borderTop: `0.5px solid ${C.border}` }}>
                {cells(a).map((v, i) => <td key={i} style={{ ...td, fontSize: i === 0 ? '10px' : '11px', whiteSpace: i === 0 ? 'nowrap' : 'normal', maxWidth: '260px', wordBreak: 'break-word' }}>{v || '-'}</td>)}
              </tr>
            ))}</tbody>
        </table>
      </div>
      <div style={muted}>Showing the latest {rows.filter((r) => r.source === 'ISF').length} ISF and {rows.filter((r) => r.source === 'Site360').length} Site360 entries for this study.</div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
export type AiSetting = { filing_suggestions: boolean; ask_trinity: boolean; source_documents?: boolean; updated_at: string | null; updated_by_email: string | null };

export function SettingsPanel({ site, study, config, data, me, ai, controls, onChanged }: { site: Site; study: Study; config: IsfConfig; data: IndexData; me: Me; ai: AiSetting; controls: Controls | null; onChanged: () => Promise<void> }) {
  const [switching, setSwitching] = useState(false);
  const [askSwitching, setAskSwitching] = useState(false);
  const [srcSwitching, setSrcSwitching] = useState(false);
  const srcOn = ai.source_documents === true;
  const [reason, setReason] = useState('');
  const rows: [string, string | null | undefined][] = [
    ['ISF', config?.isf_name ?? 'Investigator Site File'], ['Site', `${site.site_name} (${site.site_code ?? '-'})`], ['Study', study.study_id],
    ['PI', config?.pi_name ?? site.pi_name], ['IRB / IEC number', config?.irb_number], ['ISF effective', fmtDate(config?.effective_date)],
    ['Reference model', data.model?.title], ['ISF Index started', `${fmtDateTime(data.index?.started_at)} by ${data.index?.started_by_email ?? '-'}`],
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '720px' }}>
      <div style={h1}>Settings</div>
      <div style={card()}>
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: 'flex', gap: '10px', fontSize: '12px', padding: '6px 0', borderBottom: `0.5px solid ${C.greyLight}` }}>
            <span style={{ width: '160px', color: C.textMuted }}>{k}</span><span style={{ color: C.text }}>{v || '-'}</span>
          </div>
        ))}
      </div>
      <Notice kind="info">The structure follows the CDISC ISF Reference Model v1.0: 14 zones, 123 artifacts, 400 placeholders. Mark what doesn&apos;t apply to this study in the ISF Index (Not Applicable needs a rationale and approval by a second person).</Notice>

      <div style={card()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ fontSize: '13px', fontWeight: 600, color: C.text }}>AI filing suggestions</div>
          <Badge text={ai.filing_suggestions ? 'On' : 'Off'} color={ai.filing_suggestions ? C.greenDark : C.textMuted} bg={ai.filing_suggestions ? C.greenLight : C.greyLight} />
          {isManager(me.role) && <span style={{ marginLeft: 'auto' }}><Button small kind={ai.filing_suggestions ? 'secondary' : 'primary'} onClick={() => { setReason(''); setSwitching(true); }}>{ai.filing_suggestions ? 'Switch off…' : 'Switch on…'}</Button></span>}
        </div>
        <div style={{ fontSize: '12px', color: C.textSec, marginTop: '8px' }}>
          When on, File records reads each uploaded file and suggests up to three placeholders, with a confidence and a quote from the file.
          At 70% or more the top one is pre-selected; from 20% it is offered as a choice; below that you only see a note. You always choose and file;
          whether you used the suggestion is recorded. Applies to this site&apos;s ISFs for all studies.
        </div>
        <div style={{ fontSize: '11px', color: C.amberDark, background: C.amberLight, borderRadius: '8px', padding: '8px 10px', marginTop: '8px' }}>
          Files are sent to the AI service Trial360 uses (Anthropic Claude) to be read. Signed consent forms and other participant records may contain
          personal data: switch this on only if the site&apos;s agreements and policies allow it.
        </div>
        <div style={{ ...muted, marginTop: '6px' }}>{ai.updated_at ? `Last changed ${fmtDateTime(ai.updated_at)} by ${ai.updated_by_email ?? '-'}` : 'Off since the ISF was set up.'}{!isManager(me.role) ? ' Only the PI or the ISF owner can change this.' : ''}</div>
      </div>

      <div style={card()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ fontSize: '13px', fontWeight: 600, color: C.text }}>Ask Trinity</div>
          <Badge text={ai.ask_trinity ? 'On' : 'Off'} color={ai.ask_trinity ? C.greenDark : C.textMuted} bg={ai.ask_trinity ? C.greenLight : C.greyLight} />
          {isManager(me.role) && <span style={{ marginLeft: 'auto' }}><Button small kind={ai.ask_trinity ? 'secondary' : 'primary'} onClick={() => { setReason(''); setAskSwitching(true); }}>{ai.ask_trinity ? 'Switch off…' : 'Switch on…'}</Button></span>}
        </div>
        <div style={{ fontSize: '12px', color: C.textSec, marginTop: '8px' }}>
          When on, people who can open this ISF can ask Trinity questions about it (Ask Trinity in the menu). Trinity reads the text of Approved records
          and answers with links to the record and page. It only reads, as the person asking: it can&apos;t file, approve, sign or change anything.
          Participant consent (ISF_03.02), unblinding (ISF_13.04) and any other restricted section are never read, whoever asks.
          Applies to this site&apos;s ISFs for all studies.
        </div>
        <div style={{ fontSize: '11px', color: C.amberDark, background: C.amberLight, borderRadius: '8px', padding: '8px 10px', marginTop: '8px' }}>
          The text of Approved records (scans are read by the AI first) is sent to the AI service Trial360 uses (Anthropic Claude) to answer questions.
          Switch this on only if the site&apos;s agreements and policies allow it.
        </div>
        {!isManager(me.role) && <div style={{ ...muted, marginTop: '6px' }}>Only the PI or the ISF owner can change this.</div>}
      </div>

      {/* Part 68c: AI first draft of the Source documents (Site360 study menu) from the protocol filed here. */}
      <div style={card()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ fontSize: '13px', fontWeight: 600, color: C.text }}>AI drafts of source documents</div>
          <Badge text={srcOn ? 'On' : 'Off'} color={srcOn ? C.greenDark : C.textMuted} bg={srcOn ? C.greenLight : C.greyLight} />
          {isManager(me.role) && <span style={{ marginLeft: 'auto' }}><Button small kind={srcOn ? 'secondary' : 'primary'} onClick={() => { setReason(''); setSrcSwitching(true); }}>{srcOn ? 'Switch off…' : 'Switch on…'}</Button></span>}
        </div>
        <div style={{ fontSize: '12px', color: C.textSec, marginTop: '8px' }}>
          When on, Source documents can ask the AI for a first draft: it reads the protocol (and the sample CRF) filed in this ISF and drafts the visits,
          assessments and fields with the protocol pages they came from. Every drafted item is marked until a person checks it, and the PI still approves.
          The AI can&apos;t approve, print or file anything. Applies to this site&apos;s studies.
        </div>
        <div style={{ fontSize: '11px', color: C.amberDark, background: C.amberLight, borderRadius: '8px', padding: '8px 10px', marginTop: '8px' }}>
          The protocol and CRF chosen are sent to the AI service Trial360 uses (Anthropic Claude) to be read. No participant records are sent.
          Switch this on only if the site&apos;s agreements with the sponsor allow it.
        </div>
        {!isManager(me.role) && <div style={{ ...muted, marginTop: '6px' }}>Only the PI or the ISF owner can change this.</div>}
      </div>

      {data.index && <AccessPanel indexId={data.index.id} controls={controls} data={data} me={me} onChanged={onChanged} />}

      {switching && (
        <Dialog title={ai.filing_suggestions ? 'Switch off AI filing suggestions' : 'Switch on AI filing suggestions'} onClose={() => setSwitching(false)}
          saveLabel={ai.filing_suggestions ? 'Switch off' : 'Switch on'} canSave={reason.trim().length >= 3}
          next={ai.filing_suggestions ? 'File records stops asking the AI. Earlier suggestions stay in the log.' : 'File records starts reading uploaded files with the AI. The change and your reason are recorded in the audit trail.'}
          onSave={async () => { await isfApi('/ai-settings', { site_id: site.id, filing_suggestions: !ai.filing_suggestions, reason }); setSwitching(false); await onChanged(); }}>
          <Field label="Reason *">{textarea(reason, setReason, ai.filing_suggestions ? '' : 'e.g. Pilot for study start-up filing; agreed with the PI')}</Field>
        </Dialog>
      )}
      {askSwitching && (
        <Dialog title={ai.ask_trinity ? 'Switch off Ask Trinity' : 'Switch on Ask Trinity'} onClose={() => setAskSwitching(false)}
          saveLabel={ai.ask_trinity ? 'Switch off' : 'Switch on'} canSave={reason.trim().length >= 3}
          next={ai.ask_trinity ? 'Nobody can ask new questions. Earlier conversations stay with the people who had them.' : "Trinity starts reading the text of this site's ISF records so people can ask about them. The change and your reason are recorded in the audit trail."}
          onSave={async () => { await isfApi('/ai-settings', { site_id: site.id, ask_trinity: !ai.ask_trinity, reason }); setAskSwitching(false); await onChanged(); }}>
          <Field label="Reason *">{textarea(reason, setReason, ai.ask_trinity ? '' : 'e.g. Pilot agreed with the PI; no participant records are read')}</Field>
        </Dialog>
      )}
      {srcSwitching && (
        <Dialog title={srcOn ? 'Switch off AI drafts of source documents' : 'Switch on AI drafts of source documents'} onClose={() => setSrcSwitching(false)}
          saveLabel={srcOn ? 'Switch off' : 'Switch on'} canSave={reason.trim().length >= 3}
          next={srcOn ? 'Nobody can ask the AI for a new draft. Drafts already made stay, with their AI marks, until a person checks them.' : 'Staff who build source documents can ask the AI for a first draft from the protocol in this ISF. The change and your reason are recorded in the audit trail.'}
          onSave={async () => { await isfApi('/ai-settings', { site_id: site.id, source_documents: !srcOn, reason }); setSrcSwitching(false); await onChanged(); }}>
          <Field label="Reason *">{textarea(reason, setReason, srcOn ? '' : 'e.g. Sponsor agreed the protocol may be read by the AI; PI agreed')}</Field>
        </Dialog>
      )}
    </div>
  );
}

export function StartIndex({ site, study, me, start }: { site: Site; study: Study; me: Me; start: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div style={{ ...card({ maxWidth: '620px', margin: '40px auto', padding: '28px' }) }}>
      <div style={{ fontSize: '18px', fontWeight: 700, color: C.text }}>Start the ISF for {study.study_id}</div>
      <div style={{ fontSize: '13px', color: C.textSec, margin: '10px 0' }}>
        {site.site_name} doesn&apos;t have an ISF Index for this study yet. Starting it creates the full CDISC ISF Reference Model v1.0 structure:
        14 zones, 71 sections, 123 artifacts and 400 placeholders (284 Core).
      </div>
      <div style={{ fontSize: '11px', color: C.textSec, background: C.bg, borderRadius: '8px', padding: '8px 10px', marginBottom: '14px' }}>
        <b>What happens next:</b> every placeholder starts as Applicable and Expected. You then mark what doesn&apos;t apply (Not Applicable, approved by a second person) or what the sponsor keeps, and file records as they arrive.
      </div>
      {error && <div style={{ marginBottom: '10px' }}><Notice kind="error">{error}</Notice></div>}
      {isManager(me.role)
        ? <Button disabled={busy} onClick={async () => { setBusy(true); setError(''); try { await start(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not start'); } setBusy(false); }}>{busy ? 'Starting…' : 'Start the ISF'}</Button>
        : <Notice kind="info">Ask the PI or the ISF owner (site coordinator) to start the ISF.</Notice>}
    </div>
  );
}
