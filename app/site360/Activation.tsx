'use client';
// Part 70: the Site Activation checklist. Add the standard checklist to an empty list or one item at a time; mark an
// item done with the reviewer's initials; reopen, mark not applicable or restore with a reason; edit the description
// or comment (a done item or a new description needs a reason). Every change goes through /api/v1/site360/activation;
// the database stamps who and when and writes the audit trail. Nothing is deleted.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../lib/api/client';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  orange: '#C9470A', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', amber: '#93590A', amberBg: '#FFF4E0',
  blue: '#2349A8', grey: '#EEF0F5', white: '#FFFFFF', btnLine: '#DDE0E8', inputLine: '#CBD0DB',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const primaryBtn = (off = false): React.CSSProperties => ({ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap' });
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '8px 14px', background: C.white, color: C.ink, border: `1px solid ${C.btnLine}`, borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap' };
const smallBtn: React.CSSProperties = { ...secondaryBtn, padding: '5px 10px', fontSize: '12px' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '14px', fontFamily: FONT, padding: '9px 12px', border: `1px solid ${C.inputLine}`, borderRadius: '12px', background: C.white, color: C.ink };
const labelStyle: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: 700, color: C.ink, margin: '12px 0 5px' };
const th: React.CSSProperties = { textAlign: 'left', padding: '11px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', whiteSpace: 'nowrap', background: C.head };
const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13.5px', color: C.inkSoft, borderTop: `1px solid ${C.lineSoft}`, verticalAlign: 'top' };

type Item = {
  id: string; item_name: string; status: 'Open' | 'Closed' | 'N/A'; reviewer_initials: string | null; notes: string | null; na_reason: string | null;
  position: number | null; row_version: number; completed_at: string | null; completed_by_email: string | null; created_at: string; created_by_email: string | null;
};
type Data = { items: Item[]; can: { write: boolean } };
type Dialog = null | { kind: 'add' } | { kind: 'edit'; item: Item } | { kind: 'status'; item: Item; to: 'Open' | 'Closed' | 'N/A' };

const INITIALS_RE = /^[A-Za-z][A-Za-z. -]{0,9}$/;
const initialsOf = (name: string) => name.trim().split(/\s+/).filter(Boolean).map((w) => w[0]).join('').toUpperCase().slice(0, 4);
const when = (d: string | null) => (d ? new Date(d).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const pill = (text: string, color: string, bg: string) => <span style={{ fontSize: '12px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' }}>{text}</span>;
const statusPill = (s: string) => s === 'Closed' ? pill('Done', C.green, C.greenBg) : s === 'N/A' ? pill('Not applicable', C.inkFaint, C.grey) : pill('Open', C.amber, C.amberBg);

function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: C.white, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: '540px', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)', fontFamily: FONT }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <h2 style={{ fontSize: '19px', fontWeight: 720, letterSpacing: '-0.02em', color: C.ink, margin: 0 }}>{title}</h2>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.inkFaint }}>×</button>
        </div>
        {children}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: '18px' }}>{footer}</div>
      </div>
    </div>
  );
}
const WhatNext = ({ children }: { children: React.ReactNode }) => <p style={{ fontSize: '13px', color: C.inkFaint, margin: '14px 0 0' }}><strong style={{ color: C.ink }}>What happens next:</strong> {children}</p>;
const ErrorLine = ({ text }: { text: string }) => text ? <p role="alert" style={{ color: C.red, fontSize: '13.5px', margin: '10px 0 0' }}>{text}</p> : null;

