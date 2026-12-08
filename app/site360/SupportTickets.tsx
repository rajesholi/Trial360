'use client';
// Part 62d (D213): Site360 support tickets. The form sends a ticket through /api/v1/site360/tickets (the server sets
// who, when, the site and the status, and emails the support team). Below it, the site's tickets with their status
// and the support team's replies, read through RLS (the organisation's own tickets only).
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { apiFetch } from '../../lib/api/client';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', line: '#E3E6EE', lineSoft: '#EEF0F5',
  orange: '#C9470A', peach: '#FDF3EC', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC',
  amber: '#93590A', amberBg: '#FFF4E0', blue: '#2349A8', blueBg: '#EAF0FD', grey: '#4A5370', greyBg: '#EEF0F5', white: '#FFFFFF',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const primaryBtn = (off = false): React.CSSProperties => ({ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '10px 20px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap' });
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '14px', fontFamily: FONT, padding: '9px 12px', border: '1px solid #CBD0DB', borderRadius: '12px', background: C.white, color: C.ink };
const labelStyle: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: 700, color: C.ink, margin: '12px 0 5px' };
const hint: React.CSSProperties = { fontSize: '12px', color: C.inkFaint, marginTop: '4px' };

type Ticket = { id: string; title: string | null; description: string | null; priority: string | null; status: string | null; replies: string | null; created_by_email: string | null; created_at: string; resolved_at: string | null };
type Reply = { when: string; who: string; text: string };
const PRIORITIES = ['Low', 'Medium', 'High'] as const;

const STATUS_TONE: Record<string, [string, string]> = { Open: [C.blue, C.blueBg], 'In progress': [C.amber, C.amberBg], Resolved: [C.green, C.greenBg] };
const PRIORITY_TONE: Record<string, [string, string]> = { High: [C.red, C.redBg], Medium: [C.amber, C.amberBg], Low: [C.grey, C.greyBg] };
const pill = (text: string, [color, bg]: [string, string]) => <span style={{ fontSize: '12px', fontWeight: 600, color, background: bg, borderRadius: '999px', padding: '3px 10px', whiteSpace: 'nowrap' }}>{text}</span>;
const when = (d: string) => new Date(d).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

// Replies are stored as lines "[YYYY-MM-DD HH:MM:SS UTC - email (Site360 Support)]: text" by the admin route.
// The support person's email is not shown to the site; they see "Trial360 support".
function parseReplies(raw: string | null): Reply[] {
  return (raw ?? '').split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) UTC - [^\]]*\]:\s*(.*)$/);
    return m ? { when: when(`${m[1].replace(' ', 'T')}Z`), who: 'Trial360 support', text: m[2] } : { when: '', who: 'Trial360 support', text: line };
  });
}

