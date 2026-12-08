"use client";
// Trinity chat (Part 42c). The server answers: Trinity looks facts up with read-only tools as the signed-in user,
// cites what it used as [R#] references, and the answer streams in. Chats are private working notes.
// Files dropped here go to Document Intake; Trinity never files, approves or rejects.
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError, apiFetch, authHeaders } from "../../lib/api/client";
import { C, DISPLAY, MONO, SANS, Dialog, Empty, ErrorLine, Spinner, btn, card, fmtDate, inputStyle, storeFile } from "./ui";

export type Study = { id: string; study_id: string; org_id: string };
type Source = { ref: string; kind: string; document_id: string | null; title: string; artifact_num: string | null; doc_ref: string | null; status: string | null; page?: number | null };
type Msg = { role: "user" | "ai"; text: string; prompt_version?: string; sources?: Source[]; lookups?: { tool: string }[] };
type ChatRow = { id: string; title: string; is_pinned: boolean; updated_at: string };
type Chat = ChatRow & { messages: Msg[] };
type Note = { kind: "intake"; text: string; ok: boolean };

const SUGGESTIONS = [
  "What is still missing for this study, by zone?",
  "Which sites are missing essential documents before activation?",
  "Does the latest ICF version match the latest protocol amendment?",
  "What would an inspector ask about first, and why?",
];

// Same rules as the server (lib/api/trinity-tools.ts): [R3], [R3, R5] and ranges [R3–R6].
const CITATION = /\[R\d+(?:\s*(?:[-–—]|,)\s*R?\d+)*\]/;
function expandCitation(c: string): string[] {
  const out: string[] = [];
  for (const part of c.slice(1, -1).split(",")) {
    const m = /^\s*R?(\d+)\s*(?:[-–—]\s*R?(\d+))?\s*$/.exec(part);
    if (!m) continue;
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    for (let n = a; n <= Math.min(b, a + 99); n++) out.push(`R${n}`);
  }
  return out;
}

// A filed record opens in the viewer; an expected (not yet filed) record opens the Navigator; a finding opens TMF Health.
// Part 66: a page reference opens the viewer at that page.
const recordLink = (study: Study, s: Source) => s.document_id ? `/platform/studies/${study.id}/navigator?doc=${s.document_id}${s.page ? `&page=${s.page}` : ""}`
  : s.kind === "expected" ? `/platform/studies/${study.id}/navigator` : s.kind === "finding" ? `/platform/studies/${study.id}/readiness` : null;

/** Answer text with **bold**, "- " lists and [R#] references turned into numbered links. */
function AnswerText({ text, sources, study }: { text: string; sources: Source[]; study: Study }) {
  const byRef = new Map(sources.map((s, i) => [s.ref, { s, n: i + 1 }]));
  const inline = (line: string, key: string) => line.split(new RegExp(`(\\*\\*[^*]+\\*\\*|${CITATION.source})`, "g")).map((part, i) => {
    const k = `${key}-${i}`;
    if (/^\*\*[^*]+\*\*$/.test(part)) return <b key={k}>{part.slice(2, -2)}</b>;
    if (new RegExp(`^${CITATION.source}$`).test(part)) {
      // References the model invented (not shown to it by a tool) are dropped, never shown as proof.
      return expandCitation(part).map((ref) => byRef.get(ref)).filter((h) => !!h).map((hit, j) => {
        const href = recordLink(study, hit!.s);
        const chip = <sup style={{ fontSize: "10px", fontWeight: 700, color: C.orangeDark, background: C.orangeLight, border: `1px solid ${C.orangeBorder}`, borderRadius: "5px", padding: "0 4px", margin: "0 1px" }}>{hit!.n}</sup>;
        return href ? <a key={`${k}-${j}`} href={href} target="_blank" rel="noreferrer" title={hit!.s.page ? `${hit!.s.title}, page ${hit!.s.page}` : hit!.s.title} style={{ textDecoration: "none" }}>{chip}</a> : <span key={`${k}-${j}`} title={hit!.s.page ? `${hit!.s.title}, page ${hit!.s.page}` : hit!.s.title}>{chip}</span>;
      });
    }
    return <span key={k}>{part}</span>;
  });
  const lines = text.split("\n");
  return (
    <div style={{ fontSize: "13px", lineHeight: 1.6, color: C.text }}>
      {lines.map((l, i) => {
        if (!l.trim()) return <div key={i} style={{ height: "6px" }} />;
        const bullet = /^\s*[-*]\s+(.*)$/.exec(l);
        const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(l);
        const heading = /^#{1,4}\s+(.*)$/.exec(l);
        if (heading) return <div key={i} style={{ fontWeight: 700, margin: "6px 0 2px" }}>{inline(heading[1], `${i}`)}</div>;
        if (bullet) return <div key={i} style={{ display: "flex", gap: "8px", paddingLeft: "4px" }}><span style={{ color: C.orange }}>•</span><span>{inline(bullet[1], `${i}`)}</span></div>;
        if (numbered) return <div key={i} style={{ display: "flex", gap: "8px", paddingLeft: "4px" }}><span style={{ color: C.textMuted, minWidth: "16px" }}>{numbered[1]}.</span><span>{inline(numbered[2], `${i}`)}</span></div>;
        return <div key={i}>{inline(l, `${i}`)}</div>;
      })}
    </div>
  );
}

