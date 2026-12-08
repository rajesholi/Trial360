'use client';
// ISF Phase 6c (docs/isf/phase6c-plan.md): the read-only portal for a monitor, auditor or inspector. No account: the
// link carries a secret token in its #fragment (never sent to servers or logs) and the visitor enters a separate access
// code. Every call sends both; the server checks them each time and returns only what the link's scope allows.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Badge, Button, C, FONT, Field, Notice, SHADOW, card, fmtDate, fmtDateTime, fmtSize, h1, inputStyle, muted, td, textarea, th } from '../ui';

const STORE = 'isf_inspection_link';
type Creds = { token: string; code: string };
type Session = {
  id: string; visitor_name: string; visitor_org: string; visitor_type: string; purpose: string; starts_at: string; ends_at: string;
  scope_codes: string[]; include_under_review: boolean; include_versions: boolean; include_audit: boolean;
  download_mode: 'view_only' | 'watermark' | 'original'; restricted_included: string[];
};
type Item = {
  id: string; subartifact_code: string; name: string; inclusion: 'Core' | 'Recommended'; applicability: string; expected_count: number;
  na_rationale: string | null; na_approved_by_email: string | null; na_approved_at: string | null;
};
type Zone = { code: string; name: string; sections: { code: string; name: string; artifacts: { code: string; name: string; items: Item[] }[] }[] };
type Rec = {
  id: string; index_item_id: string | null; subartifact_code: string | null; title: string; record_label: string | null; status: string; version_no: number | null;
  filed_name: string | null; file_name: string | null; has_file: boolean; received_date: string | null; effective_date: string | null; expiry_date: string | null;
  approved_by_email: string | null; approved_at: string | null; created_at: string; extra: boolean;
};
type Detail = { record: Rec & { file_hash: string | null; file_size: number | null; uploaded_by_email: string | null }; versions: { version_no: number; filed_name: string | null; file_name: string | null; file_hash: string | null; file_size: number | null; uploaded_by_email: string | null; created_at: string; note: string | null }[] };
type Req = { id: string; kind: string; subject: string; detail: string | null; record_id: string | null; status: string; response: string | null; response_record_id: string | null; responded_at: string | null; created_at: string };
type View = 'index' | 'records' | 'requests' | 'audit';

class VisitorError extends Error { constructor(message: string, public status: number) { super(message); } }

async function call<T>(creds: Creds, path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`/api/v1/isf/inspect${path}`, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'x-inspection-token': creds.token, 'x-inspection-code': creds.code },
  });
  if (res.status === 204) return undefined as T;
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new VisitorError(j?.error?.message ?? 'Something went wrong', res.status);
  return j as T;
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