export default function SupportTickets() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>('Medium');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('site360_support_tickets')
      .select('id, title, description, priority, status, replies, created_by_email, created_at, resolved_at')
      .order('created_at', { ascending: false }).limit(200);
    if (error) { setLoadError(error.message); return; }
    setLoadError(''); setTickets((data ?? []) as Ticket[]);
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const titleOk = title.trim().length >= 3;
  const descOk = description.trim().length >= 10;
  const canSend = titleOk && descOk && !busy;

  async function submit() {
    if (!canSend) return;
    setBusy(true); setErr(''); setNotice('');
    try {
      await apiFetch('/site360/tickets', { method: 'POST', body: JSON.stringify({ title: title.trim(), description: description.trim(), priority }) });
      await load();
      setTitle(''); setDescription(''); setPriority('Medium');
      setNotice(`Ticket sent: "${title.trim()}". The Trial360 support team has been told and will reply here.`);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const openCount = (tickets ?? []).filter((t) => t.status !== 'Resolved').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', fontFamily: FONT }}>
      <div>
        <div style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.ink }}>Support</div>
        <div style={{ fontSize: '14px', color: C.inkSoft, marginTop: '4px' }}>Ask the Trial360 support team for help with Site360. Your site&apos;s tickets and our replies are listed below.</div>
      </div>

      {notice && <div role="status" style={{ fontSize: '13px', color: C.green, background: C.greenBg, borderRadius: '12px', padding: '10px 14px' }}>{notice}</div>}

      <div style={{ ...card, padding: '20px 22px' }}>
        <div style={{ fontSize: '16px', fontWeight: 700, color: C.ink }}>New ticket</div>
        <label htmlFor="tk-title" style={labelStyle}>Subject</label>
        <input id="tk-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="For example: Can't upload a document to the ISF" style={inputStyle} />
        {title && !titleOk && <div style={{ ...hint, color: C.red }}>At least 3 characters.</div>}
        <label htmlFor="tk-desc" style={labelStyle}>Description</label>
        <textarea id="tk-desc" rows={5} value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)}
          placeholder="What were you doing, what happened, and which study or page it was on. Please don't include participant names or other personal health information."
          style={{ ...inputStyle, resize: 'vertical' }} />
        {description && !descOk ? <div style={{ ...hint, color: C.red }}>At least 10 characters.</div> : <div style={hint}>{description.length} / 5000</div>}
        <label htmlFor="tk-priority" style={labelStyle}>Priority</label>
        <select id="tk-priority" value={priority} onChange={(e) => setPriority(e.target.value as (typeof PRIORITIES)[number])} style={{ ...inputStyle, width: '220px' }}>
          {PRIORITIES.map((p) => <option key={p} value={p}>{p}{p === 'High' ? ' (work is blocked)' : ''}</option>)}
        </select>
        <div style={{ fontSize: '13px', color: C.inkSoft, background: C.peach, borderRadius: '12px', padding: '10px 12px', marginTop: '16px' }}>
          <strong>What happens next:</strong> the ticket is saved with your name and the time, the Trial360 support team is emailed, and their replies and the ticket&apos;s status appear in the list below.
        </div>
        {err && <div role="alert" style={{ marginTop: '10px', fontSize: '13px', color: C.red, background: C.redBg, borderRadius: '12px', padding: '10px 12px' }}>{err}</div>}
        <div style={{ marginTop: '14px' }}>
          <button onClick={() => void submit()} disabled={!canSend} style={primaryBtn(!canSend)}>{busy ? 'Sending...' : 'Send ticket'}</button>
        </div>
      </div>

      <div>
        <div style={{ fontSize: '16px', fontWeight: 700, color: C.ink, marginBottom: '10px' }}>
          Your site&apos;s tickets{tickets && tickets.length > 0 ? ` (${openCount} open)` : ''}
        </div>
        {loadError ? <div role="alert" style={{ ...card, padding: '16px', color: C.red, fontSize: '14px' }}>Could not load tickets: {loadError}</div>
          : tickets === null ? <div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>Loading tickets...</div>
          : tickets.length === 0 ? <div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>No tickets yet. Tickets your site sends will appear here.</div>
          : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {tickets.map((t) => {
                const replies = parseReplies(t.replies);
                const isOpen = !!open[t.id];
                return (
                  <div key={t.id} style={{ ...card, padding: 0, overflow: 'hidden' }}>
                    <button onClick={() => setOpen((o) => ({ ...o, [t.id]: !o[t.id] }))} aria-expanded={isOpen}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 18px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: FONT }}>
                      <i className={`ti ${isOpen ? 'ti-chevron-down' : 'ti-chevron-right'}`} aria-hidden="true" style={{ fontSize: '16px', color: C.inkFaint }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '14px', fontWeight: 650, color: C.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</div>
                        <div style={{ fontSize: '12.5px', color: C.inkFaint, marginTop: '2px' }}>
                          {when(t.created_at)} · {t.created_by_email || 'Unknown'} · {replies.length === 1 ? '1 reply' : `${replies.length} replies`}
                        </div>
                      </div>
                      {pill(t.priority || 'Medium', PRIORITY_TONE[t.priority || 'Medium'] ?? PRIORITY_TONE.Medium)}
                      {pill(t.status || 'Open', STATUS_TONE[t.status || 'Open'] ?? STATUS_TONE.Open)}
                    </button>
                    {isOpen && (
                      <div style={{ borderTop: `1px solid ${C.lineSoft}`, padding: '14px 18px 16px 46px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <div style={{ fontSize: '13.5px', color: C.inkSoft, whiteSpace: 'pre-wrap' }}>{t.description}</div>
                        {replies.length === 0
                          ? <div style={{ fontSize: '13px', color: C.inkFaint }}>No reply yet.</div>
                          : replies.map((r, i) => (
                            <div key={i} style={{ background: C.lineSoft, borderRadius: '12px', padding: '10px 12px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 700, color: C.ink }}>{r.who}{r.when ? <span style={{ fontWeight: 500, color: C.inkFaint }}> · {r.when}</span> : null}</div>
                              <div style={{ fontSize: '13.5px', color: C.inkSoft, marginTop: '3px', whiteSpace: 'pre-wrap' }}>{r.text}</div>
                            </div>
                          ))}
                        {t.status === 'Resolved' && t.resolved_at && <div style={{ fontSize: '12.5px', color: C.green }}>Resolved {when(t.resolved_at)}. If the problem comes back, send a new ticket.</div>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
      </div>
    </div>
  );
}
