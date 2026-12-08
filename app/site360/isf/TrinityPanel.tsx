'use client';
// Part 67d (docs/part67-plan.md): Ask Trinity on the ISF. Read-only questions about this study's ISF at this site;
// every answer links to the record and page it came from. Calls /api/v1/isf/trinity (server does the look-ups as
// the user). Off until the PI or ISF owner switches it on in Settings.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { apiFetch } from '../../../lib/api/client';
import { Badge, Button, C, FONT, Notice, SHADOW, card, errorText, fmtDateTime, h1, isfApi, isManager, muted, type Me, type Site, type Study } from './ui';

type Source = { ref: string; document_id: string | null; title: string; artifact_num: string | null; status: string | null; page: number | null };
type Msg = { seq: number; role: 'user' | 'ai'; text: string; sources: Source[]; guard: string | null; created_at: string };
type ChatRow = { id: string; title: string; message_count: number; updated_at: string };
type Chat = ChatRow & { messages: Msg[] };
type Overview = { enabled: boolean; allowance: 'ok' | 'low' | 'used_up' | null; chats: ChatRow[] };

const EXAMPLES = [
  'When does the current IRB approval expire?',
  'Which training records expire in the next 60 days?',
  'What does the protocol say about reporting SAEs to the sponsor?',
  'Which records are still waiting for review?',
];

/** Answer text with its [R#] references turned into small numbered links to the cited record and page. */
function AnswerText({ text, sources, open }: { text: string; sources: Source[]; open: (s: Source) => void }) {
  const byRef = new Map(sources.map((s) => [s.ref, s]));
  const parts = text.split(/(\[R\d+\])/g);
  return (
    <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>
      {parts.map((p, i) => {
        const m = /^\[(R\d+)\]$/.exec(p);
        if (!m) return <span key={i}>{p}</span>;
        const s = byRef.get(m[1]);
        if (!s) return null;   // a reference with no source behind it is not shown
        return (
          <button key={i} onClick={() => open(s)} title={`${s.artifact_num ?? ''} ${s.title}${s.page ? ` · page ${s.page}` : ''}`}
            style={{ border: 'none', background: C.orangeLight, color: C.orange, borderRadius: '999px', padding: '0 7px', margin: '0 2px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', fontFamily: FONT, verticalAlign: 'baseline' }}>
            {m[1].slice(1)}
          </button>
        );
      })}
    </div>
  );
}