export default function InspectPortal() {
  const [creds, setCreds] = useState<Creds | null>(null);
  const [noLink, setNoLink] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState<{ session: Session; study: { code: string; protocol: string | null }; site: { name: string; code: string | null; pi: string | null } } | null>(null);

  // Take the token from the #fragment once, keep it for this tab only, and clear it from the address bar.
  useEffect(() => {
    let stored: Creds | null = null;
    try { stored = JSON.parse(sessionStorage.getItem(STORE) || 'null') as Creds | null; } catch { /* storage unavailable */ }
    const m = /[#&]t=([A-Za-z0-9_-]{20,200})/.exec(window.location.hash);
    const token = m?.[1] ?? stored?.token ?? null;
    const c = token ? { token, code: m && stored?.token !== token ? '' : stored?.code ?? '' } : null;
    // Save before clearing the address bar, so a second run of this effect (React dev mode) still finds the token.
    if (c) { try { sessionStorage.setItem(STORE, JSON.stringify(c)); } catch { /* storage unavailable */ } }
    if (m) history.replaceState(history.state, '', window.location.pathname);
    void Promise.resolve().then(async () => {
      if (!c) { setNoLink(true); return; }
      setCreds(c);
      if (c.code) {
        try { setInfo(await call(c, '/session')); } catch { setCreds({ token: c.token, code: '' }); }
      }
    });
  }, []);

  const signIn = async () => {
    if (!creds) return;
    setBusy(true); setError('');
    const c = { token: creds.token, code: code.trim() };
    try {
      const r = await call<NonNullable<typeof info>>(c, '/session');
      try { sessionStorage.setItem(STORE, JSON.stringify(c)); } catch { /* ignore */ }
      setCreds(c); setInfo(r);
    } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  const leave = () => { try { sessionStorage.removeItem(STORE); } catch { /* ignore */ } setInfo(null); setCreds((c) => (c ? { token: c.token, code: '' } : c)); setCode(''); };

  if (!info) {
    return (
      <Shell>
        <div style={{ ...card({ padding: '30px 32px' }), maxWidth: '440px', width: '100%' }}>
          <div style={{ fontSize: '22px', fontWeight: 760, color: C.text, letterSpacing: '-0.02em' }}>Investigator Site File</div>
          <div style={{ ...muted, fontSize: '13.5px', margin: '6px 0 20px' }}>Read-only access for monitors, auditors and inspectors.</div>
          {noLink ? (
            <Notice kind="info">Open the link the site sent you. This page needs the full link to work.</Notice>
          ) : (
            <>
              <Field label="Access code" hint="The site gave you this separately, for example by phone. It looks like ABCD-1234.">
                <input aria-label="Access code" value={code} autoFocus autoComplete="one-time-code" onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 12))}
                  onKeyDown={(e) => { if (e.key === 'Enter' && code.trim().length >= 8) void signIn(); }}
                  placeholder="ABCD-1234" style={{ ...inputStyle, fontSize: '18px', letterSpacing: '.12em', fontFamily: 'ui-monospace, Consolas, monospace' }} />
              </Field>
              {error && <div style={{ marginBottom: '12px' }}><Notice kind="error">{error}</Notice></div>}
              <Button onClick={signIn} disabled={busy || code.trim().length < 8}>{busy ? 'Checking…' : 'Open the ISF'}</Button>
              <div style={{ ...muted, marginTop: '16px' }}>Everything you open through this link is recorded for the site&apos;s records.</div>
            </>
          )}
        </div>
      </Shell>
    );
  }
  return <Portal creds={creds!} info={info} onLeave={leave} onExpired={(m) => { leave(); setError(m); }} />;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', fontFamily: FONT, color: C.text, background: 'radial-gradient(700px 420px at -5% -10%, rgba(253,222,198,.9), transparent 70%), radial-gradient(520px 360px at 105% 70%, rgba(124,140,232,.16), transparent 70%), #FBF8F5', display: 'flex', flexDirection: 'column' }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <header style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px 22px' }}>
        <img src="/images/home/logo-mark.png" alt="" width={28} height={25} style={{ width: '28px', height: 'auto' }} />
        <span style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>ISF<span style={{ color: C.brand }}>360</span></span>
      </header>
      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>{children}</main>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------------------------
