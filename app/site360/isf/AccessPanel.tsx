'use client';
// ISF controls (docs/isf/plan.md Phase 5): restricted sections (ISF-D15, ISF Plan 8.3-8.4), training before filing
// (ISF Plan 6) and the periodic access review (ISF Plan 7.2). Shown inside Settings. Every change goes through
// /api/v1/isf/index/:id/controls; the database checks rights, stamps the time and writes the audit entry.
import { useState, type ReactNode } from 'react';
import {
  Badge, Button, C, Dialog, Field, Notice, canApproveNa, card, fmtDate, fmtDateTime, inputStyle, isfApi, localToday, muted, td, textarea, th,
  type Controls, type IndexData, type Me, type Person, type Restriction, type Training,
} from './ui';

const DEFAULT_ROLES = ['PI', 'Investigator', 'Site Coordinator'];
const OTHER_ROLES = ['Sub-Investigator', 'Study Nurse', 'Pharmacist', 'Data Coordinator', 'CRA'];
const DUE_SOON_DAYS = 14;

/** Days from today to a YYYY-MM-DD date (negative when it has passed). */
export const daysUntil = (day: string, today = localToday()) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

/** Badge for the next access review: overdue (red), due within 14 days (amber); null otherwise. */
export function reviewDueBadge(next: string) {
  const d = daysUntil(next);
  if (d < 0) return <Badge text={`Overdue since ${fmtDate(next)}`} color={C.redDark} bg={C.redLight} />;
  if (d <= DUE_SOON_DAYS) return <Badge text={`Due in ${d} day${d === 1 ? '' : 's'}`} color={C.amberDark} bg={C.amberLight} />;
  return null;
}

type Edit =
  | { kind: 'restrict'; section: string; active: boolean; roles: string[]; isNew: boolean }
  | { kind: 'training_required' }
  | { kind: 'record_training'; userId: string }
  | { kind: 'revoke_training'; training: Training }
  | { kind: 'access_review' }
  | { kind: 'review_interval'; months: number };