export default function TrinityPanel({ site, study, me, openRecord, goSettings }: {
  site: Site; study: Study; me: Me; openRecord: (recordId: string, page: number | null) => void; goSettings: () => void;
}) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [chat, setChat] = useState<Chat | null>(null);
  const [text, setText] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const q = `site_id=${site.id}&study_id=${study.id}`;

  const load = useCallback(async () => {
    try { setOverview(await isfApi<Overview>(`/trinity?${q}`)); } catch (e) { setError(errorText(e)); }
  }, [q]);
  useEffect(() => { load(); }, [load]); // eslint-disable-line react-hooks/set-state-in-effect
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [chat?.messages.length, asking]);

  const openChat = async (id: string) => {
    setError('');
    try { setChat(await isfApi<Chat>(`/trinity/chats/${id}?${q}`)); } catch (e) { setError(errorText(e)); }
  };
  const ask = async (question = text) => {
    const t = question.trim();
    if (!t || asking) return;
    setAsking(true); setError('');
    try {
      const c = chat ?? await isfApi<Chat>('/trinity', { site_id: site.id, study_id: study.id });
      setChat({ ...c, messages: [...c.messages, { seq: c.message_count + 1, role: 'user', text: t, sources: [], guard: null, created_at: new Date().toISOString() }] });
      setText('');
      setChat(await isfApi<Chat>(`/trinity/chats/${c.id}/messages`, { site_id: site.id, study_id: study.id, text: t }));
      await load();
    } catch (e) {
      setError(errorText(e));
      if (chat) await openChat(chat.id);
    } finally { setAsking(false); }
  };
  const rate = async (seq: number, rating: 'up' | 'down') => {
    if (!chat) return;
    try { await isfApi(`/trinity/chats/${chat.id}/feedback`, { site_id: site.id, study_id: study.id, seq, rating }); setRated((r) => ({ ...r, [seq]: rating })); }
    catch (e) { setError(errorText(e)); }
  };
  const [rated, setRated] = useState<Record<number, 'up' | 'down'>>({});
  const remove = async (id: string) => {
    try { await apiFetch(`/isf/trinity/chats/${id}?${q}`, { method: 'DELETE' }); if (chat?.id === id) setChat(null); await load(); }
    catch (e) { setError(errorText(e)); }
  };

  if (!overview) return <div style={muted}>{error || 'Loading…'}</div>;

  if (!overview.enabled) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '720px' }}>
        <div style={h1}>Ask Trinity</div>
        <div style={card()}>
          <div style={{ fontSize: '14px', color: C.text, fontWeight: 600, marginBottom: '6px' }}>Ask questions about this ISF and get answers that link to the record and page</div>
          <div style={{ fontSize: '13px', color: C.textSec, lineHeight: 1.55 }}>
            Trinity reads the Approved records of this ISF, never participant consent forms or unblinding records, and only
            what you are allowed to open. It can&apos;t file, approve, sign or change anything. Ask Trinity is off for this site.
          </div>
          <div style={{ marginTop: '12px' }}>
            {isManager(me.role)
              ? <Button onClick={goSettings}>Open Settings to switch it on</Button>
              : <span style={muted}>Only the PI or the ISF owner can switch it on.</span>}
          </div>
        </div>
      </div>
    );
  }

  const chip: CSSProperties = { border: `1px solid ${C.border}`, background: C.bgCard, borderRadius: '999px', padding: '7px 13px', fontSize: '12.5px', color: C.textSec, cursor: 'pointer', fontFamily: FONT, textAlign: 'left' };
  return (
    <div style={{ display: 'flex', gap: '16px', height: '100%', minHeight: '520px', fontFamily: FONT }}>
      {/* Conversations */}
      <div style={{ ...card({ padding: '14px' }), width: '240px', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: '6px', overflowY: 'auto' }}>
        <Button small onClick={() => { setChat(null); setError(''); }}>New question</Button>
        <div style={{ fontSize: '11px', fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: '.07em', margin: '10px 4px 2px' }}>Your conversations</div>
        {overview.chats.length === 0 && <div style={{ ...muted, padding: '4px' }}>None yet.</div>}
        {overview.chats.map((c) => (
          <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '4px', borderRadius: '12px', background: chat?.id === c.id ? C.orangeLight : 'transparent' }}>
            <button onClick={() => openChat(c.id)} title={fmtDateTime(c.updated_at)}
              style={{ flex: 1, border: 'none', background: 'none', textAlign: 'left', padding: '8px 10px', fontSize: '13px', color: chat?.id === c.id ? C.orange : C.textSec, fontWeight: chat?.id === c.id ? 700 : 500, cursor: 'pointer', fontFamily: FONT, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {c.title}
            </button>
            <button onClick={() => remove(c.id)} aria-label={`Remove ${c.title}`} title="Remove from your list"
              style={{ border: 'none', background: 'none', color: C.grey, cursor: 'pointer', padding: '4px 8px' }}><i className="ti ti-x" /></button>
          </div>
        ))}
      </div>

      {/* Questions and answers */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={h1}>Ask Trinity</div>
          <Badge text="Read only" color={C.blue} bg={C.blueLight} />
          {overview.allowance === 'low' && <Badge text="AI allowance running low" color={C.amberDark} bg={C.amberLight} />}
        </div>
        {overview.allowance === 'used_up' && <Notice kind="warn">Your organisation has used this month&apos;s AI allowance. Contact Trial360 support to raise it.</Notice>}
        {error && <Notice kind="error" onClose={() => setError('')}>{error}</Notice>}

        <div style={{ ...card(), flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {!chat?.messages.length && (
            <div>
              <div style={{ fontSize: '14px', color: C.text, fontWeight: 600 }}>Ask about this ISF</div>
              <div style={{ fontSize: '12.5px', color: C.textSec, margin: '4px 0 12px' }}>
                Answers come only from this ISF&apos;s records and link to the page they came from. If the ISF doesn&apos;t hold the answer, Trinity says so.
                Participant consent forms and unblinding records are never read.
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {EXAMPLES.map((e) => <button key={e} style={chip} onClick={() => ask(e)} disabled={asking}>{e}</button>)}
              </div>
            </div>
          )}
          {chat?.messages.map((m) => m.role === 'user' ? (
            <div key={m.seq} style={{ alignSelf: 'flex-end', maxWidth: '80%', background: C.navy, color: C.white, borderRadius: '16px 16px 4px 16px', padding: '10px 14px', fontSize: '13.5px', whiteSpace: 'pre-wrap' }}>{m.text}</div>
          ) : (
            <div key={m.seq} style={{ alignSelf: 'flex-start', maxWidth: '88%', background: C.bgSoft, border: `1px solid ${C.border}`, borderRadius: '16px 16px 16px 4px', padding: '12px 14px', fontSize: '13.5px', color: C.text }}>
              <AnswerText text={m.text} sources={m.sources} open={(s) => s.document_id && openRecord(s.document_id, s.page)} />
              {m.sources.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '10px', paddingTop: '8px', borderTop: `1px solid ${C.divider}` }}>
                  {m.sources.map((s) => (
                    <button key={s.ref} onClick={() => s.document_id && openRecord(s.document_id, s.page)}
                      style={{ display: 'flex', alignItems: 'center', gap: '8px', border: 'none', background: 'none', padding: '2px 0', cursor: 'pointer', fontFamily: FONT, fontSize: '12px', color: C.textSec, textAlign: 'left' }}>
                      <span style={{ background: C.orangeLight, color: C.orange, borderRadius: '999px', padding: '0 7px', fontWeight: 700, fontSize: '11px' }}>{s.ref.slice(1)}</span>
                      <i className="ti ti-file-text" style={{ color: C.blue }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.artifact_num ? `${s.artifact_num} · ` : ''}{s.title}</span>
                      {s.page && <span style={{ fontWeight: 700, color: C.orange }}>p. {s.page}</span>}
                    </button>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: '6px', marginTop: '8px', alignItems: 'center' }}>
                <span style={{ ...muted, fontSize: '11px' }}>AI answer · check the source before you rely on it</span>
                {(['up', 'down'] as const).map((r) => (
                  <button key={r} onClick={() => rate(m.seq, r)} aria-label={r === 'up' ? 'Helpful' : 'Not helpful'} aria-pressed={rated[m.seq] === r}
                    style={{ marginLeft: r === 'up' ? 'auto' : 0, border: 'none', background: rated[m.seq] === r ? C.orangeLight : 'none', borderRadius: '999px', padding: '2px 6px', cursor: 'pointer', color: rated[m.seq] === r ? C.orange : C.grey }}>
                    <i className={`ti ti-thumb-${r}`} />
                  </button>
                ))}
              </div>
            </div>
          ))}
          {asking && <div style={{ ...muted, display: 'flex', alignItems: 'center', gap: '8px' }}><i className="ti ti-loader-2" style={{ color: C.brand }} />Trinity is looking through the ISF…</div>}
          <div ref={endRef} />
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', background: C.bgCard, border: `1px solid ${C.borderSec}`, borderRadius: '18px', padding: '8px 8px 8px 14px', boxShadow: SHADOW }}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} rows={2} placeholder="Ask about this ISF, e.g. which approvals expire this quarter?"
            aria-label="Your question"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }}
            style={{ flex: 1, border: 'none', outline: 'none', resize: 'none', fontFamily: FONT, fontSize: '14px', color: C.text, background: 'transparent' }} />
          <Button onClick={() => ask()} disabled={asking || !text.trim() || overview.allowance === 'used_up'}>{asking ? 'Asking…' : 'Ask'}</Button>
        </div>
      </div>
    </div>
  );
}
