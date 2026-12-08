'use client';
// Part 62a: IP & Supplies with drug accountability. Items (product + lot) and their ledger: every receipt, dispensing,
// return, return to sponsor, destruction and correction. All changes go through /api/v1/site360/supplies; the balance,
// who and when are set by the database. Nothing is edited or deleted: mistakes are corrected with a reason.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { apiFetch } from '../../lib/api/client';
import { IP_TXN_TYPES, type IpTxnType } from '../../lib/site360Study';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const MONO = "'IBM Plex Mono',ui-monospace,monospace";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  orange: '#C9470A', peach: '#FDF3EC', brand: '#F1590F', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC',
  amber: '#93590A', amberBg: '#FFF4E0', blue: '#2349A8', blueBg: '#EAF0FD', white: '#FFFFFF',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const primaryBtn = (off = false): React.CSSProperties => ({ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap' });
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '8px 14px', background: C.white, color: C.ink, border: '1px solid #DDE0E8', borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '14px', fontFamily: FONT, padding: '9px 12px', border: '1px solid #CBD0DB', borderRadius: '12px', background: C.white, color: C.ink };
const labelStyle: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: 700, color: C.ink, margin: '12px 0 5px' };
const th: React.CSSProperties = { textAlign: 'left', padding: '11px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13.5px', color: C.inkSoft, borderTop: `1px solid ${C.lineSoft}`, verticalAlign: 'middle' };

type Item = { id: string; item_name: string; lot_number: string | null; expiry_date: string | null; storage_condition: string | null; unit: string; quantity_on_site: number; status: string; retired_at: string | null; retired_reason: string | null };
type Txn = { id: string; item_id: string; txn_type: IpTxnType; quantity: number; balance_after: number; event_date: string; participant_id: string | null; notes: string | null; reason: string | null; recorded_by_email: string | null; recorded_at: string };
type Participant = { id: string; participant_code: string | null; full_name?: string | null };

const ADDS: Record<IpTxnType, 1 | -1 | 0> = { Received: 1, Returned: 1, Dispensed: -1, 'Returned to sponsor': -1, Destroyed: -1, Correction: 0 };
const TXN_HELP: Record<IpTxnType, string> = {
  Received: 'Stock arrived at the site (for example a shipment from the sponsor).',
  Dispensed: 'Given to a participant.',
  Returned: 'Brought back by a participant (unused or partly used).',
  'Returned to sponsor': 'Sent back to the sponsor or depot.',
  Destroyed: 'Destroyed at the site under the sponsor\'s instructions.',
  Correction: 'Fixes a counting or entry mistake. Use a minus number to take away. A reason is required.',
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = (d: string | null) => (d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '-');
const num = (n: number) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 });