function Portal({ creds, info, onLeave, onExpired }: {
  creds: Creds; info: { session: Session; study: { code: string; protocol: string | null }; site: { name: string; code: string | null; pi: string | null } };
  onLeave: () => void; onExpired: (m: string) => void;
}) {
  const s = info.session;
  const [view, setView] = useState<View>('index');
  const [zones, setZones] = useState<Zone[] | null>(null);
  const [records, setRecords] = useState<Rec[]>([]);
  const [restricted, setRestricted] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ record?: Rec } | null>(null);
  const [requests, setRequests] = useState<Req[] | null>(null);

  // A 401 means the link ended, expired or was locked meanwhile: go back to the start with the reason.
  const guard = useCallback(async <T,>(p: Promise<T>): Promise<T | undefined> => {
    try { return await p; } catch (e) {
      if (e instanceof VisitorError && e.status === 401) { onExpired(e.message); return undefined; }
      setError(message(e)); return undefined;
    }
  }, [onExpired]);
  const loadIndex = useCallback(async () => {
    const r = await guard(call<{ zones: Zone[]; records: Rec[]; restricted_sections: string[] }>(creds, '/index'));
    if (r) { setZones(r.zones); setRecords(r.records); setRestricted(r.restricted_sections); }
  }, [creds, guard]);
  const loadRequests = useCallback(async () => {
    const r = await guard(call<{ data: Req[] }>(creds, '/requests', { action: 'list' }));
    if (r) setRequests(r.data);
  }, [creds, guard]);
  useEffect(() => { void Promise.resolve().then(loadIndex); void Promise.resolve().then(loadRequests); }, [loadIndex, loadRequests]);

  const nav = (id: View, label: string, icon: string, badge?: number) => {
    const on = view === id;
    return (
      <button key={id} type="button" onClick={() => { setView(id); if (id === 'requests') void loadRequests(); }} aria-current={on ? 'page' : undefined}
        style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 12px', borderRadius: '12px', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left',
          fontSize: '14px', fontFamily: FONT, background: on ? C.orangeLight : 'transparent', color: on ? C.orange : C.textSec, fontWeight: on ? 700 : 500, boxShadow: on ? 'inset 0 0 0 1px rgba(241,89,15,.28)' : 'none' }}>
        <i className={`ti ${icon}`} style={{ fontSize: '18px', color: on ? C.brand : C.grey }} />
        <span style={{ flex: 1 }}>{label}</span>
        {badge ? <span style={{ fontSize: '11px', padding: '1px 8px', borderRadius: '999px', background: C.green, color: '#fff', fontWeight: 700 }}>{badge}</span> : null}
      </button>
    );
  };
  const answered = (requests ?? []).filter((r) => r.status !== 'open').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: C.bg, fontFamily: FONT, color: C.text }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <header style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '0 18px', height: '54px', borderBottom: '1px solid #E9EBF1', background: 'linear-gradient(90deg,#FFF7F1 0%,#FFFFFF 40%)', flexShrink: 0 }}>
        <img src="/images/home/logo-mark.png" alt="" width={28} height={25} style={{ width: '28px', height: 'auto' }} />
        <span style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>ISF<span style={{ color: C.brand }}>360</span></span>
        <span aria-label="Study" style={{ fontSize: '12px', padding: '3px 12px', borderRadius: '999px', border: '1px solid rgba(241,89,15,.35)', background: C.orangeLight, color: C.orange, fontWeight: 700 }}>{info.study.code}{info.study.protocol ? ` · ${info.study.protocol}` : ''}</span>
        <span style={{ fontSize: '12.5px', color: C.textSec }}>{info.site.name}{info.site.pi ? ` · PI ${info.site.pi}` : ''}</span>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '12px', color: C.textMuted, whiteSpace: 'nowrap' }}><i className="ti ti-eye" /> Read-only · {s.visitor_name} ({s.visitor_type}) · until {fmtDateTime(s.ends_at)}</span>
          <button type="button" onClick={onLeave} style={{ fontSize: '11.5px', fontFamily: FONT, color: C.orange, background: '#fff', border: `1.5px solid ${C.orange}`, borderRadius: '999px', padding: '3px 11px', cursor: 'pointer', fontWeight: 600 }}>Leave</button>
        </div>
      </header>
      {error && <div style={{ padding: '10px 22px 0' }}><Notice kind="error" onClose={() => setError('')}>{error}</Notice></div>}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        <aside style={{ width: '224px', borderRight: '1px solid #E9EBF1', background: 'linear-gradient(180deg,#FFFFFF 0%,#FBF8F5 100%)', padding: '10px', flexShrink: 0 }}>
          <p style={{ fontSize: '11px', fontWeight: 700, color: '#7A819B', padding: '8px 12px 6px', textTransform: 'uppercase', letterSpacing: '.07em', margin: 0 }}>ISF</p>
          {nav('index', 'ISF Index', 'ti-folders')}
          {nav('records', 'Records', 'ti-files', undefined)}
          {nav('requests', 'Requests to the site', 'ti-message-question', answered || undefined)}
          {s.include_audit && nav('audit', 'Audit trail', 'ti-lock')}
          <div style={{ margin: '18px 8px 0', padding: '12px', borderRadius: '14px', background: C.bgSoft, fontSize: '12px', color: C.textSec, lineHeight: 1.5 }}>
            <b style={{ color: C.text }}>This link shows</b><br />
            {s.scope_codes.length ? `Zones/sections ${s.scope_codes.join(', ')}` : 'The whole ISF'}: approved records{s.include_under_review ? ' and records under review' : ''}.
            {' '}{s.download_mode === 'view_only' ? 'Viewing only.' : s.download_mode === 'watermark' ? 'PDF downloads carry a watermark.' : 'Downloads allowed.'}
          </div>
        </aside>
        <main style={{ flex: 1, overflow: 'auto', padding: '24px' }}>
          {view === 'index' && <IndexView zones={zones} records={records} restricted={restricted} open={setOpenId} />}
          {view === 'records' && <RecordsView creds={creds} records={records} open={setOpenId} />}
          {view === 'requests' && <RequestsView requests={requests} records={records} open={setOpenId} ask={() => setAsking({})} />}
          {view === 'audit' && <AuditView creds={creds} guard={guard} records={records} />}
        </main>
      </div>
      {openId && <RecordViewer creds={creds} id={openId} session={s} guard={guard} onClose={() => setOpenId(null)} ask={(r) => setAsking({ record: r })} />}
      {asking && <AskDialog creds={creds} record={asking.record} onClose={() => setAsking(null)} onSent={async () => { setAsking(null); setOpenId(null); setView('requests'); await loadRequests(); }} />}
    </div>
  );
}