export default function AccessPanel({ indexId, controls, data, me, onChanged }: {
  indexId: string; controls: Controls | null; data: IndexData; me: Me; onChanged: () => Promise<void>;
}) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [reason, setReason] = useState('');
  const [topic, setTopic] = useState('');
  const [trainedOn, setTrainedOn] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [openReview, setOpenReview] = useState<string | null>(null);

  if (!controls) return <div style={card()}><div style={muted}>Loading access and training…</div></div>;
  const manage = canApproveNa(me.role);
  const sections = (data.zones ?? []).flatMap((z) => z.sections);
  const sectionName = (code: string) => sections.find((s) => s.code === code)?.name ?? '';
  const restricted = controls.restrictions.filter((r) => r.is_active);
  const lifted = controls.restrictions.filter((r) => !r.is_active);
  const withAccess = controls.people.filter((p) => p.has_access);
  const today = localToday();
  const trainedNow = (p: Person) => !!p.trained_on && (!p.valid_until || p.valid_until >= today);
  const currentTraining = controls.training.filter((t) => !t.revoked_at);

  const open = (e: Edit) => { setReason(''); setTopic(''); setTrainedOn(today); setValidUntil(''); setEdit(e); };
  const post = async (body: Record<string, unknown>) => { await isfApi(`/index/${indexId}/controls`, body); setEdit(null); await onChanged(); };
  const sectionLabel = (r: Restriction) => `${r.section_code} ${sectionName(r.section_code)}`;
  const roleOptions = [...new Set([...DEFAULT_ROLES, ...OTHER_ROLES, ...controls.people.map((p) => p.role).filter(Boolean)])];

  const header = (title: string, right?: ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
      <div style={{ fontSize: '13px', fontWeight: 600, color: C.text }}>{title}</div>
      {right && <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px', alignItems: 'center' }}>{right}</span>}
    </div>
  );
  const note = <div style={{ ...muted, marginTop: '6px' }}>Only the PI or the ISF owner can change this.</div>;

  return (
    <>
      {/* Restricted sections */}
      <div style={card()}>
        {header('Restricted sections', manage && (
          <Button small kind="secondary" onClick={() => open({ kind: 'restrict', section: '', active: true, roles: [...DEFAULT_ROLES], isNew: true })}>Restrict a section…</Button>
        ))}
        <div style={{ fontSize: '12px', color: C.textSec, marginBottom: '8px' }}>
          Records filed in a restricted section, with their versions, files, queries and audit entries, are visible only to the roles named.
          Everyone still sees the placeholders. Signed consent forms (ISF_03.02) and unblinding records (ISF_13.04) start restricted to the PI and the ISF owner.
        </div>
        {restricted.length === 0 ? <div style={muted}>No section is restricted.</div> : restricted.map((r) => (
          <div key={r.section_code} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 0', borderTop: `0.5px solid ${C.greyLight}`, flexWrap: 'wrap' }}>
            <i className="ti ti-lock" style={{ color: C.amberDark }} />
            <span style={{ fontSize: '12px', fontWeight: 600, color: C.text }}>{sectionLabel(r)}</span>
            <span style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>{r.allowed_roles.map((x) => <Badge key={x} text={x} color={C.textSec} bg={C.greyLight} />)}</span>
            <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
              <span style={muted}>{fmtDateTime(r.updated_at)} · {r.updated_by_email ?? '-'}</span>
              {manage && <Button small kind="ghost" onClick={() => open({ kind: 'restrict', section: r.section_code, active: true, roles: [...r.allowed_roles], isNew: false })}>Change…</Button>}
            </span>
          </div>
        ))}
        {lifted.length > 0 && <div style={{ ...muted, marginTop: '6px' }}>Not restricted any more: {lifted.map(sectionLabel).join('; ')}.</div>}
        {!manage && note}
      </div>

      {/* Training before filing */}
      <div style={card()}>
        {header('Training before filing', <>
          <Badge text={controls.training_required ? 'Required' : 'Not required'} color={controls.training_required ? C.greenDark : C.textMuted} bg={controls.training_required ? C.greenLight : C.greyLight} />
          {manage && <Button small kind="secondary" onClick={() => open({ kind: 'training_required' })}>{controls.training_required ? 'Stop requiring…' : 'Require…'}</Button>}
          {manage && <Button small onClick={() => open({ kind: 'record_training', userId: withAccess[0]?.user_id ?? '' })}>Record training…</Button>}
        </>)}
        <div style={{ fontSize: '12px', color: C.textSec }}>
          ISF Plan section 6: staff are trained on the ISF Plan and this system before they file. When required, only people with a current training
          record can file records or add versions. Reading the ISF is not affected.
        </div>
        {!manage && note}
      </div>

      {/* People with access */}
      <div style={card({ padding: 0, overflow: 'auto' })}>
        <div style={{ padding: '14px 18px 4px' }}>{header('People with access to this ISF')}</div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={{ background: C.bg }}>{['Person', 'Role', 'Access through', 'Access', 'ISF training', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{controls.people.length === 0 ? <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: C.textMuted }}>No one yet.</td></tr>
            : controls.people.map((p) => {
              const t = currentTraining.find((x) => x.id === p.training_id);
              return (
                <tr key={p.user_id} style={{ borderTop: `0.5px solid ${C.border}`, opacity: p.has_access ? 1 : 0.6 }}>
                  <td style={td}>{p.name ? <>{p.name}<div style={muted}>{p.email}</div></> : p.email ?? p.user_id}</td>
                  <td style={td}>{p.role}</td>
                  <td style={td}>{p.via}</td>
                  <td style={td}>{p.has_access ? <Badge text="Yes" color={C.greenDark} bg={C.greenLight} /> : <Badge text={`No: ${p.reason ?? 'no access'}`} color={C.redDark} bg={C.redLight} />}</td>
                  <td style={td}>
                    {trainedNow(p) ? <>{fmtDate(p.trained_on)}{p.valid_until ? <div style={muted}>valid until {fmtDate(p.valid_until)}</div> : null}{t && <div style={muted}>{t.topic}</div>}</>
                      : p.trained_on ? <Badge text={`Expired ${fmtDate(p.valid_until)}`} color={C.amberDark} bg={C.amberLight} />
                      : <span style={{ color: controls.training_required && p.has_access ? C.redDark : C.textMuted }}>Not recorded</span>}
                  </td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>
                    {manage && p.has_access && <Button small kind="ghost" onClick={() => open({ kind: 'record_training', userId: p.user_id })}>Record…</Button>}
                    {manage && t && <Button small kind="ghost" onClick={() => open({ kind: 'revoke_training', training: t })}>Withdraw…</Button>}
                  </td>
                </tr>
              );
            })}</tbody>
        </table>
        <div style={{ ...muted, padding: '8px 18px 12px' }}>Access comes from the organisation role (Site Coordinator, PI) or from study membership in User Management. Change it there; this list shows the result.</div>
      </div>

      {/* Access review */}
      <div style={card()}>
        {header('Access review', <>
          {reviewDueBadge(controls.next_review_due)}
          {manage && <Button small kind="secondary" onClick={() => open({ kind: 'review_interval', months: controls.access_review_months })}>Every {controls.access_review_months} months…</Button>}
          {manage && <Button small onClick={() => open({ kind: 'access_review' })}>Record a review…</Button>}
        </>)}
        <div style={{ fontSize: '12px', color: C.textSec }}>
          ISF Plan section 7.2: check that everyone who can open this ISF still needs to, and remove leavers in User Management. Next review due <b>{fmtDate(controls.next_review_due)}</b>.
        </div>
        {controls.reviews.length > 0 && (
          <div style={{ marginTop: '10px' }}>
            {controls.reviews.map((r) => (
              <div key={r.id} style={{ borderTop: `0.5px solid ${C.greyLight}`, padding: '7px 0', fontSize: '12px', color: C.textSec }}>
                <button type="button" onClick={() => setOpenReview(openReview === r.id ? null : r.id)}
                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: '12px', color: C.text, display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <i className={`ti ${openReview === r.id ? 'ti-chevron-down' : 'ti-chevron-right'}`} />
                  {fmtDateTime(r.reviewed_at)} by {r.reviewed_by_email ?? '-'} · {r.people.length} people
                </button>
                <div style={{ marginTop: '3px' }}>{r.notes}</div>
                {openReview === r.id && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: '18px', ...muted }}>
                    {r.people.map((p) => <li key={p.user_id}>{p.email ?? p.user_id} ({p.role}, {p.via}){p.has_access ? '' : `: no access, ${p.reason}`}</li>)}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
        {controls.reviews.length === 0 && <div style={{ ...muted, marginTop: '6px' }}>No review recorded yet.</div>}
        {!manage && note}
      </div>

      {edit?.kind === 'restrict' && (
        <Dialog title={edit.isNew ? 'Restrict a section' : `Change ${edit.section}`} onClose={() => setEdit(null)} wide
          saveLabel={edit.active ? 'Save restriction' : 'Lift restriction'} kind={edit.active ? 'primary' : 'danger'}
          canSave={!!edit.section && reason.trim().length >= 3 && (!edit.active || edit.roles.length > 0)}
          next={edit.active ? `Only people with these roles see records filed in ${edit.section || 'the section'}. The change and your reason go in the audit trail.`
            : 'Everyone with access to this ISF can see the records in this section again. The change and your reason go in the audit trail.'}
          onSave={() => post({ action: 'restrict', section_code: edit.section, active: edit.active, roles: edit.active ? edit.roles : [], reason })}>
          {edit.isNew && (
            <Field label="Section *">
              <select aria-label="Section" value={edit.section} onChange={(e) => setEdit({ ...edit, section: e.target.value })} style={inputStyle}>
                <option value="">Choose a section</option>
                {sections.filter((s) => !restricted.some((r) => r.section_code === s.code)).map((s) => <option key={s.code} value={s.code}>{s.code} {s.name}</option>)}
              </select>
            </Field>
          )}
          {!edit.isNew && (
            <Field label="Restriction">
              <label style={{ fontSize: '12px', display: 'flex', gap: '6px', alignItems: 'center' }}>
                <input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Keep this section restricted
              </label>
            </Field>
          )}
          {edit.active && (
            <Field label="Roles that can see the records *" hint="Include your own role, or you would lose access to the section.">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                {roleOptions.map((x) => (
                  <label key={x} style={{ fontSize: '12px', display: 'flex', gap: '5px', alignItems: 'center' }}>
                    <input type="checkbox" checked={edit.roles.includes(x)}
                      onChange={(e) => setEdit({ ...edit, roles: e.target.checked ? [...edit.roles, x] : edit.roles.filter((y) => y !== x) })} />{x}
                  </label>
                ))}
              </div>
            </Field>
          )}
          <Field label="Reason *">{textarea(reason, setReason, 'e.g. Monitor needs to verify consent; agreed with the PI')}</Field>
        </Dialog>
      )}

      {edit?.kind === 'training_required' && (
        <Dialog title={controls.training_required ? 'Stop requiring ISF training' : 'Require ISF training before filing'} onClose={() => setEdit(null)}
          saveLabel={controls.training_required ? 'Stop requiring' : 'Require training'} canSave={reason.trim().length >= 3}
          next={controls.training_required ? 'Anyone with access can file again, trained or not.'
            : `People without a current training record can no longer file or add versions. ${withAccess.filter((p) => !trainedNow(p)).length} of ${withAccess.length} people with access have none yet. Your own training must be recorded first.`}
          onSave={() => post({ action: 'training_required', required: !controls.training_required, reason })}>
          <Field label="Reason *">{textarea(reason, setReason, 'e.g. ISF Plan v1 section 6')}</Field>
        </Dialog>
      )}

      {edit?.kind === 'record_training' && (
        <Dialog title="Record ISF training" onClose={() => setEdit(null)} saveLabel="Record training"
          canSave={!!edit.userId && topic.trim().length >= 3 && !!trainedOn && trainedOn <= today && (!validUntil || validUntil >= trainedOn)}
          next="The training is added to the person's ISF record and the audit trail. It can be withdrawn later, not edited."
          onSave={() => post({ action: 'record_training', user_id: edit.userId, topic, trained_on: trainedOn, valid_until: validUntil || null })}>
          <Field label="Person *">
            <select aria-label="Person" value={edit.userId} onChange={(e) => setEdit({ ...edit, userId: e.target.value })} style={inputStyle}>
              {withAccess.map((p) => <option key={p.user_id} value={p.user_id}>{p.name ? `${p.name} (${p.email})` : p.email} · {p.role}</option>)}
            </select>
          </Field>
          <Field label="Training *"><input aria-label="Training" value={topic} onChange={(e) => setTopic(e.target.value.slice(0, 300))} placeholder="e.g. ISF Plan v1 and ISF360 filing" style={inputStyle} /></Field>
          <div style={{ display: 'flex', gap: '10px' }}>
            <div style={{ flex: 1 }}><Field label="Trained on *" error={trainedOn > today ? "Can't be in the future" : undefined}>
              <input aria-label="Trained on" type="date" value={trainedOn} max={today} onChange={(e) => setTrainedOn(e.target.value)} style={inputStyle} /></Field></div>
            <div style={{ flex: 1 }}><Field label="Valid until" hint="Leave empty if it doesn't expire" error={validUntil && validUntil < trainedOn ? 'Before the training date' : undefined}>
              <input aria-label="Valid until" type="date" value={validUntil} min={trainedOn} onChange={(e) => setValidUntil(e.target.value)} style={inputStyle} /></Field></div>
          </div>
        </Dialog>
      )}

      {edit?.kind === 'revoke_training' && (
        <Dialog title="Withdraw training record" onClose={() => setEdit(null)} saveLabel="Withdraw" kind="danger" canSave={reason.trim().length >= 3}
          next={`${edit.training.user_email ?? 'This person'}'s training "${edit.training.topic}" (${fmtDate(edit.training.trained_on)}) stops counting.${controls.training_required ? ' Without other current training they can no longer file.' : ''} The record stays, marked withdrawn.`}
          onSave={() => post({ action: 'revoke_training', training_id: edit.training.id, reason })}>
          <Field label="Reason *">{textarea(reason, setReason, 'e.g. Recorded for the wrong person')}</Field>
        </Dialog>
      )}

      {edit?.kind === 'access_review' && (
        <Dialog title="Record an access review" onClose={() => setEdit(null)} wide saveLabel="Record review" canSave={reason.trim().length >= 10}
          next={`A snapshot of the ${controls.people.length} people listed is kept with your notes. The next review is due in ${controls.access_review_months} months.`}
          onSave={() => post({ action: 'access_review', notes: reason })}>
          {controls.people.some((p) => !p.has_access) && <div style={{ marginBottom: '10px' }}><Notice kind="info">{controls.people.filter((p) => !p.has_access).length} listed people no longer have access; they are kept in the snapshot.</Notice></div>}
          <Field label="Review notes *" hint="At least 10 characters: what you checked and what you changed.">{textarea(reason, setReason, 'e.g. Checked against the delegation log; removed J. Smith (left 2026-09-30) in User Management', 4, 4000)}</Field>
        </Dialog>
      )}

      {edit?.kind === 'review_interval' && (
        <Dialog title="Access review interval" onClose={() => setEdit(null)} saveLabel="Save" canSave={reason.trim().length >= 3 && edit.months >= 1 && edit.months <= 24}
          next="The next review is due this many months after the last one (or after the ISF was started)."
          onSave={() => post({ action: 'review_interval', months: edit.months, reason })}>
          <Field label="Every (months) *">
            <input aria-label="Months" type="number" min={1} max={24} value={edit.months} onChange={(e) => setEdit({ ...edit, months: Number(e.target.value) })} style={{ ...inputStyle, width: '120px' }} />
          </Field>
          <Field label="Reason *">{textarea(reason, setReason, 'e.g. ISF Plan v1 section 7.2: quarterly')}</Field>
        </Dialog>
      )}
    </>
  );
}