export default function Activation({ studyId, studyCode, userName, onChanged }: { studyId: string; studyCode: string; userName: string; onChanged?: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [name, setName] = useState('');
  const [init, setInit] = useState('');
  const [notes, setNotes] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try { setData(await apiFetch<Data>(`/site360/activation?study=${studyId}`, { cache: 'no-store' })); setLoadErr(''); }
    catch (e) { setLoadErr(e instanceof Error ? e.message : 'The checklist could not be loaded.'); }
  }, [studyId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const canWrite = !!data?.can.write;
  const counted = items.filter((i) => i.status !== 'N/A');
  const done = counted.filter((i) => i.status === 'Closed').length;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setError('');
    try { await fn(); setDialog(null); await load(); onChanged?.(); setNotice(ok); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong. Try again.'); }
    finally { setBusy(false); }
  }
  const open = (d: Dialog, fill?: { name?: string; init?: string; notes?: string }) => {
    setError(''); setText(''); setName(fill?.name ?? ''); setInit(fill?.init ?? ''); setNotes(fill?.notes ?? ''); setDialog(d);
  };
  const short = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}...` : s);

  if (loadErr && !data) return <div role="alert" style={{ ...card, padding: '16px', color: C.red, fontFamily: FONT }}>{loadErr} <button style={secondaryBtn} onClick={() => void load()}>Try again</button></div>;
  if (!data) return <div style={{ ...card, padding: '16px', color: C.inkFaint, fontFamily: FONT }}>Loading the checklist...</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: FONT }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.ink, margin: 0 }}>Site Activation</h1>
          <p style={{ fontSize: '14px', color: C.inkFaint, margin: '4px 0 0' }}>{studyCode} · The regulatory documents and steps the site completes before the study opens.</p>
        </div>
        {canWrite && <button onClick={() => open({ kind: 'add' })} style={primaryBtn()}><i className="ti ti-plus" style={{ fontSize: '14px', marginRight: '6px' }} />Add item</button>}
      </div>

      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13.5px', borderRadius: '12px', padding: '10px 14px', background: C.greenBg, color: C.green }}>
        <span style={{ flex: 1 }}>{notice}</span>
        <button onClick={() => setNotice('')} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}

      {items.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: '10px' }}>
        {([
          ['Done', `${done} of ${counted.length}`, counted.length ? `${Math.round((done / counted.length) * 100)}% complete` : 'nothing to do', C.green],
          ['Open', String(counted.length - done), 'still to complete', C.amber],
          ['Not applicable', String(items.length - counted.length), 'kept on the list, not counted', C.inkFaint],
        ] as [string, string, string, string][]).map(([l, v, sub, c]) => (
          <div key={l} style={{ ...card, padding: '12px 14px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em' }}>{l}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: c, marginTop: '2px' }}>{v}</div>
            <div style={{ fontSize: '12px', color: C.inkFaint }}>{sub}</div>
          </div>
        ))}
      </div>}

      {items.length === 0 ? (
        <section aria-label="Checklist" style={{ ...card, padding: '22px', textAlign: 'center' }}>
          <div style={{ fontSize: '15px', fontWeight: 700, color: C.ink }}>No checklist items yet.</div>
          {canWrite ? <>
            <p style={{ fontSize: '13.5px', color: C.inkFaint, margin: '6px 0 14px' }}>Start with the standard list of 11 regulatory items (agreement, IRB approval, licences, consent, CVs, financial disclosure, debarment check, CTRA), then add or mark items not applicable.</p>
            <button disabled={busy} onClick={() => void run(() => apiFetch('/site360/activation', { method: 'POST', body: JSON.stringify({ kind: 'standard', study: studyId }) }), 'Standard checklist added.')} style={primaryBtn(busy)}>{busy ? 'Adding...' : 'Add the standard checklist'}</button>
            <ErrorLine text={dialog ? '' : error} />
          </> : <p style={{ fontSize: '13.5px', color: C.inkFaint, margin: '6px 0 0' }}>A site coordinator, investigator or regulatory user sets it up.</p>}
        </section>
      ) : (
        <section aria-label="Checklist" style={{ ...card, padding: 0, overflow: 'hidden', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['#', 'Item', 'Status', 'Initials', 'Comment', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{items.map((i, n) => (
              <tr key={i.id} style={{ opacity: i.status === 'N/A' ? 0.6 : 1 }}>
                <td style={{ ...td, width: '28px', color: C.inkFaint }}>{n + 1}</td>
                <td style={{ ...td, color: C.ink, fontWeight: 600, minWidth: '240px' }}>
                  {i.item_name}
                  {i.status === 'Closed' && <div style={{ fontSize: '12px', fontWeight: 500, color: C.green, marginTop: '3px' }}>Done {when(i.completed_at)}{i.completed_by_email ? ` by ${i.completed_by_email}` : ''}</div>}
                  {i.status === 'N/A' && i.na_reason && <div style={{ fontSize: '12px', fontWeight: 500, color: C.inkFaint, marginTop: '3px' }}>Not applicable: {i.na_reason}</div>}
                </td>
                <td style={td}>{statusPill(i.status)}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{i.reviewer_initials || '-'}</td>
                <td style={{ ...td, minWidth: '160px', whiteSpace: 'pre-wrap' }}>{i.notes || '-'}</td>
                <td style={{ ...td, textAlign: 'right' }}>
                  {canWrite && <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    {i.status === 'Open' && <button style={{ ...smallBtn, border: `1px solid ${C.green}`, color: C.green }} aria-label={`Mark done: ${short(i.item_name)}`} onClick={() => open({ kind: 'status', item: i, to: 'Closed' }, { init: initialsOf(userName), notes: i.notes ?? '' })}>Mark done</button>}
                    {i.status === 'Closed' && <button style={smallBtn} aria-label={`Reopen: ${short(i.item_name)}`} onClick={() => open({ kind: 'status', item: i, to: 'Open' })}>Reopen</button>}
                    {i.status !== 'N/A' && <button style={smallBtn} aria-label={`Edit: ${short(i.item_name)}`} onClick={() => open({ kind: 'edit', item: i }, { name: i.item_name, init: i.reviewer_initials ?? '', notes: i.notes ?? '' })}>Edit</button>}
                    {i.status !== 'N/A' && <button style={smallBtn} aria-label={`Not applicable: ${short(i.item_name)}`} onClick={() => open({ kind: 'status', item: i, to: 'N/A' })}>Not applicable</button>}
                    {i.status === 'N/A' && <button style={smallBtn} aria-label={`Restore: ${short(i.item_name)}`} onClick={() => open({ kind: 'status', item: i, to: 'Open' })}>Restore</button>}
                  </div>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      )}

      {dialog?.kind === 'add' && (() => {
        const off = busy || name.trim().length < 3;
        return (
          <Modal title="Add checklist item" onClose={() => setDialog(null)} footer={<>
            <button style={secondaryBtn} onClick={() => setDialog(null)}>Cancel</button>
            <button style={primaryBtn(off)} disabled={off} onClick={() => void run(() => apiFetch('/site360/activation', { method: 'POST', body: JSON.stringify({ kind: 'item', study: studyId, item_name: name.trim() }) }), 'Item added.')}>{busy ? 'Adding...' : 'Add item'}</button>
          </>}>
            <label style={labelStyle} htmlFor="sa-n">What needs to be done or collected</label>
            <textarea id="sa-n" rows={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="For example: Lab certificates (CAP/CLIA) and normal ranges" style={{ ...inputStyle, resize: 'vertical' }} />
            <WhatNext>the item is added at the end of the list as Open. Your name and the time are recorded.</WhatNext>
            <ErrorLine text={error} />
          </Modal>
        );
      })()}

      {dialog?.kind === 'edit' && (() => {
        const it = dialog.item;
        const needsReason = it.status === 'Closed' || name.trim() !== it.item_name;
        const initOk = it.status === 'Closed' ? INITIALS_RE.test(init.trim()) : !init.trim() || INITIALS_RE.test(init.trim());
        const off = busy || name.trim().length < 3 || !initOk || (needsReason && text.trim().length < 3);
        return (
          <Modal title="Edit checklist item" onClose={() => setDialog(null)} footer={<>
            <button style={secondaryBtn} onClick={() => setDialog(null)}>Cancel</button>
            <button style={primaryBtn(off)} disabled={off} onClick={() => void run(() => apiFetch('/site360/activation', { method: 'PATCH', body: JSON.stringify({ action: 'edit', id: it.id, row_version: it.row_version, item_name: name.trim(), reviewer_initials: init.trim(), notes: notes.trim(), reason: text.trim() }) }), 'Item updated.')}>{busy ? 'Saving...' : 'Save changes'}</button>
          </>}>
            <label style={labelStyle} htmlFor="se-n">Item</label>
            <textarea id="se-n" rows={2} value={name} onChange={(e) => setName(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} />
            <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '10px' }}>
              <div><label style={labelStyle} htmlFor="se-i">Initials</label>
                <input id="se-i" value={init} onChange={(e) => setInit(e.target.value)} maxLength={10} style={{ ...inputStyle, ...(initOk ? {} : { border: `1px solid ${C.red}` }) }} /></div>
              <div><label style={labelStyle} htmlFor="se-c">Comment</label>
                <input id="se-c" value={notes} onChange={(e) => setNotes(e.target.value)} style={inputStyle} /></div>
            </div>
            {needsReason && <><label style={labelStyle} htmlFor="se-r">Reason for the change</label>
              <input id="se-r" value={text} onChange={(e) => setText(e.target.value)} placeholder={it.status === 'Closed' ? 'For example: wrong ISF section noted' : 'For example: wording from the sponsor’s checklist'} style={inputStyle} /></>}
            <WhatNext>the item is updated. The old and new values, your name and the time go into the audit trail.</WhatNext>
            <ErrorLine text={error} />
          </Modal>
        );
      })()}

      {dialog?.kind === 'status' && (() => {
        const { item: it, to } = dialog;
        const isDone = to === 'Closed';
        const title = isDone ? 'Mark item done' : to === 'N/A' ? 'Mark not applicable' : it.status === 'N/A' ? 'Restore item' : 'Reopen item';
        const initOk = INITIALS_RE.test(init.trim());
        const off = busy || (isDone ? !initOk : text.trim().length < 3);
        return (
          <Modal title={title} onClose={() => setDialog(null)} footer={<>
            <button style={secondaryBtn} onClick={() => setDialog(null)}>Cancel</button>
            <button style={primaryBtn(off)} disabled={off} onClick={() => void run(() => apiFetch('/site360/activation', { method: 'PATCH', body: JSON.stringify({ action: 'status', id: it.id, row_version: it.row_version, status: to, initials: isDone ? init.trim() : '', text: isDone ? notes.trim() : text.trim() }) }),
              isDone ? 'Item marked done.' : to === 'N/A' ? 'Item marked not applicable.' : it.status === 'N/A' ? 'Item restored.' : 'Item reopened.')}>{busy ? 'Saving...' : title}</button>
          </>}>
            <p style={{ fontSize: '13.5px', color: C.ink, margin: '4px 0 0' }}>{it.item_name}</p>
            {isDone ? <>
              <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '10px' }}>
                <div><label style={labelStyle} htmlFor="ss-i">Reviewer initials</label>
                  <input id="ss-i" value={init} onChange={(e) => setInit(e.target.value)} maxLength={10} style={{ ...inputStyle, ...(initOk || !init ? {} : { border: `1px solid ${C.red}` }) }} /></div>
                <div><label style={labelStyle} htmlFor="ss-c">Comment (optional)</label>
                  <input id="ss-c" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="For example: filed in the ISF, expires 2027-06" style={inputStyle} /></div>
              </div>
            </> : <>
              <label style={labelStyle} htmlFor="ss-r">Reason</label>
              <input id="ss-r" value={text} onChange={(e) => setText(e.target.value)} placeholder={to === 'N/A' ? 'For example: no local lab used in this study' : 'For example: the document expired'} style={inputStyle} />
            </>}
            <WhatNext>{isDone ? 'the item counts as done, with your initials, name and the time.' : to === 'N/A' ? 'the item stays on the list but is not counted. It can be restored.' : 'the item is open again and counts as not done. The earlier completion stays in the audit trail.'} Your name, the time{isDone ? '' : ' and the reason'} go into the audit trail.</WhatNext>
            <ErrorLine text={error} />
          </Modal>
        );
      })()}
    </div>
  );
}