function Sources({ sources, study }: { sources: Source[]; study: Study }) {
  if (!sources.length) return null;
  return (
    <div style={{ marginTop: "10px", borderTop: `1px solid ${C.border}`, paddingTop: "8px" }}>
      <div style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.06em", color: C.textMuted, textTransform: "uppercase", marginBottom: "5px" }}>Proof: open to check</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
        {sources.map((s, i) => {
          const href = recordLink(study, s);
          const body = (
            <span data-t3-chip="" style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "11px", color: C.textSec, border: `1px solid ${C.border}`, borderRadius: "7px", padding: "3px 8px", background: C.bgCard }}>
              <b style={{ color: C.orangeDark }}>{i + 1}</b>
              {s.artifact_num && <span style={{ fontFamily: MONO, color: C.textMuted }}>{s.artifact_num}</span>}
              <span style={{ maxWidth: "260px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.title}</span>
              {s.page ? <span style={{ fontFamily: MONO, color: C.textMuted }}>p. {s.page}</span> : null}
              {s.status && <span style={{ color: C.textMuted }}>· {s.status}</span>}
              {href && <i className="ti ti-external-link" style={{ fontSize: "11px", color: C.textFaint }} />}
            </span>
          );
          return href ? <a key={s.ref} href={href} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>{body}</a> : <span key={s.ref}>{body}</span>;
        })}
      </div>
    </div>
  );
}

function Feedback({ study, chatId, index }: { study: Study; chatId: string; index: number }) {
  const [rating, setRating] = useState<"up" | "down" | null>(null);
  const [asking, setAsking] = useState(false);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  async function send(r: "up" | "down", c: string | null) {
    setError("");
    try {
      await apiFetch(`/studies/${study.id}/trinity/chats/${chatId}/feedback`, { method: "POST", body: JSON.stringify({ message_index: index, rating: r, comment: c }) });
      setRating(r); setAsking(false);
    } catch (e) { setError((e as Error).message); }
  }
  const thumb = (r: "up" | "down", icon: string, title: string) => (
    <button title={title} aria-label={title} onClick={() => (r === "down" ? setAsking(true) : send("up", null))}
      style={{ background: "none", border: "none", cursor: "pointer", padding: "2px", color: rating === r ? C.orange : C.textFaint }}>
      <i className={`ti ${icon}`} style={{ fontSize: "14px" }} />
    </button>
  );
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "2px" }}>
      {thumb("up", "ti-thumb-up", "Helpful")}{thumb("down", "ti-thumb-down", "Not right")}
      {rating && <span style={{ fontSize: "10px", color: C.textMuted, marginLeft: "4px" }}>Thanks, noted</span>}
      {error && <span style={{ fontSize: "10px", color: C.redDark, marginLeft: "4px" }}>{error}</span>}
      {asking && (
        <Dialog title="What was wrong with this answer?" confirm="Send feedback" onCancel={() => setAsking(false)}
          body={<textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} maxLength={2000} placeholder="Optional: e.g. it named the wrong version" style={{ ...inputStyle, resize: "vertical" }} />}
          next="Your rating is saved with the answer and its Trinity version, so answer quality can be measured. Nothing in the TMF changes."
          onConfirm={() => send("down", comment.trim() || null)} />
      )}
    </span>
  );
}

