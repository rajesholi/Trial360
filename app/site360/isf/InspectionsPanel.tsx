'use client';
// ISF Phase 6c (docs/isf/phase6c-plan.md): read-only links for monitors, auditors and inspectors. The PI and the ISF
// owner create, extend and end links and answer requests; everyone with ISF access can see what visitors opened.
// Every change goes through /api/v1/isf/* and ISF database functions (rights, server time, audit trail).
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge, Button, C, Dialog, Field, Notice, card, canApproveNa, errorText, fmtDateTime, h1, inputStyle, isfApi, isfDownload, muted, td, textarea, th,
  type Controls, type IndexData, type IsfRecord, type Me, type Study,
} from './ui';

type LinkState = 'scheduled' | 'active' | 'expired' | 'locked' | 'ended';
type Link = {
  id: string; visitor_name: string; visitor_email: string | null; visitor_org: string; visitor_type: string; purpose: string;
  starts_at: string; ends_at: string; scope_codes: string[]; include_under_review: boolean; include_versions: boolean; include_audit: boolean;
  include_restricted: string[]; restricted_reason: string | null; download_mode: 'view_only' | 'watermark' | 'original'; extra_record_ids: string[];
  link_emailed_at: string | null; last_seen_at: string | null; ended_at: string | null; ended_by_email: string | null; end_reason: string | null;
  created_by_email: string | null; created_at: string; state: LinkState; open_requests?: number;
};
type Request = {
  id: string; kind: string; subject: string; detail: string | null; record_id: string | null; record_title: string | null; status: string;
  response: string | null; response_record_title: string | null; scope_extended: boolean; responded_by_email: string | null; responded_at: string | null; created_at: string;
};
type Activity = { id: string; kind: string; record_id: string | null; record_title: string | null; detail: Record<string, unknown>; at: string };
type Created = { id: string; link: string; access_code: string; emailed: boolean; visitor_email: string | null };

