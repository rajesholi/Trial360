'use client';
// The ISF Index (docs/isf/plan.md ISF-D04..D08): CDISC ISF RM tree Zone > Section > Artifact > placeholder, filing,
// and the placeholder's applicability (Not Applicable needs a rationale and a signed approval by another person).
import { useMemo, useState } from 'react';
import {
  Badge, Button, C, Dialog, expiryBadge, Field, Notice, card, filedState, fmtDateTime, inputStyle, isManager, canApproveNa, isfApi, liveRecords,
  localToday, muted, statusBadge, textarea, uploadForReceipt, isfDownload, errorText, type IndexData, type IsfRecord, type Item, type Me, type Restriction, type Site, type Study, type Zone,
} from './ui';
import { RecordFields, recordFormValid, type RecordForm } from './RecordDialog';
import FileRecordsDialog from './FileRecordsDialog';

type Filter = 'all' | 'expected' | 'filed' | 'na' | 'sponsor' | 'pending' | 'reassess';
type ItemAction = null | 'file' | 'count' | 'sponsor' | 'unsponsor' | 'propose' | 'decide' | 'applicable' | 'confirm' | 'reassess';

export default function IndexPanel({ data, records, site, study, me, onChanged, openRecord, focus, aiOn, restrictions = [] }: {
  data: IndexData; records: IsfRecord[]; site: Site; study: Study; me: Me; onChanged: () => Promise<void>; openRecord: (r: IsfRecord) => void;
  /** Placeholder to show first (from Reviews). */
  focus?: Item | null;
  /** The site has AI filing suggestions switched on (Settings). */
  aiOn: boolean;
  /** Restricted sections (Settings, Phase 5): records there are visible only to the roles named. */
  restrictions?: Restriction[];
}) {
  const [bulk, setBulk] = useState(false);
  const zones = useMemo(() => data.zones ?? [], [data.zones]);
  const [zoneCode, setZoneCode] = useState(focus?.zone_code ?? zones[0]?.code ?? '');
  const [showRecommended, setShowRecommended] = useState(focus?.inclusion === 'Recommended');
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string | null>(focus?.id ?? null);
  const [action, setAction] = useState<{ kind: ItemAction; scope: 'item' | 'artifact' } | null>(null);
  const [message, setMessage] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState('');
  const downloadReport = async () => {
    setReportBusy(true); setReportError('');
    try {
      await isfDownload(`/index/${data.index!.id}/report`, `${study.study_id ?? 'study'}_ISF_Index_${localToday()}.xlsx`.replace(/[^\w.-]/g, '_'));
      setMessage('ISF Index report downloaded. The download is recorded in the audit trail.');
    } catch (e) { setReportError(errorText(e)); } finally { setReportBusy(false); }
  };

  const allItems = useMemo(() => zones.flatMap((z) => z.sections.flatMap((s) => s.artifacts.flatMap((a) => a.items))), [zones]);
  const item = allItems.find((i) => i.id === selected) ?? null;
  const artifactOf = (i: Item) => zones.find((z) => z.code === i.zone_code)?.sections.find((s) => s.code === i.section_code)?.artifacts.find((a) => a.code === i.artifact_code);

  const matches = (i: Item, artifactName: string) => {
    if (!showRecommended && i.inclusion === 'Recommended') return false;
    const st = filedState(i, records);
    if (filter === 'expected' && (st.done || i.applicability !== 'Applicable')) return false;
    if (filter === 'filed' && !(i.applicability === 'Applicable' && liveRecords(records, i.id).length > 0)) return false;
    if (filter === 'na' && i.applicability !== 'Not Applicable') return false;
    if (filter === 'sponsor' && i.applicability !== 'Provided by Sponsor') return false;
    if (filter === 'pending' && !(i.na_proposed_by && i.applicability === 'Applicable')) return false;
    if (filter === 'reassess' && !i.reassess_due) return false;
    const q = search.trim().toLowerCase();
    return !q || `${i.subartifact_code} ${i.name} ${artifactName}`.toLowerCase().includes(q);
  };

  const zoneStats = (z: Zone) => {
    const items = z.sections.flatMap((s) => s.artifacts.flatMap((a) => a.items)).filter((i) => i.inclusion === 'Core' && i.applicability === 'Applicable');
    const done = items.filter((i) => filedState(i, records).done).length;
    return { done, total: items.length };
  };

  const searching = search.trim().length > 0 || filter !== 'all';
  const visibleZones = searching ? zones : zones.filter((z) => z.code === zoneCode);

  const act = async (body: Record<string, unknown>, done: string) => {
    await isfApi(`/index/${data.index!.id}/items`, body);
    setAction(null);
    setMessage(done);
    await onChanged();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ fontSize: '18px', fontWeight: 700, color: C.text }}>ISF Index</div>
        <span style={muted}>{data.model?.title} · started {fmtDateTime(data.index?.started_at)} by {data.index?.started_by_email ?? '-'}</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input aria-label="Search placeholders" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search e.g. CV, 1572, ISF_05.02" style={{ ...inputStyle, width: '230px' }} />
          <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} style={{ ...inputStyle, width: '190px' }}>
            <option value="all">All placeholders</option>
            <option value="expected">Still expected</option>
            <option value="filed">With records</option>
            <option value="pending">Not Applicable to approve</option>
            <option value="na">Not Applicable</option>
            <option value="sponsor">Provided by Sponsor</option>
            <option value="reassess">To reassess</option>
          </select>
          <label style={{ fontSize: '12px', color: C.textSec, display: 'flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap' }}>
            <input type="checkbox" checked={showRecommended} onChange={(e) => setShowRecommended(e.target.checked)} /> Show Recommended
          </label>
          {isManager(me.role) && <Button kind="secondary" small onClick={() => setAction({ kind: 'reassess', scope: 'item' })}>Reassess N/A…</Button>}
          <Button kind="secondary" small disabled={reportBusy} onClick={downloadReport}
            title="What happens next: an Excel file with every placeholder, its state and N/A approvals, and every record with its SHA-256. The download is recorded in the audit trail.">
            <i className="ti ti-file-spreadsheet" />{reportBusy ? 'Preparing…' : 'ISF Index report'}
          </Button>
          <Button small onClick={() => setBulk(true)}><i className={`ti ${aiOn ? 'ti-sparkles' : 'ti-upload'}`} />File records…</Button>
        </div>
      </div>
      {message && <Notice kind="ok" onClose={() => setMessage('')}>{message}</Notice>}
      {reportError && <Notice kind="error" onClose={() => setReportError('')}>{reportError}</Notice>}

      <div style={{ display: 'flex', gap: '12px', flex: 1, minHeight: 0 }}>
        <nav aria-label="Zones" style={{ width: '230px', flexShrink: 0, overflowY: 'auto', ...card({ padding: '6px' }) }}>
          {zones.map((z) => {
            const s = zoneStats(z);
            const active = !searching && z.code === zoneCode;
            return (
              <button key={z.code} type="button" onClick={() => { setZoneCode(z.code); setSearch(''); setFilter('all'); }}
                style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', borderRadius: '8px', padding: '7px 9px', cursor: 'pointer', marginBottom: '2px',
                  background: active ? C.orangeLight : 'transparent', fontFamily: 'inherit' }}>
                <div style={{ fontSize: '12px', fontWeight: active ? 600 : 500, color: active ? C.orangeDark : C.text }}>{z.code.replace('ISF_', '')} {z.name}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                  <div style={{ flex: 1, height: '4px', background: C.greyLight, borderRadius: '2px', overflow: 'hidden' }}>
                    <div style={{ width: `${s.total ? (100 * s.done) / s.total : 100}%`, height: '100%', background: s.done === s.total ? C.green : C.orange }} />
                  </div>
                  <span style={{ fontSize: '10px', color: C.textMuted }}>{s.done}/{s.total} Core</span>
                </div>
                {(z.counts.naPending > 0 || z.counts.reassessDue > 0) && (
                  <div style={{ fontSize: '10px', color: C.amberDark, marginTop: '2px' }}>
                    {z.counts.naPending > 0 ? `${z.counts.naPending} N/A to approve ` : ''}{z.counts.reassessDue > 0 ? `${z.counts.reassessDue} to reassess` : ''}
                  </div>
                )}
              </button>
            );
          })}
        </nav>

        <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {visibleZones.map((z) => {
            const sections = z.sections.map((s) => ({ ...s, artifacts: s.artifacts.map((a) => ({ ...a, shown: a.items.filter((i) => matches(i, a.name)) })).filter((a) => a.shown.length) })).filter((s) => s.artifacts.length);
            if (!sections.length) return searching ? null : <div key={z.code} style={{ ...card(), ...muted }}>Nothing to show in this zone with the current filter.{!showRecommended ? ' Recommended placeholders are hidden.' : ''}</div>;
            return (
              <div key={z.code} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {searching && <div style={{ fontSize: '13px', fontWeight: 700, color: C.text }}>{z.code} {z.name}</div>}
                {sections.map((s) => (
                  <div key={s.code} style={card({ padding: 0, overflow: 'hidden' })}>
                    <div style={{ padding: '8px 14px', background: C.bg, fontSize: '12px', fontWeight: 600, color: C.textSec, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span>{s.code} {s.name}</span>
                      {(() => {
                        const r = restrictions.find((x) => x.section_code === s.code && x.is_active);
                        if (!r) return null;
                        const mine = r.allowed_roles.includes(me.role);
                        return (
                          <span title={`Records here are visible only to: ${r.allowed_roles.join(', ')}`} style={{ marginLeft: 'auto', fontSize: '10px', fontWeight: 500, color: C.amberDark, display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <i className="ti ti-lock" />{mine ? `Restricted to ${r.allowed_roles.join(', ')}` : 'Restricted: records are hidden from your role, so this section may look emptier than it is'}
                          </span>
                        );
                      })()}
                    </div>
                    {s.artifacts.map((a) => {
                      const key = a.code;
                      const expanded = open[key] ?? true;
                      return (
                        <div key={a.code} style={{ borderTop: `0.5px solid ${C.border}` }}>
                          <button type="button" onClick={() => setOpen({ ...open, [key]: !expanded })}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', border: 'none', background: 'transparent', padding: '8px 14px', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>
                            <i className={`ti ${expanded ? 'ti-chevron-down' : 'ti-chevron-right'}`} style={{ fontSize: '13px', color: C.textMuted }} />
                            <span style={{ fontSize: '12px', fontWeight: 600, color: C.text }}>{a.code} {a.name}</span>
                            <span style={{ ...muted, marginLeft: 'auto' }}>{a.shown.filter((i) => filedState(i, records).done).length}/{a.shown.length}</span>
                          </button>
                          {expanded && a.shown.map((i) => {
                            const st = filedState(i, records);
                            const na = i.applicability === 'Not Applicable';
                            return (
                              <button key={i.id} type="button" onClick={() => setSelected(i.id)} aria-label={`${i.subartifact_code} ${i.name}`}
                                style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', border: 'none', borderTop: `0.5px solid ${C.greyLight}`, padding: '7px 14px 7px 36px',
                                  cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', background: selected === i.id ? C.orangeLight : 'transparent', opacity: na ? 0.55 : 1 }}>
                                <span style={{ fontSize: '10px', color: C.textMuted, width: '104px', flexShrink: 0, fontFamily: 'monospace' }}>{i.subartifact_code}</span>
                                <span style={{ fontSize: '12px', color: C.text, flex: 1, textDecoration: na ? 'line-through' : 'none' }}>{i.name}</span>
                                {i.inclusion === 'Recommended' && <Badge text="Rec" color={C.textMuted} bg={C.greyLight} />}
                                {i.na_proposed_by && !na && <Badge text="N/A proposed" color={C.amberDark} bg={C.amberLight} />}
                                {i.reassess_due && <Badge text="Reassess" color={C.amberDark} bg={C.amberLight} />}
                                <Badge text={st.label} color={st.color} bg={st.bg} />
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            );
          })}
          {searching && visibleZones.every((z) => !z.sections.some((s) => s.artifacts.some((a) => a.items.some((i) => matches(i, a.name))))) && (
            <div style={{ ...card(), ...muted }}>No placeholders match.{!showRecommended ? ' Recommended placeholders are hidden; tick Show Recommended to include them.' : ''}</div>
          )}
        </div>

        <aside style={{ width: '340px', flexShrink: 0, overflowY: 'auto' }}>
          {!item ? (
            <div style={{ ...card(), ...muted }}>Choose a placeholder to see its records and file a new one.</div>
          ) : (
            <ItemDetail item={item} artifactName={artifactOf(item)?.name ?? ''} records={records} me={me} openRecord={openRecord} setAction={(kind, scope = 'item') => setAction({ kind, scope })} />
          )}
        </aside>
      </div>

      {bulk && (
        <FileRecordsDialog zones={zones} siteId={site.id} studyId={study.id} me={me} aiOn={aiOn} onClose={() => setBulk(false)}
          onFiled={async (n) => { setMessage(`${n} record${n === 1 ? '' : 's'} filed as Draft.`); await onChanged(); }} />
      )}
      {action?.kind === 'reassess' && (
        <ReasonDialog title="Reassess Not Applicable items" label="Milestone *" placeholder="e.g. Protocol amendment 3 approved"
          next="Every Not Applicable placeholder is flagged 'Reassess'. The PI or ISF owner then confirms each one or makes it Applicable (ISF Plan 8.1)."
          onClose={() => setAction(null)} onSave={(reason) => act({ action: 'start_reassessment', reason }, 'Not Applicable items flagged for reassessment.')} />
      )}
      {item && action?.kind && action.kind !== 'reassess' && (
        <ItemActionDialog kind={action.kind} scope={action.scope} item={item} artifactName={artifactOf(item)?.name ?? ''} siteId={site.id} studyId={study.id} me={me}
          onClose={() => setAction(null)} act={act}
          onFiled={async (msg) => { setAction(null); setMessage(msg); await onChanged(); }} />
      )}
    </div>
  );
}

function ItemDetail({ item, artifactName, records, me, openRecord, setAction }: {
  item: Item; artifactName: string; records: IsfRecord[]; me: Me; openRecord: (r: IsfRecord) => void; setAction: (k: ItemAction, scope?: 'item' | 'artifact') => void;
}) {
  const filed = records.filter((r) => r.index_item_id === item.id);
  const st = filedState(item, records);
  const manager = isManager(me.role);
  const pending = !!item.na_proposed_by && item.applicability === 'Applicable';
  const ownProposal = item.na_proposed_by === me.id;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={card()}>
        <div style={{ fontSize: '10px', color: C.textMuted, fontFamily: 'monospace' }}>{item.subartifact_code}</div>
        <div style={{ fontSize: '15px', fontWeight: 600, color: C.text, marginTop: '2px' }}>{item.name}</div>
        <div style={{ ...muted, marginTop: '2px' }}>{item.artifact_code} {artifactName}</div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
          {statusBadge(item.inclusion)}<Badge text={st.label} color={st.color} bg={st.bg} />
          {item.expected_count > 1 && <Badge text={`Expected ${item.expected_count}`} color={C.textSec} bg={C.greyLight} />}
        </div>
        <div style={{ ...muted, marginTop: '8px' }}>
          {item.inclusion === 'Core' ? 'Core: file it if it exists and applies to this study.' : 'Recommended: file it if the site creates or receives it.'}
          {item.tmf_artifact ? ` Sponsor TMF equivalent: ${item.tmf_artifact}.` : ''}
        </div>
        {item.applicability === 'Not Applicable' && (
          <div style={{ marginTop: '10px' }}><Notice kind="info">Not Applicable: {item.na_rationale}<br />Proposed by {item.na_proposed_by_email}; approved by {item.na_approved_by_email} on {fmtDateTime(item.na_approved_at)}.</Notice></div>
        )}
        {pending && <div style={{ marginTop: '10px' }}><Notice kind="warn">Proposed as Not Applicable by {item.na_proposed_by_email}: {item.na_rationale}</Notice></div>}
        {item.reassess_due && <div style={{ marginTop: '10px' }}><Notice kind="warn">Reassess: {item.reassess_reason}</Notice></div>}
      </div>

      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {item.applicability !== 'Not Applicable' && <Button onClick={() => setAction('file')}><i className="ti ti-upload" />File a record</Button>}
        {manager && item.applicability === 'Applicable' && <Button kind="secondary" small onClick={() => setAction('count')}>Expected count</Button>}
        {manager && item.applicability === 'Applicable' && !pending && <Button kind="secondary" small onClick={() => setAction('propose')}>Propose N/A…</Button>}
        {manager && item.applicability === 'Applicable' && <Button kind="secondary" small onClick={() => setAction('sponsor')}>Provided by Sponsor…</Button>}
        {manager && item.applicability === 'Provided by Sponsor' && <Button kind="secondary" small onClick={() => setAction('unsponsor')}>Site keeps it…</Button>}
        {manager && item.applicability === 'Not Applicable' && <Button kind="secondary" small onClick={() => setAction('applicable')}>Make Applicable…</Button>}
        {pending && canApproveNa(me.role) && (
          <Button small onClick={() => setAction('decide')} disabled={ownProposal} title={ownProposal ? 'You proposed it; another PI or ISF owner decides' : undefined}>Approve / reject N/A</Button>
        )}
        {item.reassess_due && canApproveNa(me.role) && <Button small onClick={() => setAction('confirm')}>Still Not Applicable</Button>}
      </div>
      {pending && ownProposal && <div style={muted}>You proposed this, so another PI or ISF owner approves it.</div>}

      <div style={card({ padding: '10px 12px' })}>
        <div style={{ fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '6px' }}>Records ({filed.length})</div>
        {filed.length === 0 ? <div style={muted}>No records filed yet.</div> : filed.map((r) => (
          <button key={r.id} type="button" onClick={() => openRecord(r)}
            style={{ display: 'block', width: '100%', textAlign: 'left', border: `0.5px solid ${C.border}`, borderRadius: '8px', padding: '7px 9px', marginBottom: '6px', cursor: 'pointer', background: C.bgCard, fontFamily: 'inherit' }}>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', color: C.text, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</span>
              {expiryBadge(r, localToday())}{statusBadge(r.status)}
            </div>
            <div style={muted}>{r.record_label ? `${r.record_label} · ` : ''}v{r.version_no ?? r.version} · {fmtDateTime(r.created_at)}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

function ReasonDialog({ title, label, placeholder, next, min = 3, onClose, onSave, saveLabel = 'Save', children }: {
  title: string; label: string; placeholder?: string; next: string; min?: number; onClose: () => void; onSave: (reason: string) => Promise<void>; saveLabel?: string; children?: React.ReactNode;
}) {
  const [text, setText] = useState('');
  const ok = text.trim().length >= min;
  return (
    <Dialog title={title} onClose={onClose} saveLabel={saveLabel} canSave={ok} onSave={() => onSave(text.trim())} next={next}>
      {children}
      <Field label={label} error={text && !ok ? `At least ${min} characters` : undefined}>{textarea(text, setText, placeholder)}</Field>
    </Dialog>
  );
}

function ItemActionDialog({ kind, scope, item, artifactName, siteId, studyId, me, onClose, act, onFiled }: {
  kind: Exclude<ItemAction, null | 'reassess'>; scope: 'item' | 'artifact'; item: Item; artifactName: string; siteId: string; studyId: string; me: Me;
  onClose: () => void; act: (body: Record<string, unknown>, done: string) => Promise<void>; onFiled: (msg: string) => Promise<void>;
}) {
  const [wholeArtifact, setWholeArtifact] = useState(scope === 'artifact');
  const [count, setCount] = useState(String(Math.max(item.expected_count, 2)));
  const [password, setPassword] = useState('');
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  const [comment, setComment] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [dupWarning, setDupWarning] = useState('');
  const [form, setForm] = useState<RecordForm>({ title: item.name, record_label: '', received_date: localToday(), effective_date: '', expiry_date: '', paper_location: '' });
  const scoped = (body: Record<string, unknown>) => (wholeArtifact ? { ...body, artifact_codes: [item.artifact_code], item_ids: [] } : { ...body, item_ids: [item.id] });
  const what = wholeArtifact ? `all placeholders of ${item.artifact_code} ${artifactName}` : `${item.subartifact_code} ${item.name}`;
  const scopeChoice = (
    <Field label="Apply to">
      <select value={wholeArtifact ? 'artifact' : 'item'} onChange={(e) => setWholeArtifact(e.target.value === 'artifact')} style={inputStyle}>
        <option value="item">This placeholder only ({item.name})</option>
        <option value="artifact">The whole artifact ({item.artifact_code} {artifactName})</option>
      </select>
    </Field>
  );

  switch (kind) {
    case 'file':
      return (
        <Dialog title={`File a record: ${item.name}`} onClose={onClose} saveLabel="File record" wide canSave={!!file && recordFormValid(form)}
          onSave={async () => {
            const r = await uploadForReceipt(file!, siteId, studyId, me.id);
            if (r.duplicates.length && !dupWarning) {
              setDupWarning(`This exact file is already filed as ${r.duplicates.map((d) => d.filed_name).join(', ')}.`);
              throw new Error('Same content already filed. Choose File record again to file it anyway.');
            }
            await isfApi('/records', { item_id: item.id, receipt_id: r.receipt_id, ...form, received_date: form.received_date || null,
              effective_date: form.effective_date || null, expiry_date: form.expiry_date || null, note });
            await onFiled(`Filed to ${item.subartifact_code} ${item.name} as Draft, version 1.`);
          }}
          next="The server stores the file under its SHA-256 fingerprint and names it in the ISF format. The record starts as Draft; send it for review when it's complete.">
          <Field label="File *" hint="PDF, Word, Excel, images. Up to 100 MB.">
            <input type="file" aria-label="File" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setDupWarning(''); }} style={{ fontSize: '12px' }} />
          </Field>
          {dupWarning && <div style={{ marginBottom: '10px' }}><Notice kind="warn">{dupWarning}</Notice></div>}
          <RecordFields form={form} setForm={setForm} />
          <Field label="Note (optional)">{textarea(note, setNote, '', 2)}</Field>
        </Dialog>
      );
    case 'count': {
      const n = Number(count);
      const ok = Number.isInteger(n) && n >= 1 && n <= 999;
      return (
        <ReasonDialog title="Expected number of records" label="Reason *" placeholder="e.g. Three sub-investigators on the delegation log" onClose={onClose}
          next={`${item.name} shows "x of ${ok ? n : '…'} filed" and counts as complete only when that many records are filed.`}
          onSave={async (reason) => { if (!ok) throw new Error('Enter a number from 1 to 999'); await act({ action: 'expected_count', item_ids: [item.id], count: n, reason }, 'Expected count saved.'); }}>
          <Field label="Expected records *" error={!ok ? 'Enter a number from 1 to 999' : undefined}>
            <input type="number" min={1} max={999} value={count} onChange={(e) => setCount(e.target.value)} style={{ ...inputStyle, width: '120px' }} />
          </Field>
        </ReasonDialog>
      );
    }
    case 'sponsor':
    case 'unsponsor':
      return (
        <ReasonDialog title={kind === 'sponsor' ? 'Provided by Sponsor' : 'Site keeps this record'} label="Reason *" onClose={onClose}
          placeholder={kind === 'sponsor' ? 'e.g. Sponsor keeps the IB in its TMF; site has portal access' : 'e.g. Site now keeps its own copy'}
          next={kind === 'sponsor' ? `${what} no longer count as missing for the site.` : `${what} are expected at the site again.`}
          onSave={(reason) => act(scoped({ action: 'provided_by_sponsor', provided: kind === 'sponsor', reason }), 'Saved.')}>
          {scopeChoice}
        </ReasonDialog>
      );
    case 'propose':
      return (
        <ReasonDialog title="Propose Not Applicable" label="Rationale *" min={10} saveLabel="Propose" onClose={onClose}
          placeholder="Why this doesn't apply to this study, e.g. Drug study; no device is used"
          next={`${what} stay Applicable until another PI or ISF owner approves with their password. Approved items stay visible, greyed out.`}
          onSave={(rationale) => act(scoped({ action: 'propose_na', rationale }), 'Proposed as Not Applicable. Another PI or ISF owner must approve it.')}>
          {scopeChoice}
        </ReasonDialog>
      );
    case 'applicable':
      return (
        <ReasonDialog title="Make Applicable" label="Reason *" placeholder="e.g. Device arm added in amendment 2" onClose={onClose}
          next={`${what} are expected again. Making something Applicable needs no approval.`}
          onSave={(reason) => act(scoped({ action: 'make_applicable', reason }), 'Applicable again.')}>
          {scopeChoice}
        </ReasonDialog>
      );
    case 'confirm':
      return (
        <ReasonDialog title="Still Not Applicable" label="Comment *" placeholder="e.g. Amendment 3 adds no device" onClose={onClose}
          next="The reassessment flag is cleared and your confirmation is recorded in the audit trail."
          onSave={(c) => act({ action: 'confirm_na', item_ids: [item.id], comment: c }, 'Confirmed as still Not Applicable.')} />
      );
    case 'decide': {
      const approve = decision === 'approve';
      return (
        <Dialog title="Decide Not Applicable" onClose={onClose} saveLabel={approve ? 'Approve (sign)' : 'Reject (sign)'} kind={approve ? 'primary' : 'danger'}
          canSave={password.length > 0 && (approve || comment.trim().length >= 3)}
          onSave={() => act({ action: 'decide_na', item_ids: [item.id], approve, comment, password },
            approve ? 'Approved as Not Applicable (signed).' : 'Not Applicable proposal rejected (signed).')}
          next={`Your decision is an electronic signature: your password is checked, and your name, the server's time and the meaning (${approve ? 'Approved as Not Applicable' : 'Rejected Not Applicable proposal'}) are recorded. ${approve ? 'The placeholder is greyed out and no longer expected.' : 'The placeholder stays expected.'}`}>
          <Notice kind="info">{item.subartifact_code} {item.name}<br />Proposed by {item.na_proposed_by_email}: {item.na_rationale}</Notice>
          <div style={{ height: '10px' }} />
          <Field label="Decision *">
            <select value={decision} onChange={(e) => setDecision(e.target.value as 'approve' | 'reject')} style={inputStyle}>
              <option value="approve">Approve: it is Not Applicable</option>
              <option value="reject">Reject: it is expected</option>
            </select>
          </Field>
          <Field label={approve ? 'Comment (optional)' : 'Why it is expected *'} error={!approve && comment && comment.trim().length < 3 ? 'At least 3 characters' : undefined}>{textarea(comment, setComment, '', 2)}</Field>
          <Field label="Your password *"><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} /></Field>
        </Dialog>
      );
    }
  }
}
