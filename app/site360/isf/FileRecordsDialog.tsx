'use client';
// File one or many records (docs/isf/plan.md Phase 4). Each file is uploaded and hashed by the server as soon as it is
// added; when the site has AI filing suggestions on, the AI suggests placeholders (Fix 6 rules: >= 70% pre-selects,
// 20-69% shown as choices, below that a note only). The person checks every row and files; nothing is filed by the AI.
import { useMemo, useRef, useState } from 'react';
import {
  Badge, Button, C, Notice, errorText, inputStyle, isfApi, localToday, muted, td, th, uploadForReceipt,
  type Item, type Me, type Zone,
} from './ui';

type Suggestion = { subartifact_code: string; label: string; confidence: number; reason: string; evidence: { page: number; quote: string }[] };
type AiResult = { outcome: 'prefill' | 'suggest' | 'no_clear_match' | 'not_trial_record'; overall_reason: string; suggestions: Suggestion[]; low_confidence_guesses: Suggestion[] };
type Row = {
  key: string; file: File; status: 'uploading' | 'suggesting' | 'ready' | 'filing' | 'filed' | 'failed';
  receipt?: string; duplicates?: string[]; ai?: AiResult; aiError?: string; error?: string;
  itemId: string; title: string; received: string; label: string; reason: string;
};

const MAX_FILES = 50;
const PARALLEL = 3;

/** Same rule as isf_add_record: filing against an AI warning needs a reason. */
function needsReason(ai: AiResult | undefined, code: string | undefined) {
  if (!ai || !code) return false;
  return ai.outcome === 'not_trial_record' || (ai.outcome === 'no_clear_match' && ai.low_confidence_guesses.some((g) => g.subartifact_code === code));
}