const STATE: Record<LinkState, [string, string, string]> = {
  active: ['Active', C.greenDark, C.greenLight], scheduled: ['Scheduled', C.blue, C.blueLight], expired: ['Expired', C.textMuted, C.greyLight],
  locked: ['Locked', C.redDark, C.redLight], ended: ['Ended', C.textMuted, C.greyLight],
};
const DOWNLOADS = { view_only: 'View only', watermark: 'Watermarked PDF', original: 'Original files' } as const;
const EVENT: Record<string, string> = {
  login: 'Signed in', failed_code: 'Wrong access code', locked: 'Locked (too many wrong codes)', index_view: 'Opened the ISF Index', search: 'Searched',
  view: 'Opened a record', page_view: 'Viewed a page', download: 'Downloaded', request: 'Sent a request', audit_view: 'Opened the audit trail', versions_view: 'Opened version history',
};
const isPi = (role: string) => role === 'Investigator' || role === 'PI';
const inDays = (n: number) => { const d = new Date(Date.now() + n * 86400000); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
/** The end of the chosen day in the user's own time zone. */
const endOfDay = (d: string) => new Date(`${d}T23:59:00`).toISOString();

export default function InspectionsPanel({ data, records, me, study, controls, onCountChange }: {
  data: IndexData; records: IsfRecord[]; me: Me; study: Study; controls: Controls | null; onCountChange: (n: number) => void;
}) {
  const indexId = data.index!.id;
  const canManage = canApproveNa(me.role);
  const [links, setLinks] = useState<Link[] | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await isfApi<{ data: Link[] }>(`/index/${indexId}/inspections`);
      setLinks(r.data); setError('');
      onCountChange(r.data.reduce((n, l) => n + (l.open_requests ?? 0), 0));
    } catch (e) { setError(errorText(e)); setLinks((l) => l ?? []); }
  }, [indexId, onCountChange]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  if (openId) return <LinkDetail id={openId} me={me} records={records} onBack={() => { setOpenId(null); void load(); }} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '260px' }}>
          <div style={h1}>Inspections</div>
          <div style={{ ...muted, fontSize: '13.5px', marginTop: '4px' }}>Read-only links for monitors, auditors and inspectors. No account needed: a link plus a separate access code. Everything they open is logged.</div>
        </div>
        {canManage && <Button onClick={() => { setCreated(null); setCreating(true); }}><i className="ti ti-link-plus" />New link</Button>}
      </div>
      {error && <Notice kind="error" onClose={() => setError('')}>{error}</Notice>}
      {created && <CreatedBox created={created} onClose={() => setCreated(null)} />}

      <div style={card({ padding: 0, overflow: 'hidden' })}>
        {links === null ? <div style={{ padding: '22px', ...muted }}>Loading links…</div>
          : links.length === 0 ? (
            <div style={{ padding: '34px 22px', textAlign: 'center' }}>
              <i className="ti ti-user-search" style={{ fontSize: '30px', color: C.grey }} />
              <div style={{ fontSize: '15px', fontWeight: 700, color: C.text, marginTop: '8px' }}>No inspection links yet</div>
              <div style={{ ...muted, fontSize: '13px', marginTop: '4px' }}>{canManage ? 'Create one when a monitor or inspector needs to review this ISF remotely.' : 'The PI or the ISF owner creates links for monitors and inspectors.'}</div>
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Visitor', 'Type', 'Window', 'Scope', 'Downloads', 'Status', 'Requests'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {links.map((l) => (
                  <tr key={l.id} onClick={() => setOpenId(l.id)} style={{ cursor: 'pointer' }} aria-label={`Open link for ${l.visitor_name}`}>
                    <td style={td}><div style={{ fontWeight: 600, color: C.text }}>{l.visitor_name}</div><div style={muted}>{l.visitor_org}</div></td>
                    <td style={td}>{l.visitor_type}</td>
                    <td style={td}>{fmtDateTime(l.starts_at)}<div style={muted}>until {fmtDateTime(l.ends_at)}</div></td>
                    <td style={td}>{l.scope_codes.length ? l.scope_codes.join(', ') : 'Whole ISF'}{l.include_restricted.length ? <div style={{ ...muted, color: C.amberDark }}>+ restricted {l.include_restricted.join(', ')}</div> : null}</td>
                    <td style={td}>{DOWNLOADS[l.download_mode]}</td>
                    <td style={td}><Badge text={STATE[l.state][0]} color={STATE[l.state][1]} bg={STATE[l.state][2]} /></td>
                    <td style={td}>{l.open_requests ? <Badge text={`${l.open_requests} open`} color={C.orange} bg={C.orangeLight} /> : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </div>

      {creating && <NewLinkDialog data={data} me={me} study={study} controls={controls} onClose={() => setCreating(false)}
        onCreated={async (c) => { setCreating(false); setCreated(c); await load(); }} />}
    </div>
  );
}

// -------------------------------------------------------------------------------------------------------------------
function CreatedBox({ created, onClose }: { created: Created; onClose: () => void }) {
  const [copied, setCopied] = useState('');
  const copy = async (what: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); } catch { setCopied(''); } };
  const row = (label: string, value: string, what: string, mono = false) => (
    <div style={{ marginBottom: '12px' }}>
      <div style={{ fontSize: '12px', fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: '5px' }}>{label}</div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <input readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} style={{ ...inputStyle, fontFamily: mono ? 'ui-monospace, Consolas, monospace' : 'inherit', fontSize: mono ? '18px' : '13px', letterSpacing: mono ? '.12em' : 'normal' }} />
        <Button kind="secondary" onClick={() => copy(what, value)}><i className="ti ti-copy" />{copied === what ? 'Copied' : 'Copy'}</Button>
      </div>
    </div>
  );
  return (
    <div role="status" style={card({ borderColor: C.peachBorder, background: '#FFFCFA' })}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '12px' }}>
        <div>
          <div style={{ fontSize: '16px', fontWeight: 700, color: C.text }}>Link created</div>
          <div style={{ ...muted, fontSize: '13px', marginTop: '3px' }}>The link and the access code are shown only now. Only fingerprints of them are kept, so they can&apos;t be shown again.</div>
        </div>
        <Button kind="ghost" small onClick={onClose}>Done</Button>
      </div>
      {row('Link', created.link, 'link')}
      {row('Access code', created.access_code, 'code', true)}
      <Notice kind={created.emailed ? 'ok' : 'info'}>
        {created.emailed
          ? <>The link was emailed to <b>{created.visitor_email}</b>. Give them the access code another way, for example by phone. Never send both in one message.</>
          : <>Send the link and the access code to the visitor by two different routes (for example the link by email, the code by phone).</>}
      </Notice>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------------------------