export default function TrinityChat({ study, canUpload }: { study: Study; canUpload: boolean }) {
  const [chats, setChats] = useState<ChatRow[] | null>(null);
  const [chat, setChat] = useState<Chat | null>(null);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState<{ status: string; text: string; question: string } | null>(null);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Note[]>([]);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [archiving, setArchiving] = useState<ChatRow | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const base = `/studies/${study.id}/trinity/chats`;

  const loadList = useCallback(async () => {
    const r = await apiFetch<{ data: ChatRow[] }>(base);
    setChats(r.data);
    return r.data;
  }, [base]);

  const open = useCallback(async (id: string) => {
    setError(""); setNotes([]);
    try { setChat(await apiFetch<Chat>(`${base}/${id}`)); } catch (e) { setError((e as Error).message); }
  }, [base]);

  // A chat is created only when its first question is sent, so opening the page never leaves empty chats behind.
  const newChat = useCallback(() => { setError(""); setNotes([]); setChat(null); }, []);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setChat(null); setChats(null); setReady(false);
    loadList().then(async (l) => { if (l.length) await open(l[0].id); setReady(true); }).catch((e) => { setError((e as Error).message); setReady(true); });
  }, [loadList, open]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [chat?.messages.length, streaming?.text, notes.length]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || !ready || streaming) return;
    setInput(""); setError("");
    setStreaming({ status: "Thinking", text: "", question: q });
    try {
      let current = chat;
      if (!current) {
        current = await apiFetch<Chat>(base, { method: "POST" });
        setChat(current);
        setChats((l) => [current as Chat, ...(l ?? [])]);
      }
      const res = await fetch(`/api/v1${base}/${current.id}/messages`, {
        method: "POST", body: JSON.stringify({ text: q }),
        headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(await authHeaders()) },
      });
      if (!res.ok || !res.body) {
        const b = await res.json().catch(() => null);
        throw new ApiClientError(res.status, b?.error?.code ?? "internal", b?.error?.message ?? "Trinity could not answer. Try again.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let cut: number;
        while ((cut = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
          const ev = /^event: (\w+)/m.exec(frame)?.[1];
          const raw = /^data: (.*)$/m.exec(frame)?.[1];
          if (!ev || raw == null) continue;
          const data = JSON.parse(raw);
          if (ev === "status") setStreaming((s) => s && { ...s, status: data.text });
          else if (ev === "delta") setStreaming((s) => s && { ...s, status: "", text: s.text + data.text });
          else if (ev === "reset") setStreaming((s) => s && { ...s, status: "Thinking", text: "" });
          else if (ev === "done") { setChat(data); setChats((l) => (l ?? []).map((c) => (c.id === data.id ? { ...c, title: data.title, updated_at: data.updated_at } : c))); }
          else if (ev === "error") throw new Error(data.message);
        }
      }
    } catch (e) {
      setError((e as Error).message);
      setInput(q);
    } finally {
      setStreaming(null);
    }
  }

  // A dropped file is received in Document Intake (server re-hash), with an AI record-type suggestion when that is on.
  async function toIntake(files: FileList | File[]) {
    for (const file of Array.from(files)) {
      try {
        const { path, hash } = await storeFile(`${study.org_id}/${study.study_id}`, file);
        const item = await apiFetch<{ id: string; verification_status: string; duplicate_status?: string; duplicate_reason?: string }>(`/studies/${study.id}/intake`, {
          method: "POST", body: JSON.stringify({ file_path: path, file_name: file.name, file_type: file.type || null, file_size_bytes: file.size, file_hash: hash }),
        });
        let suggested = false;
        if (/\.pdf$/i.test(file.name) && item.verification_status === "verified") {
          suggested = await apiFetch(`/studies/${study.id}/intake/${item.id}/ai`, { method: "POST", body: JSON.stringify({ feature: "classification" }) }).then(() => true, () => false);
        }
        const problem = item.verification_status !== "verified" ? ` The integrity check said "${item.verification_status}". Reject it in Document Intake and add it again.`
          : item.duplicate_status === "blocked" ? ` ${item.duplicate_reason ?? "It duplicates a filed record."}` : "";
        setNotes((n) => [...n, { kind: "intake", ok: !problem, text: `${file.name} was sent to Document Intake${suggested ? " with an AI record-type suggestion" : ""}.${problem} Someone with filing rights indexes and files it there; it then goes through QC.` }]);
      } catch (e) {
        setNotes((n) => [...n, { kind: "intake", ok: false, text: `${file.name} could not be sent to Document Intake: ${(e as Error).message}` }]);
      }
    }
  }

  const pinned = (chats ?? []).filter((c) => c.is_pinned);
  const recent = (chats ?? []).filter((c) => !c.is_pinned);
  const row = (c: ChatRow) => (
    <div key={c.id} data-t3-hover="" onClick={() => open(c.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && open(c.id)}
      style={{ display: "flex", alignItems: "center", gap: "6px", padding: "7px 9px", borderRadius: "8px", cursor: "pointer", border: "1px solid transparent",
        background: chat?.id === c.id ? C.orangeLight : "transparent", borderLeft: `2px solid ${chat?.id === c.id ? C.orange : "transparent"}` }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: "12px", color: chat?.id === c.id ? C.orangeDark : C.textSec, fontWeight: chat?.id === c.id ? 600 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title || "New conversation"}</div>
        <div style={{ fontSize: "10px", color: C.textFaint }}>{fmtDate(c.updated_at)}</div>
      </div>
      <button title={c.is_pinned ? "Unpin" : "Pin"} aria-label={c.is_pinned ? "Unpin" : "Pin"} onClick={async (e) => { e.stopPropagation(); await apiFetch(`${base}/${c.id}`, { method: "PATCH", body: JSON.stringify({ is_pinned: !c.is_pinned }) }).catch((x) => setError(x.message)); loadList(); }}
        style={{ background: "none", border: "none", cursor: "pointer", color: c.is_pinned ? C.orange : C.textFaint, padding: "2px" }}><i className={`ti ${c.is_pinned ? "ti-pinned-filled" : "ti-pin"}`} style={{ fontSize: "13px" }} /></button>
      <button title="Rename" aria-label="Rename" onClick={(e) => { e.stopPropagation(); setRenaming({ id: c.id, title: c.title }); }} style={{ background: "none", border: "none", cursor: "pointer", color: C.textFaint, padding: "2px" }}><i className="ti ti-pencil" style={{ fontSize: "13px" }} /></button>
      <button title="Archive" aria-label="Archive" onClick={(e) => { e.stopPropagation(); setArchiving(c); }} style={{ background: "none", border: "none", cursor: "pointer", color: C.textFaint, padding: "2px" }}><i className="ti ti-archive" style={{ fontSize: "13px" }} /></button>
    </div>
  );

  const messages = chat?.messages ?? [];
  const fresh = messages.filter((m) => m.role === "user").length === 0 && !streaming;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "250px 1fr", gap: "14px", minHeight: "calc(100vh - 230px)" }}>
      <aside style={card({ padding: "10px", display: "flex", flexDirection: "column", gap: "4px", overflowY: "auto", maxHeight: "calc(100vh - 230px)" })}>
        <button onClick={newChat} style={btn("primary", { justifyContent: "center", marginBottom: "6px" })}><i className="ti ti-plus" />New chat</button>
        {chats === null ? <div style={{ padding: "12px", color: C.textMuted, fontSize: "12px" }}><Spinner /> Loading chats…</div> : (
          <>
            {pinned.length > 0 && <div style={{ fontSize: "9px", fontWeight: 700, letterSpacing: "0.08em", color: C.textFaint, padding: "6px 9px 2px" }}>PINNED</div>}
            {pinned.map(row)}
            {recent.length > 0 && <div style={{ fontSize: "9px", fontWeight: 700, letterSpacing: "0.08em", color: C.textFaint, padding: "6px 9px 2px" }}>RECENT</div>}
            {recent.map(row)}
          </>
        )}
        <div style={{ marginTop: "auto", fontSize: "10px", color: C.textFaint, padding: "8px 6px 2px" }}>Chats are private to you. Archived chats are hidden, not deleted.</div>
      </aside>

      <section style={card({ padding: 0, display: "flex", flexDirection: "column", overflow: "hidden", border: `1px solid ${dragOver ? C.orange : C.border}` })}
        onDragOver={(e) => { if (canUpload) { e.preventDefault(); setDragOver(true); } }} onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); if (canUpload && e.dataTransfer.files.length) toIntake(e.dataTransfer.files); }}>
        <div style={{ flex: 1, overflowY: "auto", padding: "18px 20px", maxHeight: "calc(100vh - 330px)" }}>
          {!ready && !error && <div style={{ color: C.textMuted, fontSize: "12px" }}><Spinner /> Opening chat…</div>}
          {fresh && ready && (
            <div style={{ maxWidth: "620px", margin: "10px auto 18px", textAlign: "center" }}>
              <div style={{ fontFamily: DISPLAY, fontSize: "18px", fontWeight: 600, color: C.text }}>Ask Trinity about {study.study_id}</div>
              <div style={{ fontSize: "12px", color: C.textMuted, margin: "6px 0 14px" }}>Trinity looks things up in this study&apos;s TMF (records, document text, QC history, TMF Health and the protocol) and links every fact to its record. It only sees what you can see.</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                {SUGGESTIONS.map((s) => <button key={s} data-t3-chip="" onClick={() => ask(s)} style={{ ...btn(), justifyContent: "flex-start", textAlign: "left", fontWeight: 400, lineHeight: 1.4 }}>{s}</button>)}
              </div>
            </div>
          )}
          {messages.map((m, i) => {
            if (i === 0 && m.role === "ai" && !m.prompt_version) return fresh ? null : <div key={i} style={{ fontSize: "12px", color: C.textMuted, marginBottom: "12px" }}>{m.text}</div>;
            if (m.role === "user") return (
              <div key={i} style={{ display: "flex", justifyContent: "flex-end", margin: "10px 0" }}>
                <div style={{ maxWidth: "75%", background: C.navy, color: C.white, borderRadius: "12px 12px 3px 12px", padding: "9px 13px", fontSize: "13px", whiteSpace: "pre-wrap" }}>{m.text}</div>
              </div>
            );
            return (
              <div key={i} style={{ margin: "10px 0 16px", maxWidth: "88%" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px" }}>
                  <img src="/favicon.ico" alt="" style={{ width: "20px", height: "20px", objectFit: "contain", flexShrink: 0 }} />
                  <span style={{ fontSize: "12px", fontWeight: 600, color: C.text }}>Trinity</span>
                  {m.lookups && m.lookups.length > 0 && <span style={{ fontSize: "10px", color: C.textMuted }}>· checked {m.lookups.length} {m.lookups.length === 1 ? "source" : "sources"}</span>}
                </div>
                <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: "3px 12px 12px 12px", padding: "11px 14px" }}>
                  <AnswerText text={m.text} sources={m.sources ?? []} study={study} />
                  <Sources sources={m.sources ?? []} study={study} />
                </div>
                {m.prompt_version && (
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "4px", fontSize: "10px", color: C.textFaint }}>
                    <span>Trinity AI answers from TMF data. Check before acting.</span>
                    {chat && <Feedback study={study} chatId={chat.id} index={i} />}
                  </div>
                )}
              </div>
            );
          })}
          {streaming && (
            <>
              <div style={{ display: "flex", justifyContent: "flex-end", margin: "10px 0" }}>
                <div style={{ maxWidth: "75%", background: C.navy, color: C.white, borderRadius: "12px 12px 3px 12px", padding: "9px 13px", fontSize: "13px", whiteSpace: "pre-wrap" }}>{streaming.question}</div>
              </div>
              <div style={{ margin: "10px 0 16px", maxWidth: "88%" }}>
                <div style={{ fontSize: "12px", fontWeight: 600, color: C.text, marginBottom: "4px" }}>Trinity</div>
                <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: "3px 12px 12px 12px", padding: "11px 14px" }}>
                  {streaming.text ? <div style={{ fontSize: "13px", lineHeight: 1.6, whiteSpace: "pre-wrap", color: C.text }}>{streaming.text.replace(new RegExp(CITATION.source, "g"), "")}<span style={{ animation: "t3blink 1s infinite", color: C.orange }}>▍</span></div>
                    : <div style={{ fontSize: "12px", color: C.textMuted }}><Spinner size={12} /> {streaming.status || "Thinking"}…</div>}
                  {streaming.text && streaming.status && <div style={{ fontSize: "11px", color: C.textMuted, marginTop: "6px" }}><Spinner size={11} /> {streaming.status}…</div>}
                </div>
              </div>
            </>
          )}
          {notes.map((n, i) => (
            <div key={`n${i}`} style={{ margin: "8px 0", fontSize: "12px", color: n.ok ? C.greenDark : C.redDark, background: n.ok ? C.greenLight : C.redLight, border: `1px solid ${n.ok ? C.green : C.red}`, borderRadius: "8px", padding: "8px 11px" }}>
              <i className={`ti ${n.ok ? "ti-inbox" : "ti-alert-triangle"}`} /> {n.text}{" "}
              {n.ok && <a href={`/platform/studies/${study.id}/intake`} target="_blank" rel="noreferrer" style={{ color: C.orangeDark, fontWeight: 600 }}>Open Document Intake</a>}
            </div>
          ))}
          <ErrorLine text={error} />
          <div ref={end} />
        </div>

        <div style={{ borderTop: `1px solid ${C.border}`, padding: "12px 14px", background: C.bgCard }}>
          <div style={{ display: "flex", gap: "8px", alignItems: "flex-end" }}>
            {canUpload && (
              <>
                <input ref={fileInput} type="file" multiple hidden onChange={(e) => { if (e.target.files?.length) toIntake(e.target.files); e.target.value = ""; }} />
                <button title="Send files to Document Intake" aria-label="Send files to Document Intake" onClick={() => fileInput.current?.click()} style={btn("ghost", { padding: "9px" })}><i className="ti ti-paperclip" style={{ fontSize: "15px" }} /></button>
              </>
            )}
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={2} maxLength={4000} disabled={!ready || !!streaming}
              placeholder={`Ask about ${study.study_id} · Enter to send, Shift+Enter for a new line`}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(input); } }}
              style={{ ...inputStyle, resize: "none", fontFamily: SANS, flex: 1 }} />
            <button onClick={() => ask(input)} disabled={!input.trim() || !ready || !!streaming} aria-label="Send"
              style={btn("primary", { padding: "10px 14px", opacity: !input.trim() || !ready || streaming ? 0.5 : 1 })}><i className="ti ti-send" /></button>
          </div>
          <div style={{ fontSize: "10px", color: C.textFaint, marginTop: "6px" }}>
            Trinity reads the TMF as you; it cannot file, approve or change anything.{canUpload ? " Drop files here to send them to Document Intake." : ""}
          </div>
        </div>
      </section>

      {renaming && (
        <Dialog title="Rename chat" confirm="Save" onCancel={() => setRenaming(null)}
          body={<input value={renaming.title} onChange={(e) => setRenaming({ ...renaming, title: e.target.value })} maxLength={120} style={inputStyle} />}
          onConfirm={async () => {
            if (!renaming.title.trim()) throw new Error("Give the chat a name");
            await apiFetch(`${base}/${renaming.id}`, { method: "PATCH", body: JSON.stringify({ title: renaming.title.trim() }) });
            setRenaming(null); await loadList();
            if (chat?.id === renaming.id) setChat({ ...chat, title: renaming.title.trim() });
          }} />
      )}
      {archiving && (
        <Dialog title={`Archive "${archiving.title}"?`} confirm="Archive" onCancel={() => setArchiving(null)}
          next="The chat leaves your list. It is kept, not deleted."
          onConfirm={async () => {
            await apiFetch(`${base}/${archiving.id}`, { method: "PATCH", body: JSON.stringify({ archived: true }) });
            const id = archiving.id; setArchiving(null);
            const l = await loadList();
            if (chat?.id === id) { if (l.length) open(l[0].id); else newChat(); }
          }} />
      )}
    </div>
  );
}