export default function FileRecordsDialog({ zones, siteId, studyId, me, aiOn, fixedItem, onClose, onFiled }: {
  zones: Zone[]; siteId: string; studyId: string; me: Me; aiOn: boolean; fixedItem?: Item; onClose: () => void; onFiled: (n: number) => Promise<void>;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const items = useMemo(() => zones.flatMap((z) => z.sections.flatMap((s) => s.artifacts.flatMap((a) => a.items
    .filter((i) => i.applicability !== 'Not Applicable').map((i) => ({ item: i, label: `${i.subartifact_code} · ${a.name} › ${i.name}` }))))), [zones]);
  const byCode = useMemo(() => new Map(items.map((x) => [x.item.subartifact_code, x.item])), [items]);
  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function prepare(row: Row) {
    try {
      const receipt = await uploadForReceipt(row.file, siteId, studyId, me.id);
      update(row.key, { receipt: receipt.receipt_id, duplicates: receipt.duplicates.map((d) => d.filed_name), status: aiOn && !fixedItem ? 'suggesting' : 'ready' });
      if (!aiOn || fixedItem) return;
      try {
        const ai = await isfApi<AiResult>('/suggestions', { receipt_id: receipt.receipt_id });
        const top = ai.outcome === 'prefill' ? byCode.get(ai.suggestions[0].subartifact_code) : undefined;
        update(row.key, { ai, status: 'ready', ...(top ? { itemId: top.id, title: top.name } : {}) });
      } catch (e) {
        update(row.key, { aiError: errorText(e), status: 'ready' });
      }
    } catch (e) {
      update(row.key, { status: 'failed', error: errorText(e) });
    }
  }

  async function add(files: FileList | null) {
    if (!files?.length) return;
    const room = MAX_FILES - rows.length;
    const list = [...files].slice(0, fixedItem ? 1 - rows.length : room);
    if (!list.length) { setMessage(fixedItem ? 'One file at a time for a single placeholder.' : `Up to ${MAX_FILES} files at once.`); return; }
    const fresh: Row[] = list.map((file) => ({
      key: crypto.randomUUID(), file, status: 'uploading', itemId: fixedItem?.id ?? '', title: fixedItem?.name ?? file.name.replace(/\.[^.]+$/, ''),
      received: localToday(), label: '', reason: '',
    }));
    setRows((rs) => [...rs, ...fresh]);
    for (let i = 0; i < fresh.length; i += PARALLEL) await Promise.all(fresh.slice(i, i + PARALLEL).map(prepare));
  }

  const rowError = (r: Row) => {
    if (!r.itemId) return 'Choose a placeholder';
    if (r.title.trim().length < 2) return 'Give it a title';
    if (r.received > localToday()) return 'Received date is in the future';
    if (needsReason(r.ai, items.find((x) => x.item.id === r.itemId)?.item.subartifact_code) && r.reason.trim().length < 10) return 'Say why you file it here (10+ characters)';
    return '';
  };
  const ready = rows.filter((r) => r.status === 'ready' && !rowError(r));
  const pending = rows.some((r) => r.status === 'uploading' || r.status === 'suggesting');

  async function fileAll() {
    setBusy(true); setMessage('');
    let n = 0;
    for (const r of ready) {
      update(r.key, { status: 'filing' });
      try {
        await isfApi('/records', { item_id: r.itemId, receipt_id: r.receipt, title: r.title.trim(), record_label: r.label, received_date: r.received || null, ai_override_reason: r.reason });
        update(r.key, { status: 'filed' });
        n++;
      } catch (e) {
        update(r.key, { status: 'ready', error: errorText(e) });
      }
    }
    setBusy(false);
    if (n) await onFiled(n);
    setMessage(n ? `${n} record${n === 1 ? '' : 's'} filed as Draft.` : 'Nothing was filed.');
  }

  const statusBadge = (r: Row) => {
    const map: Record<Row['status'], [string, string, string]> = {
      uploading: ['Uploading…', C.textMuted, C.greyLight], suggesting: ['AI reading…', C.purple, C.purpleLight], ready: ['Ready', C.blue, C.blueLight],
      filing: ['Filing…', C.textMuted, C.greyLight], filed: ['Filed', C.greenDark, C.greenLight], failed: ['Failed', C.redDark, C.redLight],
    };
    const [t, c, b] = map[r.status];
    return <Badge text={t} color={c} bg={b} />;
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: C.overlay, zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-label="File records" style={{ background: C.bgCard, borderRadius: '14px', padding: '20px', width: '100%', maxWidth: '1180px', maxHeight: '92vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '10px' }}>
          <div style={{ fontSize: '15px', fontWeight: 600, color: C.text }}>{fixedItem ? `File a record: ${fixedItem.name}` : 'File records'}</div>
          <span style={{ ...muted, marginLeft: '10px' }}>{aiOn && !fixedItem ? 'AI filing suggestions are on: each file is read and placeholders are suggested. You decide.' : fixedItem ? '' : 'AI filing suggestions are off for this site (Settings).'}</span>
          <button type="button" onClick={onClose} aria-label="Close" style={{ marginLeft: 'auto', background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: C.textMuted }}>×</button>
        </div>

        <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}
          onClick={() => inputRef.current?.click()}
          style={{ border: `1.5px dashed ${C.borderSec}`, borderRadius: '10px', padding: '14px', textAlign: 'center', cursor: 'pointer', background: C.bg, marginBottom: '10px' }}>
          <input ref={inputRef} aria-label="Files" type="file" multiple={!fixedItem} style={{ display: 'none' }} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
          <span style={{ fontSize: '12px', color: C.textSec }}><i className="ti ti-upload" /> Drop {fixedItem ? 'a file' : 'files'} here or click to choose{fixedItem ? '' : ` (up to ${MAX_FILES})`}. PDF, Word, Excel, images; up to 100 MB each.</span>
        </div>

        <div style={{ flex: 1, overflow: 'auto', border: `0.5px solid ${C.border}`, borderRadius: '10px' }}>
          {rows.length === 0 ? <div style={{ ...muted, padding: '24px', textAlign: 'center' }}>No files yet.</div> : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr style={{ background: C.bg }}>{['File', fixedItem ? '' : 'AI suggestion', 'Placeholder', 'Title / label', 'Received', ''].map((h, i) => <th key={i} style={th}>{h}</th>)}</tr></thead>
              <tbody>{rows.map((r) => {
                const err = r.status === 'ready' ? rowError(r) : '';
                const code = items.find((x) => x.item.id === r.itemId)?.item.subartifact_code;
                const locked = r.status === 'filed' || r.status === 'filing';
                return (
                  <tr key={r.key} style={{ borderTop: `0.5px solid ${C.border}`, opacity: r.status === 'filed' ? 0.6 : 1 }}>
                    <td style={{ ...td, width: '190px' }}>
                      <div style={{ wordBreak: 'break-all', color: C.text }}>{r.file.name}</div>
                      <div style={{ marginTop: '4px' }}>{statusBadge(r)}</div>
                      {r.duplicates?.length ? <div style={{ fontSize: '10px', color: C.amberDark, marginTop: '4px' }}>Same file already filed as {r.duplicates.join(', ')}</div> : null}
                      {r.error && <div style={{ fontSize: '10px', color: C.red, marginTop: '4px' }}>{r.error}</div>}
                    </td>
                    {!fixedItem && (
                      <td style={{ ...td, width: '280px' }}>
                        {r.ai ? <AiCell ai={r.ai} chosen={code} onPick={(s) => { const it = byCode.get(s.subartifact_code); if (it) update(r.key, { itemId: it.id, title: r.title || it.name }); }} disabled={locked} />
                          : r.aiError ? <span style={{ fontSize: '11px', color: C.textMuted }}>No suggestion: {r.aiError}</span>
                          : r.status === 'suggesting' ? <span style={muted}>Reading the file…</span> : <span style={muted}>-</span>}
                      </td>
                    )}
                    <td style={td}>
                      {fixedItem ? <span style={{ fontSize: '12px' }}>{fixedItem.subartifact_code} {fixedItem.name}</span> : (
                        <select aria-label={`Placeholder for ${r.file.name}`} value={r.itemId} disabled={locked} onChange={(e) => update(r.key, { itemId: e.target.value })} style={{ ...inputStyle, fontSize: '12px' }}>
                          <option value="">Choose a placeholder…</option>
                          {items.map((x) => <option key={x.item.id} value={x.item.id}>{x.label}</option>)}
                        </select>
                      )}
                      {needsReason(r.ai, code) && (
                        <input aria-label={`Reason for ${r.file.name}`} value={r.reason} disabled={locked} onChange={(e) => update(r.key, { reason: e.target.value })}
                          placeholder="The AI flagged this file: say why you file it here" style={{ ...inputStyle, fontSize: '12px', marginTop: '6px', borderColor: C.amber }} />
                      )}
                    </td>
                    <td style={{ ...td, width: '200px' }}>
                      <input aria-label={`Title for ${r.file.name}`} value={r.title} maxLength={300} disabled={locked} onChange={(e) => update(r.key, { title: e.target.value })} style={{ ...inputStyle, fontSize: '12px' }} />
                      <input aria-label={`Label for ${r.file.name}`} value={r.label} maxLength={200} disabled={locked} onChange={(e) => update(r.key, { label: e.target.value })} placeholder="Label (person, visit…)" style={{ ...inputStyle, fontSize: '12px', marginTop: '6px' }} />
                    </td>
                    <td style={{ ...td, width: '140px' }}>
                      <input type="date" aria-label={`Received date for ${r.file.name}`} max={localToday()} value={r.received} disabled={locked} onChange={(e) => update(r.key, { received: e.target.value })} style={{ ...inputStyle, fontSize: '12px' }} />
                    </td>
                    <td style={{ ...td, width: '90px' }}>
                      {err && <div style={{ fontSize: '10px', color: C.red, marginBottom: '4px' }}>{err}</div>}
                      {!locked && <Button small kind="ghost" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>Remove</Button>}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
        </div>

        <div style={{ fontSize: '11px', color: C.textSec, background: C.bg, borderRadius: '8px', padding: '8px 10px', marginTop: '10px' }}>
          <b>What happens next:</b> each ready row is filed to its placeholder as Draft, version 1, under its SHA-256 fingerprint. The AI only suggests;
          whether you used its suggestion or chose another placeholder is recorded with the record. Send records for review from the ISF Index or Records.
        </div>
        {message && <div style={{ marginTop: '8px' }}><Notice kind={message.startsWith('Nothing') ? 'warn' : 'ok'} onClose={() => setMessage('')}>{message}</Notice></div>}
        <div style={{ display: 'flex', gap: '8px', marginTop: '12px', justifyContent: 'flex-end', alignItems: 'center' }}>
          <span style={muted}>{ready.length} of {rows.filter((r) => r.status !== 'filed').length} ready{pending ? ' · still preparing files…' : ''}</span>
          <Button kind="secondary" onClick={onClose}>{rows.some((r) => r.status === 'filed') ? 'Done' : 'Cancel'}</Button>
          <Button onClick={fileAll} disabled={busy || ready.length === 0}>{busy ? 'Filing…' : `File ${ready.length} record${ready.length === 1 ? '' : 's'}`}</Button>
        </div>
      </div>
    </div>
  );
}

function AiCell({ ai, chosen, onPick, disabled }: { ai: AiResult; chosen?: string; onPick: (s: Suggestion) => void; disabled: boolean }) {
  if (ai.outcome === 'not_trial_record') {
    return <div style={{ fontSize: '11px', color: C.redDark, background: C.redLight, borderRadius: '6px', padding: '6px 8px' }}><b>Not a trial record?</b> {ai.overall_reason}</div>;
  }
  if (ai.outcome === 'no_clear_match') {
    return <div style={{ fontSize: '11px', color: C.amberDark, background: C.amberLight, borderRadius: '6px', padding: '6px 8px' }}><b>No clear placeholder.</b> {ai.overall_reason}</div>;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      {ai.suggestions.map((s) => (
        <button key={s.subartifact_code} type="button" disabled={disabled} onClick={() => onPick(s)} title={`${s.reason}${s.evidence[0] ? ` · p.${s.evidence[0].page}: "${s.evidence[0].quote}"` : ''}`}
          style={{ display: 'flex', gap: '6px', alignItems: 'center', textAlign: 'left', border: `0.5px solid ${chosen === s.subartifact_code ? C.orange : C.border}`, borderRadius: '6px', padding: '4px 6px',
            background: chosen === s.subartifact_code ? C.orangeLight : C.bgCard, cursor: disabled ? 'default' : 'pointer', fontFamily: 'inherit' }}>
          <Badge text={`${s.confidence}%`} color={s.confidence >= 70 ? C.greenDark : C.amberDark} bg={s.confidence >= 70 ? C.greenLight : C.amberLight} />
          <span style={{ fontSize: '11px', color: C.text }}>{s.subartifact_code} {s.label.split(' > ').pop()}</span>
        </button>
      ))}
      <div style={{ fontSize: '10px', color: C.textMuted }}>{ai.outcome === 'prefill' ? 'Top match pre-selected; change it if wrong.' : 'Pick one, or choose another placeholder.'}</div>
    </div>
  );
}