function NewLinkDialog({ data, me, study, controls, onClose, onCreated }: {
  data: IndexData; me: Me; study: Study; controls: Controls | null; onClose: () => void; onCreated: (c: Created) => Promise<void>;
}) {
  const [f, setF] = useState({
    visitor_name: '', visitor_email: '', visitor_org: '', visitor_type: 'Monitor', purpose: '', ends_on: inDays(14),
    whole: true, zones: [] as string[], include_under_review: false, include_versions: false, include_audit: false,
    download_mode: 'view_only', email_link: true, restricted: [] as string[], restricted_reason: '', password: '',
  });
  const [edited, setEdited] = useState<Set<string>>(new Set());
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    setEdited((e) => (e.has(k as string) ? e : new Set(e).add(k as string)));
  };
  const restrictedOptions = (controls?.restrictions ?? []).filter((r) => r.is_active).map((r) => r.section_code);
  const emailOk = !f.visitor_email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.visitor_email);
  const maxEnd = inDays(90);
  const errors = {
    visitor_name: f.visitor_name.trim().length < 2 ? 'Enter the visitor\'s name' : '',
    visitor_org: f.visitor_org.trim().length < 2 ? 'Enter their organisation' : '',
    visitor_email: !emailOk ? 'Enter a valid email address' : '',
    purpose: f.purpose.trim().length < 3 ? 'Say what the review is for' : '',
    ends_on: !f.ends_on || f.ends_on < inDays(0) ? 'Choose today or a later day' : f.ends_on > maxEnd ? 'A link can last at most 90 days' : '',
    zones: !f.whole && f.zones.length === 0 ? 'Choose at least one zone' : '',
    restricted: f.restricted.length && f.restricted_reason.trim().length < 10 ? 'Give a reason of at least 10 characters' : f.restricted.length && !f.password ? 'Enter your password to sign' : '',
  };
  const valid = Object.values(errors).every((e) => !e);
  // A field's message shows once it has been edited (email also once the "email the link" box is left on).
  const shown: Record<keyof typeof errors, string[]> = {
    visitor_name: ['visitor_name'], visitor_org: ['visitor_org'], visitor_email: ['visitor_email'], purpose: ['purpose'],
    ends_on: ['ends_on'], zones: ['whole', 'zones'], restricted: ['restricted_reason', 'password'],
  };
  const err = (k: keyof typeof errors) => (shown[k].some((x) => edited.has(x)) ? errors[k] || undefined : undefined);

  const save = async () => {
    if (!valid) throw new Error('Check the highlighted fields');
    const r = await isfApi<Omit<Created, 'visitor_email'>>(`/index/${data.index!.id}/inspections`, {
      visitor_name: f.visitor_name, visitor_email: f.visitor_email, visitor_org: f.visitor_org, visitor_type: f.visitor_type, purpose: f.purpose,
      ends_at: endOfDay(f.ends_on), scope_codes: f.whole ? [] : f.zones, include_under_review: f.include_under_review,
      include_versions: f.include_versions, include_audit: f.include_audit, download_mode: f.download_mode, email_link: f.email_link && !!f.visitor_email,
      ...(f.restricted.length ? { include_restricted: f.restricted, restricted_reason: f.restricted_reason, password: f.password } : {}),
    });
    await onCreated({ ...r, visitor_email: f.visitor_email || null });
  };

  const check = (label: string, on: boolean, flip: () => void, hint?: string) => (
    <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13.5px', color: C.text, marginBottom: '8px', cursor: 'pointer' }}>
      <input type="checkbox" checked={on} onChange={flip} style={{ marginTop: '3px', accentColor: C.orange }} />
      <span>{label}{hint && <span style={{ display: 'block', ...muted }}>{hint}</span>}</span>
    </label>
  );
  const input = (k: 'visitor_name' | 'visitor_email' | 'visitor_org', placeholder: string, label: string) => (
    <input aria-label={label} value={f[k]} onChange={(e) => set(k, e.target.value.slice(0, k === 'visitor_email' ? 320 : 200))} placeholder={placeholder}
      style={{ ...inputStyle, borderColor: err(k) ? C.red : C.borderSec }} />
  );

  return (
    <Dialog title="New inspection link" wide onClose={onClose} onSave={save} saveLabel="Create link" canSave={valid}
      next={<>The link opens now and works until the end of the day you chose. You&apos;ll see the link and a separate access code once.
        {f.email_link && f.visitor_email ? ' The link (not the code) is emailed to the visitor.' : ''} Creating it is recorded in the ISF audit trail{f.restricted.length ? ', and your signature releases the restricted sections' : ''}.</>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px' }}>
        <Field label="Visitor name *" error={err('visitor_name')}>{input('visitor_name', 'e.g. Dana Lee', 'Visitor name')}</Field>
        <Field label="Organisation *" error={err('visitor_org')}>{input('visitor_org', 'e.g. Acme CRO or FDA', 'Organisation')}</Field>
        <Field label="Email" error={err('visitor_email')} hint="Needed to email the link">{input('visitor_email', 'name@example.com', 'Email')}</Field>
        <Field label="Visitor type *">
          <select aria-label="Visitor type" value={f.visitor_type} onChange={(e) => set('visitor_type', e.target.value)} style={inputStyle}>
            <option>Monitor</option><option>Auditor</option><option>Regulatory inspector</option>
          </select>
        </Field>
      </div>
      <Field label="Purpose *" error={err('purpose')}>{textarea(f.purpose, (v) => set('purpose', v), 'e.g. Remote monitoring visit 3, regulatory binder review', 2)}</Field>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px' }}>
        <Field label="Works until *" error={err('ends_on')} hint="Up to 90 days. You can extend or end it later.">
          <input type="date" aria-label="Works until" value={f.ends_on} min={inDays(0)} max={maxEnd} onChange={(e) => set('ends_on', e.target.value)} style={inputStyle} />
        </Field>
        <Field label="Downloads">
          <select aria-label="Downloads" value={f.download_mode} onChange={(e) => set('download_mode', e.target.value)} style={inputStyle}>
            <option value="view_only">View only (no downloads)</option>
            <option value="watermark">Watermarked PDF copies</option>
            <option value="original">Original files</option>
          </select>
        </Field>
      </div>

      <Field label="What they can see" error={err('zones')}>
        <div style={{ display: 'flex', gap: '16px', marginBottom: '8px', fontSize: '13.5px' }}>
          <label style={{ cursor: 'pointer' }}><input type="radio" name="scope" checked={f.whole} onChange={() => set('whole', true)} style={{ accentColor: C.orange }} /> Whole ISF</label>
          <label style={{ cursor: 'pointer' }}><input type="radio" name="scope" checked={!f.whole} onChange={() => set('whole', false)} style={{ accentColor: C.orange }} /> Chosen zones</label>
        </div>
        {!f.whole && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 14px', maxHeight: '180px', overflowY: 'auto', border: `1px solid ${C.border}`, borderRadius: '12px', padding: '10px 12px' }}>
            {(data.zones ?? []).map((z) => check(`${z.code.replace('ISF_', '')} ${z.name}`, f.zones.includes(z.code),
              () => set('zones', f.zones.includes(z.code) ? f.zones.filter((x) => x !== z.code) : [...f.zones, z.code])))}
          </div>
        )}
      </Field>
      <div style={{ marginBottom: '6px' }}>
        {check('Approved records', true, () => undefined, 'Always included. Drafts and archived records are never shown.')}
        {check('Also records under review', f.include_under_review, () => set('include_under_review', !f.include_under_review))}
        {check('Version history', f.include_versions, () => set('include_versions', !f.include_versions))}
        {check('ISF audit trail', f.include_audit, () => set('include_audit', !f.include_audit), 'Entries about records outside this link are left out.')}
        {f.visitor_email && check('Email the link to the visitor', f.email_link, () => set('email_link', !f.email_link), 'The access code is never emailed; give it another way.')}
      </div>

      {restrictedOptions.length > 0 && (
        <div style={{ border: `1px solid ${C.amberBorder}`, background: C.amberLight, borderRadius: '14px', padding: '12px 14px', marginBottom: '10px' }}>
          <div style={{ fontSize: '13.5px', fontWeight: 700, color: C.amberDark, marginBottom: '4px' }}><i className="ti ti-lock" /> Restricted sections</div>
          <div style={{ fontSize: '12.5px', color: C.textSec, marginBottom: '8px' }}>
            Records in {restrictedOptions.join(' and ')} (signed consent, unblinding) stay hidden; the visitor sees only that the placeholders exist.
            {isPi(me.role) ? ' As PI you can include them, with a reason and your signature.' : ' Only the PI can include them.'}
          </div>
          {isPi(me.role) && (
            <>
              {restrictedOptions.map((c) => check(`Include ${c}`, f.restricted.includes(c), () => set('restricted', f.restricted.includes(c) ? f.restricted.filter((x) => x !== c) : [...f.restricted, c])))}
              {f.restricted.length > 0 && (
                <>
                  <Field label="Reason for releasing them *" error={err('restricted')}>{textarea(f.restricted_reason, (v) => set('restricted_reason', v), 'e.g. FDA inspection: informed consent review for participants 001-010', 2)}</Field>
                  <Field label="Your password (signature) *">
                    <input type="password" aria-label="Password" autoComplete="current-password" value={f.password} onChange={(e) => set('password', e.target.value)} style={inputStyle} />
                  </Field>
                </>
              )}
            </>
          )}
        </div>
      )}
      <div style={{ ...muted, marginBottom: '4px' }}>Study {study.study_id}. Signed in as {me.email}.</div>
    </Dialog>
  );
}

