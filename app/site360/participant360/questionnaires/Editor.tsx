'use client';
// Questionnaire editor (Part 46): questions, answer choices, ranges, Spanish text and "only ask if", on the editor
// model from lib/p360/questionnaire.ts. Groups hold one level of questions (P46-2).
import type { CSSProperties } from 'react';
import type { Answer, Condition, EditItem, ItemType, Operator, Option } from '../../../../lib/p360/questionnaire';
import { Button, C, FONT, inputStyle } from '../_ui';

const TYPE_LABEL: Record<ItemType, string> = {
  boolean: 'Yes / No', choice: 'Single choice', integer: 'Whole number', decimal: 'Decimal number',
  string: 'Short text', text: 'Long text', display: 'Information text (no answer)', group: 'Group of questions',
};
const OP_LABEL: Record<Operator, string> = {
  '=': 'is', '!=': 'is not', '>': 'is more than', '<': 'is less than', '>=': 'is at least', '<=': 'is at most', exists: 'answered',
};
const answerable = (t: ItemType) => t !== 'display' && t !== 'group';

export function flatten(items: EditItem[]): EditItem[] {
  return items.flatMap((i) => (i.type === 'group' ? [i, ...(i.children ?? [])] : [i]));
}

function nextId(all: EditItem[], type: ItemType): string {
  const base = type === 'group' ? 'g' : type === 'display' ? 'info' : 'q';
  const used = new Set(all.map((i) => i.linkId));
  let n = all.length + 1;
  while (used.has(`${base}${n}`)) n += 1;
  return `${base}${n}`;
}

export function newItem(all: EditItem[], type: ItemType): EditItem {
  return {
    linkId: nextId(all, type), type, prefix: null, en: '', es: null, required: answerable(type), min: null, max: null,
    slider: false, options: type === 'choice' ? [{ code: 'a1', en: '', es: null }] : null, enableWhen: null, enableBehavior: 'all',
    ...(type === 'group' ? { children: [] } : {}),
  };
}

const small: CSSProperties = { ...inputStyle, padding: '8px 11px', fontSize: '13px' };
const label: CSSProperties = { fontSize: '12px', fontWeight: 600, color: C.inkFaint, display: 'block', marginBottom: '4px' };

type Props = { items: EditItem[]; onChange: (items: EditItem[]) => void; spanish: boolean; readOnly: boolean };