export default function Supplies({ studyUuid, studyCode, canRecord, participants, onChange }: { studyUuid: string; studyCode: string; canRecord: boolean; participants: Participant[]; onChange: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [showRetired, setShowRetired] = useState(false);
  const [dialog, setDialog] = useState<null | { kind: 'add' } | { kind: 'record'; item: Item } | { kind: 'retire'; item: Item }>(null);

  const load = useCallback(async () => {
    const [it, tx] = await Promise.all([
      supabase.from('ip_inventory').select('id, item_name, lot_number, expiry_date, storage_condition, unit, quantity_on_site, status, retired_at, retired_reason').eq('study_id', studyUuid).order('created_at'),
      supabase.from('ip_transactions').select('id, item_id, txn_type, quantity, balance_after, event_date, participant_id, notes, reason, recorded_by_email, recorded_at').eq('study_id', studyUuid).order('recorded_at'),
    ]);
    const failed = it.error || tx.error;
    if (failed) { setLoadError(failed.message); return; }
    setLoadError(''); setItems((it.data ?? []) as Item[]); setTxns((tx.data ?? []) as Txn[]);
  }, [studyUuid]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const codeOf = useMemo(() => Object.fromEntries(participants.map((p) => [p.id, p.participant_code || 'Participant'])), [participants]);
  const now = Date.now();
  const expiryTone = (d: string | null) => {
    if (!d) return null;
    const t = new Date(`${d}T23:59:59`).getTime();
    return t < now ? { color: C.red, bg: C.redBg, text: 'Expired' } : t < now + 30 * 86400000 ? { color: C.amber, bg: C.amberBg, text: 'Expires soon' } : null;
  };
  const shown = (items ?? []).filter((i) => showRetired || !i.retired_at);
  const retiredCount = (items ?? []).filter((i) => i.retired_at).length;

  // Reload first, so the success message never sits next to an old balance.
  async function done(text: string) { await load(); setDialog(null); setNotice(text); onChange(); }

  function downloadCsv() {
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const byId = Object.fromEntries((items ?? []).map((i) => [i.id, i]));
    const rows = [['Study', 'Product', 'Lot', 'Expiry', 'Unit', 'Date', 'What happened', 'Quantity', 'Balance after', 'Participant', 'Notes', 'Reason', 'Recorded by', 'Recorded at (UTC)']];
    for (const t of txns) {
      const i = byId[t.item_id];
      rows.push([studyCode, i?.item_name, i?.lot_number, i?.expiry_date, i?.unit, t.event_date, t.txn_type, String(t.quantity), String(t.balance_after),
        t.participant_id ? codeOf[t.participant_id] ?? '' : '', t.notes, t.reason, t.recorded_by_email, t.recorded_at].map((v) => String(v ?? '')));
    }
    const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${studyCode}-ip-accountability-${today()}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontFamily: FONT, color: C.ink }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', margin: 0 }}>IP & Supplies</h1>
          <p style={{ fontSize: '14px', color: C.inkFaint, margin: '4px 0 0', maxWidth: '720px' }}>Drug accountability for {studyCode}: every receipt, dispensing, return and destruction, with a running balance. Entries are never changed or deleted; a mistake is fixed with a correction and a reason.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button onClick={downloadCsv} disabled={!txns.length} style={{ ...secondaryBtn, opacity: txns.length ? 1 : 0.5, cursor: txns.length ? 'pointer' : 'not-allowed' }}><i className="ti ti-download" style={{ fontSize: '14px', marginRight: '6px' }} />Download log (CSV)</button>
          {canRecord && <button onClick={() => setDialog({ kind: 'add' })} style={primaryBtn()}><i className="ti ti-plus" style={{ fontSize: '14px', marginRight: '6px' }} />Add item</button>}
        </div>
      </div>

      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13.5px', borderRadius: '12px', padding: '10px 14px', background: C.greenBg, color: C.green }}>
        <span style={{ flex: 1 }}>{notice}</span>
        <button onClick={() => setNotice(null)} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}
      {!canRecord && <div style={{ fontSize: '13.5px', color: C.inkFaint }}>Your role can view the accountability log but not record changes.</div>}

      {loadError ? <div role="alert" style={{ ...card, padding: '16px', color: C.red, fontSize: '14px' }}>Could not load supplies: {loadError}</div>
        : items === null ? <div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>Loading supplies...</div>
        : shown.length === 0 ? <div style={{ ...card, padding: '2.5rem 1rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>{canRecord ? 'No items yet. Add the study product and lot, then record what the site receives.' : 'No items yet.'}</div>
        : (
          <div style={{ ...card, overflow: 'hidden', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '860px' }}>
              <thead><tr style={{ background: C.head }}>{['Product', 'Lot', 'Expiry', 'Storage', 'On hand', ''].map((h) => <th key={h || 'a'} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {shown.map((i) => {
                  const ex = expiryTone(i.expiry_date);
                  const ledger = txns.filter((t) => t.item_id === i.id);
                  return [
                    <tr key={i.id} style={{ opacity: i.retired_at ? 0.6 : 1 }}>
                      <td style={td}><div style={{ fontWeight: 700, color: C.ink }}>{i.item_name}</div>{i.retired_at && <div style={{ fontSize: '12px', color: C.inkFaint }}>Retired {day(i.retired_at)}{i.retired_reason ? `: ${i.retired_reason}` : ''}</div>}</td>
                      <td style={{ ...td, fontFamily: MONO, fontSize: '12.5px' }}>{i.lot_number || '-'}</td>
                      <td style={td}>{day(i.expiry_date)} {ex && <span style={{ marginLeft: '6px', fontSize: '12px', fontWeight: 700, padding: '2px 9px', borderRadius: '999px', background: ex.bg, color: ex.color }}>{ex.text}</span>}</td>
                      <td style={td}>{i.storage_condition || '-'}</td>
                      <td style={td}><span style={{ fontSize: '20px', fontWeight: 740, color: Number(i.quantity_on_site) > 0 ? C.ink : C.muted, fontVariantNumeric: 'tabular-nums' }}>{num(i.quantity_on_site)}</span> <span style={{ fontSize: '12.5px', color: C.inkFaint }}>{i.unit}</span></td>
                      <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button onClick={() => setOpen((o) => ({ ...o, [i.id]: !o[i.id] }))} aria-expanded={!!open[i.id]} aria-label={`Ledger for ${i.item_name}${i.lot_number ? ` lot ${i.lot_number}` : ''}`} style={{ ...secondaryBtn, padding: '6px 12px', fontSize: '12.5px' }}>
                          Ledger ({ledger.length}) <i className={`ti ti-chevron-${open[i.id] ? 'up' : 'down'}`} style={{ fontSize: '13px' }} />
                        </button>
                        {canRecord && !i.retired_at && <>
                          {' '}<button onClick={() => setDialog({ kind: 'record', item: i })} aria-label={`Record for ${i.item_name}${i.lot_number ? ` lot ${i.lot_number}` : ''}`} style={{ ...primaryBtn(), padding: '7px 14px', fontSize: '12.5px' }}>Record</button>
                          {' '}<button onClick={() => setDialog({ kind: 'retire', item: i })} aria-label={`Retire ${i.item_name}${i.lot_number ? ` lot ${i.lot_number}` : ''}`} style={{ ...secondaryBtn, padding: '6px 12px', fontSize: '12.5px' }}>Retire</button>
                        </>}
                      </td>
                    </tr>,
                    open[i.id] && (
                      <tr key={`${i.id}-ledger`}><td colSpan={6} style={{ ...td, background: '#FBFBFD', padding: '8px 14px 14px' }}>
                        {ledger.length === 0 ? <div style={{ fontSize: '13.5px', color: C.inkFaint, padding: '8px 0' }}>Nothing recorded yet.</div> : (
                          <table aria-label={`Ledger for ${i.item_name}`} style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <thead><tr>{['Date', 'What happened', 'Quantity', 'Balance', 'Participant', 'Notes or reason', 'Recorded by'].map((h) => <th key={h} style={{ ...th, padding: '8px 10px' }}>{h}</th>)}</tr></thead>
                            <tbody>{ledger.map((t) => (
                              <tr key={t.id}>
                                <td style={{ ...td, padding: '9px 10px' }}>{day(t.event_date)}</td>
                                <td style={{ ...td, padding: '9px 10px', fontWeight: 600, color: C.ink }}>{t.txn_type}</td>
                                <td style={{ ...td, padding: '9px 10px', fontWeight: 700, color: Number(t.quantity) > 0 ? C.green : C.red, fontVariantNumeric: 'tabular-nums' }}>{Number(t.quantity) > 0 ? '+' : ''}{num(t.quantity)}</td>
                                <td style={{ ...td, padding: '9px 10px', fontVariantNumeric: 'tabular-nums' }}>{num(t.balance_after)}</td>
                                <td style={{ ...td, padding: '9px 10px', fontFamily: MONO, fontSize: '12.5px' }}>{t.participant_id ? codeOf[t.participant_id] ?? 'Participant' : '-'}</td>
                                <td style={{ ...td, padding: '9px 10px' }}>{[t.notes, t.reason && `Reason: ${t.reason}`].filter(Boolean).join(' · ') || '-'}</td>
                                <td style={{ ...td, padding: '9px 10px', fontSize: '12.5px' }} title={new Date(t.recorded_at).toLocaleString()}>{(t.recorded_by_email || '').split('@')[0] || '-'}<div style={{ color: C.muted }}>{new Date(t.recorded_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div></td>
                              </tr>
                            ))}</tbody>
                          </table>
                        )}
                      </td></tr>
                    ),
                  ];
                })}
              </tbody>
            </table>
          </div>
        )}
      {retiredCount > 0 && <button onClick={() => setShowRetired((v) => !v)} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', cursor: 'pointer', fontFamily: FONT, fontSize: '13px', fontWeight: 600, color: C.orange, padding: 0 }}>{showRetired ? 'Hide' : 'Show'} retired items ({retiredCount})</button>}

      {dialog?.kind === 'add' && <AddDialog studyUuid={studyUuid} onClose={() => setDialog(null)} onDone={(n) => done(`${n} added. Record what the site receives to set its balance.`)} />}
      {dialog?.kind === 'record' && <RecordDialog item={dialog.item} participants={participants} onClose={() => setDialog(null)} onDone={(t) => done(`${t} recorded for ${dialog.item.item_name}.`)} />}
      {dialog?.kind === 'retire' && <RetireDialog item={dialog.item} onClose={() => setDialog(null)} onDone={() => done(`${dialog.item.item_name} retired. Its ledger is kept.`)} />}
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-label={title} style={{ background: C.white, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: '500px', maxHeight: '90vh', overflowY: 'auto', fontFamily: FONT, boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)' }}>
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
const Buttons = ({ onClose, onSave, label, busy, off }: { onClose: () => void; onSave: () => void; label: string; busy: boolean; off: boolean }) => (
  <div style={{ display: 'flex', gap: '8px', marginTop: '18px' }}>
    <button onClick={onClose} style={{ ...secondaryBtn, flex: 1 }}>Cancel</button>
    <button onClick={onSave} disabled={busy || off} style={{ ...primaryBtn(busy || off), flex: 2 }}>{busy ? 'Saving...' : label}</button>
  </div>
);

function AddDialog({ studyUuid, onClose, onDone }: { studyUuid: string; onClose: () => void; onDone: (name: string) => void }) {
  const [f, setF] = useState({ item_name: '', lot_number: '', expiry_date: '', storage_condition: '', unit: 'units' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true); setErr('');
    try { await apiFetch('/site360/supplies', { method: 'POST', body: JSON.stringify({ study: studyUuid, ...f, expiry_date: f.expiry_date || null }) }); onDone(f.item_name.trim()); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog title="Add a supply item" onClose={onClose}>
      <label style={labelStyle} htmlFor="ip-name">Product *</label>
      <input id="ip-name" value={f.item_name} onChange={(e) => setF({ ...f, item_name: e.target.value })} placeholder="e.g. Study drug 10 mg tablets" style={inputStyle} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <div><label style={labelStyle} htmlFor="ip-lot">Lot number</label><input id="ip-lot" value={f.lot_number} onChange={(e) => setF({ ...f, lot_number: e.target.value })} style={inputStyle} /></div>
        <div><label style={labelStyle} htmlFor="ip-exp">Expiry date</label><input id="ip-exp" type="date" value={f.expiry_date} onChange={(e) => setF({ ...f, expiry_date: e.target.value })} style={inputStyle} /></div>
        <div><label style={labelStyle} htmlFor="ip-storage">Storage</label><input id="ip-storage" value={f.storage_condition} onChange={(e) => setF({ ...f, storage_condition: e.target.value })} placeholder="e.g. 2 to 8 °C" style={inputStyle} /></div>
        <div><label style={labelStyle} htmlFor="ip-unit">Counted in</label><input id="ip-unit" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="tablets, kits, vials" style={inputStyle} /></div>
      </div>
      <Next>the item is listed with 0 on hand. Record what the site receives to set its balance. The change goes into the audit trail with your name and the time.</Next>
      <ErrorBox text={err} />
      <Buttons onClose={onClose} onSave={save} label="Add item" busy={busy} off={f.item_name.trim().length < 2} />
    </Dialog>
  );
}

// Part 65a: exported for the participant page, where lockParticipant fixes the participant and offers dispense or return only.
export function RecordDialog({ item, participants, lockParticipant, onClose, onDone }: { item: Item; participants: Participant[]; lockParticipant?: Participant; onClose: () => void; onDone: (type: string) => void }) {
  const [type, setType] = useState<IpTxnType>(lockParticipant ? 'Dispensed' : 'Received');
  const [qty, setQty] = useState('');
  const [date, setDate] = useState(today());
  const [pid, setPid] = useState(lockParticipant?.id ?? '');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const q = Number(qty);
  const needsP = type === 'Dispensed' || type === 'Returned';
  const delta = type === 'Correction' ? q : ADDS[type] * Math.abs(q);
  const after = Number(item.quantity_on_site) + (Number.isFinite(delta) ? delta : 0);
  const problems = [
    !qty || !Number.isFinite(q) || q === 0 ? 'Enter a quantity.' : type !== 'Correction' && q < 0 ? 'Enter a quantity above zero.' : null,
    !date ? 'Enter the date.' : date > today() ? 'The date can\'t be in the future.' : null,
    needsP && !pid ? 'Choose the participant.' : null,
    type === 'Correction' && reason.trim().length < 3 ? 'Give a reason of at least 3 characters.' : null,
    after < 0 ? `That is more than the ${num(item.quantity_on_site)} ${item.unit} on hand.` : null,
  ].filter(Boolean) as string[];
  const save = async () => {
    setBusy(true); setErr('');
    try {
      await apiFetch(`/site360/supplies/${item.id}/transactions`, { method: 'POST', body: JSON.stringify({ type, quantity: q, event_date: date, participant_id: needsP ? pid : null, notes, reason }) });
      onDone(type);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog title={`Record for ${item.item_name}`} onClose={onClose}>
      <div style={{ fontSize: '13.5px', color: C.inkFaint }}>{item.lot_number ? `Lot ${item.lot_number} · ` : ''}{num(item.quantity_on_site)} {item.unit} on hand</div>
      <label style={labelStyle} htmlFor="tx-type">What happened</label>
      <select id="tx-type" value={type} onChange={(e) => { setType(e.target.value as IpTxnType); setPid(lockParticipant?.id ?? ''); }} style={inputStyle}>
        {IP_TXN_TYPES.filter((t) => !lockParticipant || t === 'Dispensed' || t === 'Returned').map((t) => <option key={t} value={t}>{t}</option>)}
      </select>
      <div style={{ fontSize: '12.5px', color: C.inkFaint, marginTop: '5px' }}>{TXN_HELP[type]}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <div><label style={labelStyle} htmlFor="tx-qty">Quantity ({item.unit})</label><input id="tx-qty" type="number" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} style={inputStyle} /></div>
        <div><label style={labelStyle} htmlFor="tx-date">Date it happened</label><input id="tx-date" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} /></div>
      </div>
      {needsP && lockParticipant && <div style={{ fontSize: '13.5px', color: C.inkSoft, marginTop: '12px' }}>Participant: <strong style={{ fontFamily: MONO }}>{lockParticipant.participant_code || lockParticipant.full_name || 'Participant'}</strong></div>}
      {needsP && !lockParticipant && <>
        <label style={labelStyle} htmlFor="tx-p">Participant</label>
        <select id="tx-p" value={pid} onChange={(e) => setPid(e.target.value)} style={inputStyle}>
          <option value="">Choose a participant</option>
          {participants.map((p) => <option key={p.id} value={p.id}>{p.participant_code || p.full_name || 'Participant'}</option>)}
        </select>
      </>}
      <label style={labelStyle} htmlFor="tx-notes">Notes</label>
      <input id="tx-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={type === 'Received' ? 'e.g. shipment number' : 'Optional'} style={inputStyle} />
      {type === 'Correction' && <><label style={labelStyle} htmlFor="tx-reason">Reason *</label><input id="tx-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. count after inventory check" style={inputStyle} /></>}
      {problems.length > 0 && (qty || type === 'Correction') && <div style={{ marginTop: '8px', fontSize: '12.5px', color: C.red }}>{problems[0]}</div>}
      <Next>the balance becomes <strong>{num(Math.max(after, 0))} {item.unit}</strong>. The entry is added to the ledger with your name and the time and can&apos;t be changed later; a mistake is fixed with a correction.</Next>
      <ErrorBox text={err} />
      <Buttons onClose={onClose} onSave={save} label={`Record ${type.toLowerCase()}`} busy={busy} off={problems.length > 0} />
    </Dialog>
  );
}

function RetireDialog({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true); setErr('');
    try { await apiFetch(`/site360/supplies/${item.id}/retire`, { method: 'POST', body: JSON.stringify({ reason }) }); onDone(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog title={`Retire ${item.item_name}`} onClose={onClose}>
      {Number(item.quantity_on_site) > 0 && <div style={{ fontSize: '13.5px', color: C.amber, background: C.amberBg, borderRadius: '12px', padding: '10px 12px', marginTop: '8px' }}>{num(item.quantity_on_site)} {item.unit} are still on hand. Usually you record them as returned to sponsor or destroyed first.</div>}
      <label style={labelStyle} htmlFor="rt-reason">Reason *</label>
      <input id="rt-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. lot replaced by a new lot" style={inputStyle} />
      <Next>the item moves to retired items with its full ledger. Nothing more can be recorded for it.</Next>
      <ErrorBox text={err} />
      <Buttons onClose={onClose} onSave={save} label="Retire item" busy={busy} off={reason.trim().length < 3} />
    </Dialog>
  );
}