// -------------------------------------------------------------------------------------------------------------------
function stateOf(item: Item, records: Rec[], restricted: boolean): [string, string, string] {
  if (item.applicability === 'Not Applicable') return ['Not Applicable', C.textMuted, C.greyLight];
  if (item.applicability === 'Provided by Sponsor') return ['Provided by Sponsor', C.purple, C.purpleLight];
  if (restricted) return ['Restricted', C.amberDark, C.amberLight];
  const n = records.filter((r) => r.index_item_id === item.id).length;
  if (n === 0) return ['No record shared', C.textMuted, C.bgSoft];
  if (n < item.expected_count) return [`${n} of ${item.expected_count} shared`, C.amberDark, C.amberLight];
  return [item.expected_count > 1 ? `${n} of ${item.expected_count} shared` : 'Filed', C.greenDark, C.greenLight];
}

function IndexView({ zones, records, restricted, open }: { zones: Zone[] | null; records: Rec[]; restricted: string[]; open: (id: string) => void }) {
  const [zone, setZone] = useState<string | null>(null);
  const [showRecommended, setShowRecommended] = useState(false);
  if (!zones) return <div style={card()}><span style={muted}>Loading the ISF Index…</span></div>;
  if (!zones.length) return <div style={card()}>Nothing is shared through this link.</div>;
  const z = zones.find((x) => x.code === zone) ?? zones[0];
  const filedIn = (zz: Zone) => zz.sections.flatMap((x) => x.artifacts.flatMap((a) => a.items)).filter((i) => records.some((r) => r.index_item_id === i.id)).length;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: '16px', alignItems: 'start' }}>
      <div style={card({ padding: '8px' })}>
        {zones.map((x) => (
          <button key={x.code} type="button" onClick={() => setZone(x.code)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '9px 10px', borderRadius: '12px', border: 'none', cursor: 'pointer', fontFamily: FONT,
            background: x.code === z.code ? C.orangeLight : 'transparent', color: x.code === z.code ? C.orange : C.text, fontSize: '13.5px', fontWeight: x.code === z.code ? 700 : 500 }}>
            {x.code.replace('ISF_', '')} {x.name}
            <span style={{ display: 'block', ...muted, fontWeight: 400 }}>{filedIn(x) === 1 ? '1 placeholder' : `${filedIn(x)} placeholders`} with shared records</span>
          </button>
        ))}
      </div>
      <div style={card({ padding: 0, overflow: 'hidden' })}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 18px', gap: '12px' }}>
          <div style={{ fontSize: '16px', fontWeight: 700, flex: 1 }}>{z.code.replace('ISF_', '')} {z.name}</div>
          <label style={{ fontSize: '13px', color: C.textSec, cursor: 'pointer' }}><input type="checkbox" checked={showRecommended} onChange={() => setShowRecommended(!showRecommended)} style={{ accentColor: C.orange }} /> Show Recommended</label>
        </div>
        {z.sections.map((sec) => {
          const locked = restricted.includes(sec.code);
          return (
            <div key={sec.code}>
              <div style={{ padding: '10px 18px', background: C.bgSoft, borderTop: `1px solid ${C.divider}`, fontSize: '13px', fontWeight: 700, color: C.text }}>
                {sec.code} {sec.name}{locked && <span style={{ marginLeft: '8px', fontWeight: 500, color: C.amberDark }}><i className="ti ti-lock" /> Restricted: records are not shared through this link</span>}
              </div>
              {sec.artifacts.flatMap((a) => a.items).filter((i) => showRecommended || i.inclusion === 'Core').map((i) => {
                const [label, color, bg] = stateOf(i, records, locked);
                const recs = records.filter((r) => r.index_item_id === i.id);
                return (
                  <div key={i.id} style={{ padding: '10px 18px', borderTop: `1px solid ${C.divider}` }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <span style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '11.5px', color: C.textMuted, width: '120px', flexShrink: 0 }}>{i.subartifact_code}</span>
                      <span style={{ flex: 1, fontSize: '13.5px' }}>{i.name}{i.inclusion === 'Recommended' && <span style={{ ...muted, marginLeft: '6px' }}>Recommended</span>}</span>
                      <Badge text={label} color={color} bg={bg} />
                    </div>
                    {i.applicability === 'Not Applicable' && i.na_rationale && (
                      <div style={{ ...muted, margin: '6px 0 0 132px' }}>Rationale: {i.na_rationale}. Approved by {i.na_approved_by_email ?? '-'} on {fmtDate(i.na_approved_at)}.</div>
                    )}
                    {recs.map((r) => (
                      <button key={r.id} type="button" onClick={() => open(r.id)} style={{ display: 'flex', gap: '8px', alignItems: 'center', margin: '6px 0 0 132px', background: 'none', border: 'none', cursor: 'pointer', color: C.blue, fontSize: '13px', fontFamily: FONT, padding: 0 }}>
                        <i className="ti ti-file-text" />{r.title}{r.record_label ? ` · ${r.record_label}` : ''} <span style={muted}>v{r.version_no ?? 1} · {r.status}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RecordsView({ creds, records, open }: { creds: Creds; records: Rec[]; open: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [logged, setLogged] = useState('');
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? records.filter((r) => `${r.title} ${r.subartifact_code ?? ''} ${r.record_label ?? ''} ${r.filed_name ?? ''}`.toLowerCase().includes(t)) : records;
  }, [q, records]);
  const logSearch = () => { const t = q.trim(); if (t.length >= 2 && t !== logged) { setLogged(t); void call(creds, '/activity', { kind: 'search', query: t }).catch(() => undefined); } };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px' }}>
        <div style={{ flex: 1 }}><div style={h1}>Records</div><div style={{ ...muted, fontSize: '13.5px', marginTop: '4px' }}>{records.length} records shared through this link.</div></div>
        <input aria-label="Search records" value={q} onChange={(e) => setQ(e.target.value)} onBlur={logSearch} onKeyDown={(e) => { if (e.key === 'Enter') logSearch(); }}
          placeholder="Search title, code, label" style={{ ...inputStyle, width: '280px' }} />
      </div>
      <div style={card({ padding: 0, overflow: 'hidden' })}>
        {shown.length === 0 ? <div style={{ padding: '22px', ...muted }}>{records.length ? 'No records match your search.' : 'No records are shared through this link yet.'}</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Placeholder', 'Record', 'Status', 'Version', 'Effective', 'Expires', 'Approved'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id} onClick={() => open(r.id)} style={{ cursor: 'pointer' }}>
                <td style={{ ...td, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '12px' }}>{r.subartifact_code ?? '-'}</td>
                <td style={td}><div style={{ fontWeight: 600, color: C.text }}>{r.title}</div>{r.record_label && <div style={muted}>{r.record_label}</div>}{r.extra && <div style={{ ...muted, color: C.blue }}>Shared on request</div>}</td>
                <td style={td}><Badge text={r.status} color={r.status === 'Approved' ? C.greenDark : C.amberDark} bg={r.status === 'Approved' ? C.greenLight : C.amberLight} /></td>
                <td style={td}>v{r.version_no ?? 1}</td>
                <td style={td}>{fmtDate(r.effective_date)}</td>
                <td style={td}>{fmtDate(r.expiry_date)}</td>
                <td style={td}>{r.approved_by_email ?? '-'}<div style={muted}>{r.approved_at ? fmtDate(r.approved_at) : ''}</div></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function RequestsView({ requests, records, open, ask }: { requests: Req[] | null; records: Rec[]; open: (id: string) => void; ask: () => void }) {
  const title = (id: string | null) => records.find((r) => r.id === id)?.title;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px' }}>
        <div style={{ flex: 1 }}><div style={h1}>Requests to the site</div><div style={{ ...muted, fontSize: '13.5px', marginTop: '4px' }}>Ask for a document that isn&apos;t here, or a clarification. The site answers here.</div></div>
        <Button onClick={ask}><i className="ti ti-message-plus" />New request</Button>
      </div>
      <div style={card({ padding: 0, overflow: 'hidden' })}>
        {requests === null ? <div style={{ padding: '22px', ...muted }}>Loading…</div> : requests.length === 0 ? <div style={{ padding: '22px', ...muted }}>You haven&apos;t asked the site anything yet.</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Asked', 'Request', 'Status', 'Answer'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{requests.map((r) => (
              <tr key={r.id}>
                <td style={td}>{fmtDateTime(r.created_at)}</td>
                <td style={td}><div style={{ fontWeight: 600, color: C.text }}>{r.subject}</div><div style={muted}>{r.kind === 'document' ? 'Document' : 'Clarification'}{title(r.record_id) ? ` · about ${title(r.record_id)}` : ''}</div>{r.detail && <div style={{ marginTop: '4px' }}>{r.detail}</div>}</td>
                <td style={td}><Badge text={r.status === 'open' ? 'Waiting for the site' : r.status === 'answered' ? 'Answered' : 'Closed'} color={r.status === 'open' ? C.amberDark : C.greenDark} bg={r.status === 'open' ? C.amberLight : C.greenLight} /></td>
                <td style={td}>{r.response ?? '-'}{r.response_record_id && <div><button type="button" onClick={() => open(r.response_record_id!)} style={{ background: 'none', border: 'none', padding: 0, color: C.blue, cursor: 'pointer', fontFamily: FONT, fontSize: '13px' }}><i className="ti ti-file-text" /> Open the record</button></div>}{r.responded_at && <div style={muted}>{fmtDateTime(r.responded_at)}</div>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function AuditView({ creds, guard, records }: { creds: Creds; guard: <T>(p: Promise<T>) => Promise<T | undefined>; records: Rec[] }) {
  const [rows, setRows] = useState<{ created_at: string; actor_email: string | null; action: string; previous_value: string | null; new_value: string | null; signature_reason: string | null; record_id: string | null }[] | null>(null);
  useEffect(() => { void guard(call<{ data: NonNullable<typeof rows> }>(creds, '/audit')).then((r) => setRows(r?.data ?? [])); }, [creds, guard]);
  const title = (id: string | null) => records.find((r) => r.id === id)?.title ?? '';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div><div style={h1}>Audit trail</div><div style={{ ...muted, fontSize: '13.5px', marginTop: '4px' }}>The ISF&apos;s hash-chained audit trail, limited to records in this link. Newest first.</div></div>
      <div style={card({ padding: 0, overflow: 'hidden' })}>
        {rows === null ? <div style={{ padding: '22px', ...muted }}>Loading…</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['When', 'Who', 'What', 'Record', 'From', 'To', 'Reason'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((a, i) => (
              <tr key={i}><td style={td}>{fmtDateTime(a.created_at)}</td><td style={td}>{a.actor_email ?? '-'}</td><td style={td}>{a.action}</td><td style={td}>{title(a.record_id) || '-'}</td>
                <td style={td}>{a.previous_value ?? '-'}</td><td style={td}>{a.new_value ?? '-'}</td><td style={td}>{a.signature_reason ?? '-'}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------------------------
function RecordViewer({ creds, id, session, guard, onClose, ask }: {
  creds: Creds; id: string; session: Session; guard: <T>(p: Promise<T>) => Promise<T | undefined>; onClose: () => void; ask: (r: Rec) => void;
}) {
  const [d, setD] = useState<Detail | null>(null);
  const [file, setFile] = useState<{ url: string; is_pdf: boolean; file_name: string | null } | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    void guard(call<Detail>(creds, `/records/${id}`)).then((r) => { if (r) { setD(r); setVersion(r.record.version_no); } });
  }, [creds, id, guard]);
  useEffect(() => {
    if (!d?.record.has_file) return;
    void guard(call<{ url: string; is_pdf: boolean; file_name: string | null }>(creds, `/records/${id}/file`, { purpose: 'view', ...(version ? { version_no: version } : {}) })).then((f) => setFile(f ?? null));
  }, [creds, id, d, version, guard]);
  const download = async () => {
    setNote('');
    try {
      const r = await call<{ url: string; watermarked: boolean }>(creds, `/records/${id}/file`, { purpose: 'download', ...(version ? { version_no: version } : {}) });
      window.location.assign(r.url);
      setNote(r.watermarked ? 'Downloading a watermarked copy. The download is recorded.' : 'Downloading. The download is recorded.');
    } catch (e) { setNote(message(e)); }
  };
  const isImage = /\.(png|jpe?g|gif|webp)$/i.test(file?.file_name ?? '');
  const r = d?.record;
  return (
    <div role="dialog" aria-label="Record" style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', padding: '20px', fontFamily: FONT }}>
      <div style={{ background: C.bgCard, borderRadius: '20px', boxShadow: SHADOW, flex: 1, display: 'flex', overflow: 'hidden' }}>
        <div style={{ width: '340px', borderRight: `1px solid ${C.border}`, padding: '20px', overflowY: 'auto', flexShrink: 0 }}>
          <Button kind="ghost" small onClick={onClose}><i className="ti ti-arrow-left" />Back</Button>
          {!r ? <div style={{ ...muted, marginTop: '14px' }}>Loading…</div> : (
            <>
              <div style={{ fontSize: '18px', fontWeight: 700, color: C.text, margin: '12px 0 4px', letterSpacing: '-0.01em' }}>{r.title}</div>
              <div style={{ ...muted, fontFamily: 'ui-monospace, Consolas, monospace' }}>{r.subartifact_code}</div>
              <div style={{ margin: '10px 0' }}><Badge text={r.status} color={r.status === 'Approved' ? C.greenDark : C.amberDark} bg={r.status === 'Approved' ? C.greenLight : C.amberLight} /></div>
              {[
                ['Label', r.record_label], ['Version', `v${r.version_no ?? 1}`], ['File', r.filed_name || r.file_name], ['Size', fmtSize(r.file_size)],
                ['SHA-256', r.file_hash], ['Received', fmtDate(r.received_date)], ['Effective', fmtDate(r.effective_date)], ['Expires', fmtDate(r.expiry_date)],
                ['Filed by', `${r.uploaded_by_email ?? '-'}, ${fmtDateTime(r.created_at)}`], ['Approved by', r.approved_by_email ? `${r.approved_by_email}, ${fmtDateTime(r.approved_at)}` : '-'],
              ].map(([k, v]) => (
                <div key={k} style={{ marginBottom: '8px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: '.05em' }}>{k}</div>
                  <div style={{ fontSize: '13px', color: C.text, wordBreak: 'break-all' }}>{v || '-'}</div>
                </div>
              ))}
              {session.include_versions && d!.versions.length > 0 && (
                <div style={{ marginTop: '12px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: '6px' }}>Version history</div>
                  {d!.versions.map((v) => (
                    <button key={v.version_no} type="button" onClick={() => setVersion(v.version_no)} style={{ display: 'block', width: '100%', textAlign: 'left', border: `1px solid ${version === v.version_no ? C.peachBorder : C.border}`, background: version === v.version_no ? C.orangeLight : '#fff', borderRadius: '12px', padding: '8px 10px', marginBottom: '6px', cursor: 'pointer', fontFamily: FONT }}>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: C.text }}>v{v.version_no} · {fmtDateTime(v.created_at)}</div>
                      <div style={muted}>{v.uploaded_by_email}{v.note ? ` · ${v.note}` : ''}</div>
                    </button>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '14px' }}>
                {session.download_mode !== 'view_only' && r.has_file && <Button kind="secondary" onClick={download}><i className="ti ti-download" />{session.download_mode === 'watermark' ? 'Download watermarked PDF' : 'Download'}</Button>}
                <Button kind="secondary" onClick={() => ask(r)}><i className="ti ti-message-question" />Ask the site about this record</Button>
                {note && <Notice kind="info">{note}</Notice>}
              </div>
            </>
          )}
        </div>
        <div style={{ flex: 1, background: C.bgSoft, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {!r ? null : !r.has_file ? <span style={muted}>This record has no file (it may be a paper original).</span>
            : !file ? <span style={muted}>Loading the file…</span>
            : file.is_pdf ? <iframe title="Record file" src={`${file.url}#toolbar=${session.download_mode === 'view_only' ? 0 : 1}`} style={{ width: '100%', height: '100%', border: 'none' }} />
            : isImage ? <img src={file.url} alt={r.title} style={{ maxWidth: '100%', maxHeight: '100%' }} />
            : <span style={muted}>This file type can&apos;t be shown here.{session.download_mode !== 'view_only' ? ' Use Download.' : ' Ask the site if you need it.'}</span>}
        </div>
      </div>
    </div>
  );
}

function AskDialog({ creds, record, onClose, onSent }: { creds: Creds; record?: Rec; onClose: () => void; onSent: () => Promise<void> }) {
  const [kind, setKind] = useState<'document' | 'clarification'>(record ? 'clarification' : 'document');
  const [subject, setSubject] = useState(record ? `About ${record.title}` : '');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ok = subject.trim().length >= 3;
  const send = async () => {
    setBusy(true); setError('');
    try { await call(creds, '/requests', { action: 'create', kind, subject, detail, record_id: record?.id ?? null }); await onSent(); }
    catch (e) { setError(message(e)); }
    setBusy(false);
  };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', fontFamily: FONT }}>
      <div role="dialog" aria-label="New request" style={{ background: C.bgCard, borderRadius: '20px', padding: '26px', width: '100%', maxWidth: '520px', boxShadow: '0 30px 60px -30px rgba(31,43,77,.5)' }}>
        <div style={{ fontSize: '18px', fontWeight: 700, color: C.text, marginBottom: '16px' }}>Ask the site</div>
        <Field label="Type">
          <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} style={inputStyle}>
            <option value="document">I need a document</option><option value="clarification">I need a clarification</option>
          </select>
        </Field>
        <Field label="Subject *" error={subject && !ok ? 'At least 3 characters' : undefined}><input aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value.slice(0, 300))} style={inputStyle} /></Field>
        <Field label="Details">{textarea(detail, setDetail, 'What do you need, and why?', 3, 4000)}</Field>
        <div style={{ fontSize: '12.5px', color: C.textSec, background: C.orangeLight, border: `1px solid ${C.peachBorder}`, borderRadius: '12px', padding: '10px 12px' }}>
          <b>What happens next:</b> the site sees your request straight away and answers here. If they share a record, it appears in your list.
        </div>
        {error && <div style={{ marginTop: '10px' }}><Notice kind="error">{error}</Notice></div>}
        <div style={{ display: 'flex', gap: '10px', marginTop: '18px', justifyContent: 'flex-end' }}>
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={send} disabled={!ok || busy}>{busy ? 'Sending…' : 'Send request'}</Button>
        </div>
      </div>
    </div>
  );
}