export default function Editor({ items, onChange, spanish, readOnly }: Props) {
  const all = flatten(items);

  // Replace one item (anywhere) by linkId; rename references when the id changes.
  const update = (id: string, next: EditItem) => {
    const renamed = next.linkId !== id;
    const fix = (it: EditItem): EditItem => {
      let out = it.linkId === id ? next : it;
      if (renamed && out.enableWhen) out = { ...out, enableWhen: out.enableWhen.map((c) => (c.question === id ? { ...c, question: next.linkId } : c)) };
      return out.children ? { ...out, children: out.children.map(fix) } : out;
    };
    onChange(items.map(fix));
  };
  const remove = (id: string) => {
    const strip = (list: EditItem[]): EditItem[] => list.filter((i) => i.linkId !== id).map((i) => ({
      ...i,
      enableWhen: i.enableWhen?.filter((c) => c.question !== id) ?? null,
      ...(i.children ? { children: strip(i.children) } : {}),
    }));
    onChange(strip(items));
  };
  const move = (id: string, dir: -1 | 1) => {
    const shift = (list: EditItem[]): EditItem[] => {
      const i = list.findIndex((x) => x.linkId === id);
      if (i < 0) return list.map((x) => (x.children ? { ...x, children: shift(x.children) } : x));
      const j = i + dir;
      if (j < 0 || j >= list.length) return list;
      const copy = [...list];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    };
    onChange(shift(items));
  };
  const add = (type: ItemType, groupId?: string) => {
    const it = newItem(all, type);
    if (!groupId) onChange([...items, it]);
    else onChange(items.map((g) => (g.linkId === groupId ? { ...g, children: [...(g.children ?? []), it] } : g)));
  };

  const addBar = (groupId?: string) => readOnly ? null : (
    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginTop: '10px' }}>
      <span style={{ fontSize: '12.5px', color: C.muted }}>{groupId ? 'Add to this group:' : 'Add:'}</span>
      {(['boolean', 'choice', 'integer', 'decimal', 'string', 'text', 'display', ...(groupId ? [] : ['group'])] as ItemType[]).map((t) => (
        <Button key={t} small onClick={() => add(t, groupId)}><i aria-hidden="true" className="ti ti-plus" style={{ fontSize: '13px' }} />{TYPE_LABEL[t].replace(' (no answer)', '')}</Button>
      ))}
    </div>
  );

  const card = (it: EditItem, index: number, siblings: number) => {
    const before = all.slice(0, all.findIndex((x) => x.linkId === it.linkId)).filter((x) => answerable(x.type));
    const set = (patch: Partial<EditItem>) => update(it.linkId, { ...it, ...patch });
    const num = it.type === 'integer' || it.type === 'decimal';
    const readNum = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v));
    return (
      <div key={it.linkId} data-testid={`item-${it.linkId}`} style={{ border: `1px solid ${it.type === 'group' ? C.peachBorder : C.border}`, background: it.type === 'group' ? C.peach : C.bgCard, borderRadius: '16px', padding: '14px 16px', marginTop: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: C.orange, textTransform: 'uppercase', letterSpacing: '.05em' }}>{TYPE_LABEL[it.type].replace(' (no answer)', '')}</span>
          <span style={{ fontSize: '12px', color: C.muted }}>ID</span>
          <input aria-label="Question ID" value={it.linkId} disabled={readOnly} onChange={(e) => set({ linkId: e.target.value.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 64) })} style={{ ...small, width: '130px' }} />
          <span style={{ flex: 1 }} />
          {!readOnly && (
            <>
              <Button small kind="ghost" disabled={index === 0} onClick={() => move(it.linkId, -1)} title="Move up"><i className="ti ti-arrow-up" /></Button>
              <Button small kind="ghost" disabled={index === siblings - 1} onClick={() => move(it.linkId, 1)} title="Move down"><i className="ti ti-arrow-down" /></Button>
              <Button small kind="ghost" onClick={() => remove(it.linkId)} title="Remove"><i className="ti ti-trash" style={{ color: C.red }} /></Button>
            </>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: spanish ? '1fr 1fr' : '1fr', gap: '10px' }}>
          <div>
            <span style={label}>{it.type === 'group' ? 'Group heading (English)' : 'Question (English)'}</span>
            <textarea aria-label="Question text in English" rows={2} value={it.en} disabled={readOnly} onChange={(e) => set({ en: e.target.value })} style={{ ...small, resize: 'vertical' }} />
          </div>
          {spanish && (
            <div>
              <span style={label}>Spanish</span>
              <textarea aria-label="Question text in Spanish" rows={2} value={it.es ?? ''} disabled={readOnly} onChange={(e) => set({ es: e.target.value || null })} style={{ ...small, resize: 'vertical' }} />
            </div>
          )}
        </div>

        {answerable(it.type) && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginTop: '10px', fontSize: '13px', color: C.ink }}>
            <input type="checkbox" checked={it.required} disabled={readOnly} onChange={(e) => set({ required: e.target.checked })} /> Answer required
          </label>
        )}

        {num && (
          <div style={{ display: 'flex', gap: '10px', marginTop: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div><span style={label}>Lowest</span><input aria-label="Lowest value" inputMode="decimal" value={it.min ?? ''} disabled={readOnly} onChange={(e) => set({ min: readNum(e.target.value) })} style={{ ...small, width: '110px' }} /></div>
            <div><span style={label}>Highest</span><input aria-label="Highest value" inputMode="decimal" value={it.max ?? ''} disabled={readOnly} onChange={(e) => set({ max: readNum(e.target.value) })} style={{ ...small, width: '110px' }} /></div>
            {it.type === 'integer' && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: C.ink, paddingBottom: '8px' }}>
                <input type="checkbox" checked={it.slider} disabled={readOnly} onChange={(e) => set({ slider: e.target.checked })} /> Show as a row of numbers (needs lowest and highest, 11 values at most)
              </label>
            )}
          </div>
        )}

        {it.type === 'choice' && (
          <div style={{ marginTop: '12px' }}>
            <span style={label}>Answer choices (the code is what is stored)</span>
            {(it.options ?? []).map((o, i) => {
              const setOpt = (p: Partial<Option>) => set({ options: (it.options ?? []).map((x, j) => (j === i ? { ...x, ...p } : x)) });
              return (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: spanish ? '110px 1fr 1fr auto' : '110px 1fr auto', gap: '8px', marginBottom: '6px' }}>
                  <input aria-label={`Choice ${i + 1} code`} value={o.code} disabled={readOnly} onChange={(e) => setOpt({ code: e.target.value.trim() })} style={small} />
                  <input aria-label={`Choice ${i + 1} English`} placeholder="English" value={o.en} disabled={readOnly} onChange={(e) => setOpt({ en: e.target.value })} style={small} />
                  {spanish && <input aria-label={`Choice ${i + 1} Spanish`} placeholder="Spanish" value={o.es ?? ''} disabled={readOnly} onChange={(e) => setOpt({ es: e.target.value || null })} style={small} />}
                  {!readOnly && <Button small kind="ghost" onClick={() => set({ options: (it.options ?? []).filter((_, j) => j !== i) })} title="Remove choice"><i className="ti ti-x" /></Button>}
                </div>
              );
            })}
            {!readOnly && <Button small onClick={() => {
              const used = new Set((it.options ?? []).map((o) => o.code));
              let n = (it.options?.length ?? 0) + 1;
              while (used.has(`a${n}`)) n += 1;
              set({ options: [...(it.options ?? []), { code: `a${n}`, en: '', es: null }] });
            }}><i className="ti ti-plus" style={{ fontSize: '13px' }} />Add choice</Button>}
          </div>
        )}

        {/* Only ask if */}
        <div style={{ marginTop: '12px' }}>
          {(it.enableWhen ?? []).map((c, i) => {
            const target = before.find((b) => b.linkId === c.question);
            const setC = (p: Partial<Condition>) => set({ enableWhen: (it.enableWhen ?? []).map((x, j) => (j === i ? { ...x, ...p } : x)) });
            const ops: Operator[] = target && (target.type === 'integer' || target.type === 'decimal') ? ['=', '!=', '>', '<', '>=', '<=', 'exists'] : ['=', '!=', 'exists'];
            const defaultAnswer = (t?: EditItem): Answer => t?.type === 'boolean' ? true : t?.type === 'choice' ? (t.options?.[0]?.code ?? '') : (t?.type === 'integer' || t?.type === 'decimal') ? 0 : '';
            let answerInput;
            if (c.operator === 'exists') {
              answerInput = <select aria-label="Answered or not" value={String(c.answer)} disabled={readOnly} onChange={(e) => setC({ answer: e.target.value === 'true' })} style={{ ...small, width: 'auto' }}><option value="true">yes</option><option value="false">no</option></select>;
            } else if (target?.type === 'boolean') {
              answerInput = <select aria-label="Condition answer" value={String(c.answer)} disabled={readOnly} onChange={(e) => setC({ answer: e.target.value === 'true' })} style={{ ...small, width: 'auto' }}><option value="true">Yes</option><option value="false">No</option></select>;
            } else if (target?.type === 'choice') {
              answerInput = <select aria-label="Condition answer" value={String(c.answer)} disabled={readOnly} onChange={(e) => setC({ answer: e.target.value })} style={{ ...small, width: 'auto', maxWidth: '240px' }}>{(target.options ?? []).map((o) => <option key={o.code} value={o.code}>{o.en || o.code}</option>)}</select>;
            } else if (target && (target.type === 'integer' || target.type === 'decimal')) {
              answerInput = <input aria-label="Condition answer" inputMode="decimal" value={String(c.answer)} disabled={readOnly} onChange={(e) => setC({ answer: Number(e.target.value) || 0 })} style={{ ...small, width: '100px' }} />;
            } else {
              answerInput = <input aria-label="Condition answer" value={String(c.answer)} disabled={readOnly} onChange={(e) => setC({ answer: e.target.value })} style={{ ...small, width: '200px' }} />;
            }
            return (
              <div key={i} style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '6px', fontSize: '13px' }}>
                <span style={{ fontWeight: 600, color: C.blue }}>{i === 0 ? 'Only ask if' : it.enableBehavior === 'any' ? 'or' : 'and'}</span>
                <select aria-label="Condition question" value={c.question} disabled={readOnly} onChange={(e) => { const t = before.find((b) => b.linkId === e.target.value); setC({ question: e.target.value, operator: '=', answer: defaultAnswer(t) }); }} style={{ ...small, width: 'auto', maxWidth: '260px' }}>
                  {before.map((b) => <option key={b.linkId} value={b.linkId}>{b.linkId}: {(b.en || '(no text)').slice(0, 40)}</option>)}
                </select>
                <select aria-label="Condition" value={c.operator} disabled={readOnly} onChange={(e) => { const op = e.target.value as Operator; setC({ operator: op, answer: op === 'exists' ? true : defaultAnswer(target) }); }} style={{ ...small, width: 'auto' }}>
                  {ops.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
                </select>
                {answerInput}
                {!readOnly && <Button small kind="ghost" onClick={() => { const rest = (it.enableWhen ?? []).filter((_, j) => j !== i); set({ enableWhen: rest.length ? rest : null }); }} title="Remove condition"><i className="ti ti-x" /></Button>}
              </div>
            );
          })}
          {(it.enableWhen?.length ?? 0) > 1 && (
            <select aria-label="All or any" value={it.enableBehavior} disabled={readOnly} onChange={(e) => set({ enableBehavior: e.target.value as 'all' | 'any' })} style={{ ...small, width: 'auto', marginBottom: '6px' }}>
              <option value="all">All conditions must be true</option><option value="any">Any condition is enough</option>
            </select>
          )}
          {!readOnly && before.length > 0 && (
            <Button small kind="ghost" onClick={() => {
              const t = before[before.length - 1];
              const ans: Answer = t.type === 'boolean' ? true : t.type === 'choice' ? (t.options?.[0]?.code ?? '') : (t.type === 'integer' || t.type === 'decimal') ? 0 : '';
              set({ enableWhen: [...(it.enableWhen ?? []), { question: t.linkId, operator: '=', answer: ans }] });
            }}><i className="ti ti-git-branch" style={{ fontSize: '13px' }} />Add &ldquo;only ask if&rdquo;</Button>
          )}
        </div>

        {it.type === 'group' && (
          <div style={{ marginTop: '6px', paddingLeft: '10px', borderLeft: `3px solid ${C.peachBorder}` }}>
            {(it.children ?? []).length === 0 && <p style={{ fontSize: '13px', color: C.muted, margin: '8px 0 0' }}>No questions in this group yet.</p>}
            {(it.children ?? []).map((ch, i) => card(ch, i, it.children!.length))}
            {addBar(it.linkId)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ fontFamily: FONT }}>
      {items.length === 0 && (
        <div style={{ textAlign: 'center', padding: '28px 10px', color: C.inkSoft, fontSize: '14px' }}>
          <i className="ti ti-clipboard-plus" style={{ fontSize: '30px', color: C.brand, display: 'block', marginBottom: '8px' }} />
          No questions yet. Add the first one below.
        </div>
      )}
      {items.map((it, i) => card(it, i, items.length))}
      {addBar()}
    </div>
  );
}