// -------------------------------------------------------------------------------------------------------------------
function LinkDetail({ id, me, records, onBack }: { id: string; me: Me; records: IsfRecord[]; onBack: () => void }) {
  const canManage = canApproveNa(me.role);
  const [d, setD] = useState<{ session: Link; requests: Request[]; activity: Activity[] } | null>(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<'end' | 'extend' | null>(null);
  const [answering, setAnswering] = useState<Request | null>(null);
  const [reason, setReason] = useState('');
  const [endsOn, setEndsOn] = useState(inDays(14));
  const [answer, setAnswer] = useState({ response: '', record_id: '', add: true, close: false });

  const load = useCallback(async () => {
    try { setD(await isfApi(`/inspections/${id}`)); setError(''); } catch (e) { setError(errorText(e)); }
  }, [id]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const attachable = useMemo(() => records.filter((r) => !r.archived_at), [records]);

  if (!d) return <div style={card()}>{error ? <Notice kind="error">{error}</Notice> : <span style={muted}>Loading link…</span>}</div>;
  const s = d.session;
  const live = s.state === 'active' || s.state === 'scheduled' || s.state === 'locked';
  const act = (body: unknown) => isfApi(`/inspections/${id}`, body);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div><Button kind="ghost" small onClick={onBack}><i className="ti ti-arrow-left" />All links</Button></div>
      {error && <Notice kind="error" onClose={() => setError('')}>{error}</Notice>}
      <div style={card()}>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: '260px' }}>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <div style={h1}>{s.visitor_name}</div>
              <Badge text={STATE[s.state][0]} color={STATE[s.state][1]} bg={STATE[s.state][2]} />
            </div>
            <div style={{ fontSize: '13.5px', color: C.textSec, marginTop: '4px' }}>{s.visitor_type} · {s.visitor_org}{s.visitor_email ? ` · ${s.visitor_email}` : ''}</div>
            <div style={{ ...muted, fontSize: '13px', marginTop: '6px' }}>{s.purpose}</div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button kind="secondary" onClick={() => isfDownload(`/inspections/${id}/report`, `ISF_inspection_${s.visitor_name.replace(/\W+/g, '_')}.xlsx`).catch((e) => setError(errorText(e)))}>
              <i className="ti ti-file-spreadsheet" />Activity report
            </Button>
            {canManage && live && <Button kind="secondary" onClick={() => { setReason(''); setEndsOn(inDays(14)); setDialog('extend'); }}><i className="ti ti-calendar-plus" />{s.state === 'locked' ? 'Unlock or extend' : 'Extend'}</Button>}
            {canManage && live && <Button kind="danger" onClick={() => { setReason(''); setDialog('end'); }}><i className="ti ti-player-stop" />End link</Button>}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px', marginTop: '16px' }}>
          {[
            ['Opens', fmtDateTime(s.starts_at)], ['Ends', s.ended_at ? `Ended ${fmtDateTime(s.ended_at)}` : fmtDateTime(s.ends_at)],
            ['Scope', s.scope_codes.length ? s.scope_codes.join(', ') : 'Whole ISF'],
            ['Records', `Approved${s.include_under_review ? ' and under review' : ''}${s.extra_record_ids.length ? `, plus ${s.extra_record_ids.length} added` : ''}`],
            ['Also included', [s.include_versions && 'version history', s.include_audit && 'audit trail'].filter(Boolean).join(', ') || 'Nothing else'],
            ['Downloads', DOWNLOADS[s.download_mode]],
            ['Restricted sections', s.include_restricted.length ? `${s.include_restricted.join(', ')} (signed)` : 'Hidden'],
            ['Last seen', s.last_seen_at ? fmtDateTime(s.last_seen_at) : 'Not yet'],
          ].map(([k, v]) => (
            <div key={k} style={{ background: C.bgSoft, borderRadius: '12px', padding: '10px 12px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: '.05em' }}>{k}</div>
              <div style={{ fontSize: '13.5px', color: C.text, marginTop: '3px' }}>{v}</div>
            </div>
          ))}
        </div>
        {s.ended_at && <div style={{ ...muted, marginTop: '10px' }}>Ended by {s.ended_by_email}: {s.end_reason}</div>}
      </div>

      <div style={card({ padding: 0, overflow: 'hidden' })}>
        <div style={{ padding: '14px 18px', fontSize: '15px', fontWeight: 700, color: C.text }}>Requests from the visitor</div>
        {d.requests.length === 0 ? <div style={{ padding: '0 18px 16px', ...muted }}>No requests yet.</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Asked', 'Request', 'Status', 'Answer', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{d.requests.map((r) => (
              <tr key={r.id}>
                <td style={td}>{fmtDateTime(r.created_at)}</td>
                <td style={td}><div style={{ fontWeight: 600, color: C.text }}>{r.subject}</div><div style={muted}>{r.kind === 'document' ? 'Document' : 'Clarification'}{r.record_title ? ` · about ${r.record_title}` : ''}</div>{r.detail && <div style={{ marginTop: '4px' }}>{r.detail}</div>}</td>
                <td style={td}><Badge text={r.status === 'open' ? 'Open' : r.status === 'answered' ? 'Answered' : 'Closed'} color={r.status === 'open' ? C.orange : C.greenDark} bg={r.status === 'open' ? C.orangeLight : C.greenLight} /></td>
                <td style={td}>{r.response ?? '-'}{r.response_record_title && <div style={muted}>Record: {r.response_record_title}{r.scope_extended ? ' (added to the link)' : ''}</div>}{r.responded_by_email && <div style={muted}>{r.responded_by_email}, {fmtDateTime(r.responded_at)}</div>}</td>
                <td style={td}>{canManage && r.status !== 'closed' && live && <Button small onClick={() => { setAnswer({ response: '', record_id: '', add: true, close: false }); setAnswering(r); }}>Answer</Button>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      <div style={card({ padding: 0, overflow: 'hidden' })}>
        <div style={{ padding: '14px 18px', fontSize: '15px', fontWeight: 700, color: C.text }}>What the visitor did</div>
        {d.activity.length === 0 ? <div style={{ padding: '0 18px 16px', ...muted }}>Nothing yet. Activity appears here when the visitor signs in.</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['When', 'Event', 'Record', 'Details'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{d.activity.map((a) => (
              <tr key={a.id}>
                <td style={td}>{fmtDateTime(a.at)}</td>
                <td style={td}>{EVENT[a.kind] ?? a.kind}</td>
                <td style={td}>{a.record_title ?? '-'}</td>
                <td style={td}>{a.kind === 'search' ? String(a.detail?.query ?? '') : a.kind === 'download' ? String(a.detail?.mode ?? '') : a.kind === 'request' ? String(a.detail?.subject ?? '') : '-'}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      {dialog === 'end' && (
        <Dialog title={`End the link for ${s.visitor_name}`} kind="danger" saveLabel="End link" canSave={reason.trim().length >= 3} onClose={() => setDialog(null)}
          next="The link stops working at once. The visitor's activity and requests are kept. The change and your reason go in the ISF audit trail."
          onSave={async () => { await act({ action: 'end', reason }); setDialog(null); await load(); }}>
          <Field label="Reason *" hint="At least 3 characters">{textarea(reason, setReason, 'e.g. Monitoring visit finished')}</Field>
        </Dialog>
      )}
      {dialog === 'extend' && (
        <Dialog title={s.state === 'locked' ? 'Unlock or extend the link' : 'Extend the link'} saveLabel="Save" canSave={reason.trim().length >= 3 && !!endsOn} onClose={() => setDialog(null)}
          next={`The link works until the end of the chosen day${s.state === 'locked' ? ' and is unlocked, so the visitor can try their access code again' : ''}. A link can last at most 90 days from when it opened. Recorded in the ISF audit trail.`}
          onSave={async () => { await act({ action: 'extend', ends_at: endOfDay(endsOn), reason }); setDialog(null); await load(); }}>
          <Field label="Works until *"><input type="date" aria-label="Works until" value={endsOn} min={inDays(0)} onChange={(e) => setEndsOn(e.target.value)} style={inputStyle} /></Field>
          <Field label="Reason *" hint="At least 3 characters">{textarea(reason, setReason, 'e.g. Monitor asked for two more days')}</Field>
        </Dialog>
      )}
      {answering && (
        <Dialog title={`Answer: ${answering.subject}`} saveLabel="Send answer" canSave={answer.response.trim().length >= 2} onClose={() => setAnswering(null)}
          next={<>The visitor sees your answer in their portal.{answer.record_id && answer.add ? ' The attached record is added to this link (restricted records stay hidden unless their section is included).' : ''} Recorded in the ISF audit trail.</>}
          onSave={async () => {
            await act({ action: 'answer', request_id: answering.id, response: answer.response, record_id: answer.record_id || null, add_to_link: !!answer.record_id && answer.add, close: answer.close });
            setAnswering(null); await load();
          }}>
          {answering.detail && <div style={{ ...muted, fontSize: '13px', marginBottom: '10px' }}>{answering.detail}</div>}
          <Field label="Answer *">{textarea(answer.response, (v) => setAnswer((a) => ({ ...a, response: v })), 'e.g. The signed IB acknowledgement is now in your list', 3, 4000)}</Field>
          <Field label="Attach a record (optional)">
            <select aria-label="Attach a record" value={answer.record_id} onChange={(e) => setAnswer((a) => ({ ...a, record_id: e.target.value }))} style={inputStyle}>
              <option value="">No record</option>
              {attachable.map((r) => <option key={r.id} value={r.id}>{r.subartifact_code ?? ''} {r.title} ({r.status})</option>)}
            </select>
          </Field>
          {answer.record_id && (
            <label style={{ display: 'flex', gap: '8px', fontSize: '13.5px', marginBottom: '8px', cursor: 'pointer' }}>
              <input type="checkbox" checked={answer.add} onChange={() => setAnswer((a) => ({ ...a, add: !a.add }))} style={{ accentColor: C.orange }} /> Add this record to the link so the visitor can open it
            </label>
          )}
          <label style={{ display: 'flex', gap: '8px', fontSize: '13.5px', cursor: 'pointer' }}>
            <input type="checkbox" checked={answer.close} onChange={() => setAnswer((a) => ({ ...a, close: !a.close }))} style={{ accentColor: C.orange }} /> Close the request
          </label>
        </Dialog>
      )}
    </div>
  );
}
