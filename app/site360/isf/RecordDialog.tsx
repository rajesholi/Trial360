'use client';
// One ISF record: details, preview, every stored version, and the actions the signed-in user may take.
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { openFile, useSignedUrl } from '../../../lib/files';
import {
  Button, C, Dialog, expiryBadge, Field, ISF_BUCKET, Notice, card, fmtDate, fmtDateTime, fmtSize, inputStyle, isManager, isfApi,
  localToday, muted, statusBadge, td, textarea, th, uploadForReceipt, type IsfRecord, type Me, type RecordVersion, type Zone,
} from './ui';

type Action = null | 'new_version' | 'update' | 'move' | 'return' | 'archive' | 'restore' | 'comment' | 'approve' | 'submit';

export default function RecordDialog({ record, zones, me, page, onClose, onChanged }: {
  record: IsfRecord; zones: Zone[]; me: Me; onClose: () => void; onChanged: () => Promise<void>;
  /** Part 67: open the PDF preview at this page (a page Ask Trinity cited). */
  page?: number | null;
}) {
  const [versions, setVersions] = useState<RecordVersion[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [action, setAction] = useState<Action>(null);
  const [message, setMessage] = useState('');
  const preview = useSignedUrl(record.file_path, ISF_BUCKET);
  const manager = isManager(me.role);
  const archived = record.status === 'Archived';
  const ownVersion = versions?.[0]?.uploaded_by === me.id;

  useEffect(() => {
    let live = true;
    supabase.from('isf_document_versions').select('id, version_no, file_path, file_name, filed_name, file_size, file_hash, note, uploaded_by, uploaded_by_email, created_at')
      .eq('document_id', record.id).order('version_no', { ascending: false })
      .then(({ data, error }) => { if (!live) return; if (error) setLoadError(error.message); else setVersions((data ?? []) as RecordVersion[]); });
    return () => { live = false; };
  }, [record.id, record.version_no]);

  const run = async (body: Record<string, unknown>, done: string) => {
    await isfApi(`/records/${record.id}`, body);
    setAction(null);
    setMessage(done);
    await onChanged();
  };

  const isImage = /\.(png|jpe?g|gif|webp)$/i.test(record.file_name ?? '');
  const isPdf = /\.pdf$/i.test(record.file_name ?? '');

  return (
    <div style={{ position: 'fixed', inset: 0, background: C.overlay, zIndex: 1000, display: 'flex', justifyContent: 'flex-end' }}>
      <div role="dialog" aria-label={`Record ${record.title}`} style={{ background: C.bg, width: 'min(1100px, 100vw)', height: '100vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 18px', background: C.bgCard, borderBottom: `0.5px solid ${C.border}` }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '15px', fontWeight: 600, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{record.title}</div>
            <div style={muted}>{record.subartifact_code ?? record.artifact_num} · {record.artifact_name} · v{record.version_no ?? record.version}</div>
          </div>
          {expiryBadge(record, localToday())}{statusBadge(record.status)}
          <Button kind="secondary" small onClick={onClose}>Close</Button>
        </div>

        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          <div style={{ flex: 1, minWidth: 0, background: C.greyLight, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {!record.file_path ? <div style={muted}>No file</div>
              : !preview ? <div style={muted}>Loading preview…</div>
              : isImage ? <img src={preview} alt={record.file_name ?? ''} style={{ maxWidth: '100%', maxHeight: '100%' }} />
              : isPdf ? <iframe title="Preview" src={page ? `${preview}#page=${page}` : preview} style={{ width: '100%', height: '100%', border: 'none' }} />
              : <div style={{ textAlign: 'center' }}><div style={{ ...muted, marginBottom: '8px' }}>No preview for this file type.</div><Button kind="secondary" onClick={() => openFile(record.file_path!, ISF_BUCKET)}>Open file</Button></div>}
          </div>

          <aside style={{ width: '400px', overflowY: 'auto', padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', borderLeft: `0.5px solid ${C.border}` }}>
            {message && <Notice kind="ok" onClose={() => setMessage('')}>{message}</Notice>}
            {archived && <Notice kind="warn">Archived {fmtDateTime(record.archived_at)} by {record.archived_by}: {record.archive_reason}</Notice>}

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {record.status === 'Draft' && <Button small onClick={() => setAction('submit')}>Send for review</Button>}
              {record.status === 'Under Review' && manager && (
                <Button small onClick={() => setAction('approve')} disabled={ownVersion} title={ownVersion ? 'You uploaded this version; another person must approve it' : undefined}>Approve</Button>
              )}
              {(record.status === 'Under Review' || record.status === 'Approved') && manager && <Button small kind="secondary" onClick={() => setAction('return')}>Return to Draft</Button>}
              {!archived && <Button small kind="secondary" onClick={() => setAction('new_version')}><i className="ti ti-upload" />New version</Button>}
              {!archived && (record.status !== 'Approved' || manager) && <Button small kind="secondary" onClick={() => setAction('update')}>Edit details</Button>}
              {!archived && manager && <Button small kind="secondary" onClick={() => setAction('move')}>Move</Button>}
              <Button small kind="secondary" onClick={() => setAction('comment')}>Comment</Button>
              {!archived && manager && <Button small kind="danger" onClick={() => setAction('archive')}>Archive</Button>}
              {archived && manager && <Button small onClick={() => setAction('restore')}>Restore</Button>}
            </div>
            {ownVersion && record.status === 'Under Review' && manager && <div style={muted}>You uploaded this version, so another PI or ISF owner approves it.</div>}

            <div style={card({ padding: '12px 14px' })}>
              <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '8px', color: C.text }}>Details</div>
              {[
                ['Filed as', record.filed_name ?? record.file_name],
                ['Placeholder', `${record.subartifact_code ?? '-'}`],
                ['Label', record.record_label],
                ['Received', fmtDate(record.received_date)],
                ['Effective', fmtDate(record.effective_date)],
                ['Expires', fmtDate(record.expiry_date)],
                ['Paper original', record.paper_location],
                ['Filed by', `${record.uploaded_by_email ?? '-'} · ${fmtDateTime(record.created_at)}`],
                ['Sent for review', record.submitted_at ? `${record.submitted_by_email} · ${fmtDateTime(record.submitted_at)}` : null],
                ['Approved', record.approved_at ? `${record.approved_by_email} · ${fmtDateTime(record.approved_at)}` : null],
                ['SHA-256', record.file_hash],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', gap: '8px', fontSize: '11px', padding: '3px 0' }}>
                  <span style={{ width: '96px', flexShrink: 0, color: C.textMuted }}>{k}</span>
                  <span style={{ color: C.textSec, wordBreak: 'break-all' }}>{v || '-'}</span>
                </div>
              ))}
            </div>

            <div style={card({ padding: 0, overflow: 'hidden' })}>
              <div style={{ fontSize: '12px', fontWeight: 600, padding: '10px 14px', color: C.text }}>Versions</div>
              {loadError ? <div style={{ padding: '0 14px 12px' }}><Notice kind="error">{loadError}</Notice></div>
                : !versions ? <div style={{ ...muted, padding: '0 14px 12px' }}>Loading…</div>
                : versions.length === 0 ? <div style={{ ...muted, padding: '0 14px 12px' }}>Filed before versions were kept (no history).</div>
                : (
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr style={{ background: C.bg }}>{['v', 'File', 'By', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                    <tbody>{versions.map((v) => (
                      <tr key={v.id} style={{ borderTop: `0.5px solid ${C.border}` }}>
                        <td style={td}>{v.version_no}</td>
                        <td style={td}><div style={{ wordBreak: 'break-all' }}>{v.filed_name}</div><div style={muted}>{fmtSize(v.file_size)}{v.note ? ` · ${v.note}` : ''}</div></td>
                        <td style={td}><div>{v.uploaded_by_email}</div><div style={muted}>{fmtDateTime(v.created_at)}</div></td>
                        <td style={td}><Button small kind="ghost" onClick={() => openFile(v.file_path, ISF_BUCKET)} title="Open this version"><i className="ti ti-external-link" /></Button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                )}
            </div>

            <div style={card({ padding: '12px 14px' })}>
              <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', color: C.text }}>Comments</div>
              {record.comments ? record.comments.split('\n').map((c, i) => <div key={i} style={{ fontSize: '11px', color: C.textSec, marginBottom: '4px' }}>{c}</div>)
                : <div style={muted}>No comments.</div>}
            </div>
          </aside>
        </div>
      </div>

      {action && <ActionDialog action={action} record={record} zones={zones} me={me} onClose={() => setAction(null)} run={run} />}
    </div>
  );
}

function ActionDialog({ action, record, zones, me, onClose, run }: {
  action: Exclude<Action, null>; record: IsfRecord; zones: Zone[]; me: Me; onClose: () => void; run: (b: Record<string, unknown>, done: string) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [dupes, setDupes] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    title: record.title, record_label: record.record_label ?? '', received_date: record.received_date ?? '', effective_date: record.effective_date ?? '',
    expiry_date: record.expiry_date ?? '', paper_location: record.paper_location ?? '',
  });
  const [target, setTarget] = useState('');
  const targets = useMemo(() => zones.flatMap((z) => z.sections.flatMap((s) => s.artifacts.flatMap((a) => a.items
    .filter((i) => i.applicability !== 'Not Applicable' && i.id !== record.index_item_id)
    .map((i) => ({ id: i.id, label: `${i.subartifact_code} · ${a.name} › ${i.name}` }))))), [zones, record.index_item_id]);
  const reasonOk = text.trim().length >= 3;

  switch (action) {
    case 'submit':
      return <Dialog title="Send for review" onClose={onClose} saveLabel="Send for review" onSave={() => run({ action: 'submit', comment: text }, 'Sent for review.')}
        next="The record becomes Under Review. A PI or ISF owner who did not upload this version approves it or returns it to Draft.">
        <Field label="Comment (optional)">{textarea(text, setText)}</Field>
      </Dialog>;
    case 'approve':
      return <Dialog title="Approve record" onClose={onClose} saveLabel="Approve" onSave={() => run({ action: 'approve', comment: text }, 'Approved.')}
        next="The record is Approved with your name and the server's time in the audit trail. A new version later sends it back to Draft.">
        <Field label="Comment (optional)">{textarea(text, setText)}</Field>
      </Dialog>;
    case 'return':
      return <Dialog title="Return to Draft" onClose={onClose} saveLabel="Return to Draft" canSave={reasonOk} onSave={() => run({ action: 'return', comment: text }, 'Returned to Draft.')}
        next="The record goes back to Draft and the uploader sees what needs fixing in its comments.">
        <Field label="What needs fixing *" error={text && !reasonOk ? 'At least 3 characters' : undefined}>{textarea(text, setText)}</Field>
      </Dialog>;
    case 'comment':
      return <Dialog title="Add a comment" onClose={onClose} saveLabel="Add comment" canSave={text.trim().length > 0} onSave={() => run({ action: 'comment', text }, 'Comment added.')}>
        <Field label="Comment *">{textarea(text, setText)}</Field>
      </Dialog>;
    case 'archive':
      return <Dialog title="Archive record" kind="danger" onClose={onClose} saveLabel="Archive" canSave={reasonOk} onSave={() => run({ action: 'archive', reason: text }, 'Archived.')}
        next="The record and all its versions are kept but no longer count for this placeholder. It can be restored from Archived.">
        <Field label="Reason *" error={text && !reasonOk ? 'At least 3 characters' : undefined}>{textarea(text, setText, 'e.g. Superseded by the amended approval letter')}</Field>
      </Dialog>;
    case 'restore':
      return <Dialog title="Restore record" onClose={onClose} saveLabel="Restore" canSave={reasonOk} onSave={() => run({ action: 'restore', reason: text }, 'Restored.')}
        next={`The record returns to ${record.pre_archive_status && record.pre_archive_status !== 'Archived' ? record.pre_archive_status : 'Draft'} and counts for its placeholder again.`}>
        <Field label="Reason *">{textarea(text, setText)}</Field>
      </Dialog>;
    case 'move':
      return <Dialog title="Move to another placeholder" onClose={onClose} saveLabel="Move" canSave={!!target && reasonOk} wide
        onSave={() => run({ action: 'move', item_id: target, reason: text }, 'Moved.')}
        next="Only the record's place in the ISF changes; the stored files and versions are untouched. The move is logged with your reason.">
        <Field label="New placeholder *">
          <select value={target} onChange={(e) => setTarget(e.target.value)} style={inputStyle}>
            <option value="">Choose…</option>
            {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </Field>
        <Field label="Reason *">{textarea(text, setText, 'e.g. This is the IRB decision letter, not the submission')}</Field>
      </Dialog>;
    case 'update':
      return <Dialog title="Edit details" onClose={onClose} saveLabel="Save changes" canSave={form.title.trim().length >= 2 && reasonOk}
        onSave={() => run({ action: 'update', ...form, received_date: form.received_date || null, effective_date: form.effective_date || null, expiry_date: form.expiry_date || null, reason: text }, 'Details saved.')}
        next="Each changed detail is recorded in the audit trail with its old value, new value and your reason.">
        <RecordFields form={form} setForm={setForm} />
        <Field label="Reason for the change *">{textarea(text, setText, '', 2)}</Field>
      </Dialog>;
    case 'new_version':
      return <Dialog title="Upload a new version" onClose={onClose} saveLabel="Upload version" canSave={!!file && reasonOk}
        onSave={async () => {
          const r = await uploadForReceipt(file!, record.site_id, record.study_id, me.id);
          if (r.duplicates.length && !dupes) {
            setDupes(`This exact file is already in the ISF as ${r.duplicates.map((d) => `${d.filed_name}`).join(', ')}. Upload again to continue anyway.`);
            throw new Error('Same content already filed. Choose Upload version again to continue.');
          }
          await run({ action: 'new_version', receipt_id: r.receipt_id, note: text }, 'New version uploaded.');
        }}
        next={`The file is stored as version ${(record.version_no ?? 0) + 1}. Earlier versions are kept. ${record.status !== 'Draft' ? 'The record goes back to Draft for review.' : ''}`}>
        <Field label="File *">
          <input ref={fileRef} type="file" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setDupes(''); }} style={{ fontSize: '12px' }} />
        </Field>
        {dupes && <div style={{ marginBottom: '10px' }}><Notice kind="warn">{dupes}</Notice></div>}
        <Field label="What changed *">{textarea(text, setText, 'e.g. Signed copy replacing the unsigned draft', 2)}</Field>
      </Dialog>;
  }
}

export type RecordForm = { title: string; record_label: string; received_date: string; effective_date: string; expiry_date: string; paper_location: string };

export function RecordFields({ form, setForm }: { form: RecordForm; setForm: (f: RecordForm) => void }) {
  const set = (k: keyof RecordForm) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const today = localToday();
  const expiryBad = !!form.expiry_date && !!form.effective_date && form.expiry_date < form.effective_date;
  return (
    <>
      <Field label="Title *" error={form.title && form.title.trim().length < 2 ? 'At least 2 characters' : undefined}>
        <input value={form.title} onChange={set('title')} maxLength={300} style={inputStyle} />
      </Field>
      <Field label="Label" hint="Which person, visit or participant this record is for, e.g. Dr Patel or Visit 3">
        <input value={form.record_label} onChange={set('record_label')} maxLength={200} style={inputStyle} />
      </Field>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
        <Field label="Received" error={form.received_date > today ? 'Not in the future' : undefined}><input type="date" max={today} value={form.received_date} onChange={set('received_date')} style={inputStyle} /></Field>
        <Field label="Effective"><input type="date" value={form.effective_date} onChange={set('effective_date')} style={inputStyle} /></Field>
        <Field label="Expires" error={expiryBad ? 'Before the effective date' : undefined}><input type="date" value={form.expiry_date} onChange={set('expiry_date')} style={inputStyle} /></Field>
      </div>
      <Field label="Paper original location" hint="Only if a paper original is kept, e.g. Binder 2, tab 5">
        <input value={form.paper_location} onChange={set('paper_location')} maxLength={500} style={inputStyle} />
      </Field>
    </>
  );
}

export const recordFormValid = (f: RecordForm) => f.title.trim().length >= 2 && !(f.received_date > localToday())
  && !(f.expiry_date && f.effective_date && f.expiry_date < f.effective_date);
