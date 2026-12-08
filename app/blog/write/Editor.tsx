"use client";
// Part 38: write a post in Markdown with a live preview; save, send for review, publish, unpublish, delete, history.
// Every rule here is checked again by the API and the database (blog_posts_guard).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { apiFetch, authHeaders } from "../../../lib/api/client";
import { useUnsavedChanges } from "../../../lib/unsaved";
import { PROSE_CSS, STATUS_LABEL, readingMinutes, renderMarkdown, slugify, type BlogAuthor, type BlogPost, type BlogRole, type BlogStatus } from "../../../lib/blog";
import { proseCss } from "../theme";
import { C, FONT, MONO, SERIF, badge, btn, input, label, when } from "./ui";

type Draft = { title: string; slug: string; summary: string; tags: string; cover: string; body: string; author_id: string };
type Revision = { id: string; row_version: number; status: BlogStatus; title: string; summary: string; body_md: string; created_at: string; changed_by_email: string | null };
type Mode = "write" | "split" | "preview";
type Confirm = null | "publish" | "unpublish" | "review" | "delete";

const EMPTY: Draft = { title: "", slug: "", summary: "", tags: "", cover: "", body: "", author_id: "" };
const toDraft = (p: BlogPost): Draft => ({ title: p.title, slug: p.slug, summary: p.summary, tags: p.tags.join(", "), cover: p.cover_image_url ?? "", body: p.body_md, author_id: p.author_id });
const parseTags = (s: string) => [...new Set(s.split(",").map((t) => t.trim()).filter(Boolean))].slice(0, 10);

async function uploadImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/v1/blog/images", { method: "POST", headers: await authHeaders(), body: form });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error?.message ?? "The image could not be uploaded");
  return body.url as string;
}

export function Editor({ id, role, me, authors, onSaved, onDeleted, onClose }: {
  id: string | null; role: BlogRole; me: BlogAuthor | null; authors: BlogAuthor[];
  onSaved: (p: BlogPost) => void; onDeleted: (id: string) => void; onClose: () => void;
}) {
  const [post, setPost] = useState<BlogPost | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [slugTouched, setSlugTouched] = useState(false);
  const [loading, setLoading] = useState(!!id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [mode, setMode] = useState<Mode | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [reason, setReason] = useState("");
  const [history, setHistory] = useState<Revision[] | null>(null);
  const [showDetails, setShowDetails] = useState(true);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!id) return;
    apiFetch<BlogPost>(`/blog/posts/${id}`)
      .then((p) => { setPost(p); setDraft(toDraft(p)); setSlugTouched(true); })
      .catch((e) => setError(e instanceof Error ? e.message : "The post could not be loaded"))
      .finally(() => setLoading(false));
  }, [id]);

  // Narrow screens get one pane at a time until the author picks a view.
  const narrow = useSyncExternalStore(onResize, () => window.innerWidth < 900, () => false);
  const view: Mode = mode ?? (narrow ? "write" : "split");

  const base = post ? toDraft(post) : EMPTY;
  const dirty = (Object.keys(draft) as (keyof Draft)[]).some((k) => k !== "author_id" ? draft[k] !== base[k] : !!post && draft.author_id !== base.author_id);
  useUnsavedChanges("blog-editor", dirty);

  const mine = !post || post.author_id === me?.id;
  const readOnly = role === "writer" && (!mine || post?.status === "published");
  const status: BlogStatus = post?.status ?? "draft";
  const preview = useMemo(() => renderMarkdown(draft.body), [draft.body]);
  const words = draft.body.split(/\s+/).filter(Boolean).length;

  function set<K extends keyof Draft>(k: K, v: Draft[K]) {
    setSaved("");
    setDraft((d) => {
      const next = { ...d, [k]: v };
      if (k === "title" && !slugTouched && !post) next.slug = slugify(v);
      return next;
    });
  }

  const save = useCallback(async (extra: { status?: BlogStatus } = {}): Promise<BlogPost | null> => {
    setError("");
    if (draft.title.trim().length < 3) { setError("Give the post a title of at least 3 characters."); return null; }
    if (!draft.slug) { setError("Give the post an address."); return null; }
    setBusy(true);
    try {
      let p: BlogPost;
      const fields = { title: draft.title.trim(), slug: draft.slug, summary: draft.summary.trim(), body_md: draft.body,
        tags: parseTags(draft.tags), cover_image_url: draft.cover.trim() || null };
      if (!post) {
        p = await apiFetch<BlogPost>("/blog/posts", { method: "POST", body: JSON.stringify(fields) });
        if (extra.status) p = await apiFetch<BlogPost>(`/blog/posts/${p.id}`, { method: "PATCH", body: JSON.stringify({ row_version: p.row_version, ...extra }) });
      } else {
        const patch: Record<string, unknown> = { row_version: post.row_version, ...extra };
        for (const [k, v] of Object.entries(fields)) {
          const old = k === "tags" ? post.tags : (post as unknown as Record<string, unknown>)[k];
          if (JSON.stringify(v) !== JSON.stringify(old ?? (k === "cover_image_url" ? null : ""))) patch[k] = v;
        }
        if (role === "editor" && draft.author_id && draft.author_id !== post.author_id) patch.author_id = draft.author_id;
        p = await apiFetch<BlogPost>(`/blog/posts/${post.id}`, { method: "PATCH", body: JSON.stringify(patch) });
      }
      setPost(p); setDraft(toDraft(p)); setSlugTouched(true);
      setSaved(`Saved ${when(p.updated_at)}`);
      if (history) setHistory(null);
      onSaved(p);
      return p;
    } catch (e) {
      setError(e instanceof Error ? e.message : "The post could not be saved");
      return null;
    } finally {
      setBusy(false);
    }
  }, [draft, post, role, history, onSaved]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (!readOnly && !busy) void save(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, readOnly, busy]);

  async function changeStatus(next: BlogStatus) {
    const p = await save({ status: next });
    if (p) { setConfirm(null); setSaved(next === "published" ? "Published" : next === "in_review" ? "Sent for review" : "Moved back to draft"); }
  }

  async function remove() {
    if (!post) return;
    setBusy(true); setError("");
    try {
      await apiFetch(`/blog/posts/${post.id}`, { method: "DELETE", body: JSON.stringify({ row_version: post.row_version, reason: reason.trim() }) });
      onDeleted(post.id);
    } catch (e) { setError(e instanceof Error ? e.message : "The post could not be deleted"); }
    setBusy(false);
  }

  async function openHistory() {
    if (!post) return;
    if (history) { setHistory(null); return; }
    try {
      setHistory((await apiFetch<{ revisions: Revision[] }>(`/blog/posts/${post.id}/revisions`)).revisions);
    } catch (e) { setError(e instanceof Error ? e.message : "History could not be loaded"); }
  }

  // Wraps the selection (or inserts a placeholder) with Markdown.
  function wrap(before: string, after = "", placeholder = "") {
    const ta = bodyRef.current;
    if (!ta) return;
    const { selectionStart: s, selectionEnd: e, value } = ta;
    const sel = value.slice(s, e) || placeholder;
    const next = value.slice(0, s) + before + sel + after + value.slice(e);
    set("body", next);
    requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(s + before.length, s + before.length + sel.length); });
  }
  function linePrefix(prefix: string) {
    const ta = bodyRef.current;
    if (!ta) return;
    const { selectionStart: s, selectionEnd: e, value } = ta;
    const start = value.lastIndexOf("\n", s - 1) + 1;
    const block = value.slice(start, e).split("\n").map((l, i) => (prefix === "1. " ? `${i + 1}. ` : prefix) + l).join("\n");
    set("body", value.slice(0, start) + block + value.slice(e));
    requestAnimationFrame(() => ta.focus());
  }
  async function insertImage(file: File) {
    setBusy(true); setError("");
    try {
      const url = await uploadImage(file);
      const alt = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
      wrap(`\n![${alt}](${url})\n`);
    } catch (e) { setError(e instanceof Error ? e.message : "Upload failed"); }
    setBusy(false);
  }
  async function setCover(file: File) {
    setBusy(true); setError("");
    try { set("cover", await uploadImage(file)); } catch (e) { setError(e instanceof Error ? e.message : "Upload failed"); }
    setBusy(false);
  }

  if (loading) return <p style={{ padding: 40, color: C.inkSoft, fontFamily: FONT }}>Loading the post…</p>;
  if (id && !post) return <p role="alert" style={{ padding: 40, color: C.red, fontFamily: FONT }}>{error || "This post was not found."} <button style={btn()} onClick={onClose}>Back to posts</button></p>;

  const liveUrl = post?.status === "published" ? `/blog/${post.slug}` : null;

  return (
    <div style={{ fontFamily: FONT }}>
      <style>{proseCss(PROSE_CSS)}</style>

      {/* Action bar */}
      <div style={{ background: C.panel, borderBottom: `1px solid ${C.lineSoft}`, position: "sticky", top: 53, zIndex: 15 }}>
        <div style={{ maxWidth: 1320, margin: "0 auto", padding: "10px 20px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button style={btn("ghost")} onClick={onClose}><i className="ti ti-arrow-left" /> Posts</button>
          <span style={badge(status)}>{STATUS_LABEL[status]}</span>
          <span style={{ fontSize: 12.5, color: error ? C.red : C.muted }} aria-live="polite">
            {busy ? "Saving…" : dirty ? "Unsaved changes" : saved || (post ? `Saved ${when(post.updated_at)}` : "Not saved yet")}
          </span>
          <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <div role="tablist" aria-label="View" style={{ display: "inline-flex", border: `1px solid ${C.line}`, borderRadius: 6, overflow: "hidden" }}>
              {(["write", "split", "preview"] as Mode[]).map((m) => (
                <button key={m} role="tab" aria-selected={view === m} onClick={() => setMode(m)}
                  style={{ background: view === m ? C.ink : C.panel, color: view === m ? "#fff" : C.inkSoft, border: "none", padding: "7px 11px", fontSize: 13, cursor: "pointer", fontFamily: FONT }}>
                  {m === "write" ? "Write" : m === "split" ? "Split" : "Preview"}
                </button>
              ))}
            </div>
            {post && <button style={btn("ghost")} onClick={() => void openHistory()}><i className="ti ti-history" /> History</button>}
            {liveUrl && <a href={liveUrl} target="_blank" rel="noopener noreferrer" style={{ ...btn("ghost"), textDecoration: "none" }}><i className="ti ti-external-link" /> View live</a>}
            {!readOnly && <button style={btn("secondary", busy || (!dirty && !!post))} disabled={busy || (!dirty && !!post)} onClick={() => void save()}>
              {status === "published" ? "Update live post" : "Save draft"}</button>}
            {!readOnly && role === "writer" && status === "draft" && <button style={btn("primary", busy)} disabled={busy} onClick={() => setConfirm("review")}>Send for review</button>}
            {!readOnly && role === "writer" && status === "in_review" && <button style={btn("secondary", busy)} disabled={busy} onClick={() => void changeStatus("draft")}>Back to draft</button>}
            {role === "editor" && status !== "published" && <button style={btn("primary", busy)} disabled={busy} onClick={() => setConfirm("publish")}>Publish</button>}
            {role === "editor" && status === "published" && <button style={btn("secondary", busy)} disabled={busy} onClick={() => setConfirm("unpublish")}>Unpublish</button>}
            {role === "editor" && post && <button title="Delete post" aria-label="Delete post" style={btn("ghost", busy)} disabled={busy} onClick={() => setConfirm("delete")}><i className="ti ti-trash" style={{ color: C.red }} /></button>}
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 1320, margin: "0 auto", padding: "16px 20px 64px" }}>
        {readOnly && (
          <p style={{ background: C.blueBg, color: C.blue, padding: "10px 14px", borderRadius: 8, fontSize: 14, margin: "0 0 14px" }}>
            {mine ? "This post is published. Ask an editor to change it." : "This post belongs to another author. You can read it but not change it."}
          </p>
        )}
        {error && <p role="alert" style={{ background: C.redBg, color: C.red, padding: "10px 14px", borderRadius: 8, fontSize: 14, margin: "0 0 14px" }}>{error}</p>}

        {confirm && (
          <ConfirmPanel kind={confirm} busy={busy} reason={reason} setReason={setReason} dirty={dirty} slug={draft.slug}
            onCancel={() => { setConfirm(null); setReason(""); }}
            onConfirm={() => {
              if (confirm === "delete") void remove();
              else void changeStatus(confirm === "publish" ? "published" : confirm === "review" ? "in_review" : "draft");
            }} />
        )}

        {history && (
          <div style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 10, padding: "14px 18px", marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <strong style={{ fontSize: 14 }}>History · {history.length} saved versions</strong>
              <button style={btn("ghost")} onClick={() => setHistory(null)}>Close</button>
            </div>
            <div style={{ maxHeight: 260, overflowY: "auto" }}>
              {history.map((r) => (
                <div key={r.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "8px 0", borderTop: `1px solid ${C.lineSoft}`, fontSize: 13.5, flexWrap: "wrap" }}>
                  <span style={{ color: C.muted, width: 36 }}>v{r.row_version}</span>
                  <span style={{ width: 170 }}>{when(r.created_at)}</span>
                  <span style={badge(r.status)}>{STATUS_LABEL[r.status]}</span>
                  <span style={{ color: C.inkSoft, flex: 1, minWidth: 140 }}>{r.changed_by_email ?? "system"}</span>
                  {!readOnly && r.row_version !== post?.row_version && (
                    <button style={btn("secondary")} onClick={() => { setDraft((d) => ({ ...d, title: r.title, summary: r.summary, body: r.body_md })); setHistory(null); setSaved(""); }}>
                      Load into editor
                    </button>
                  )}
                </div>
              ))}
            </div>
            <p style={{ fontSize: 12.5, color: C.muted, margin: "8px 0 0" }}>Loading a version puts its title, summary and text in the editor. Nothing changes until you save.</p>
          </div>
        )}

        {/* Post details */}
        <div style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 10, marginBottom: 14 }}>
          <input aria-label="Title" placeholder="Post title" value={draft.title} readOnly={readOnly} onChange={(e) => set("title", e.target.value)} maxLength={200}
            style={{ width: "100%", boxSizing: "border-box", border: "none", outline: "none", background: "transparent", fontFamily: SERIF, fontSize: 34, fontWeight: 500, letterSpacing: "-0.015em", padding: "20px 22px 8px", color: C.ink }} />
          <textarea aria-label="Summary" placeholder="One or two sentences that sum up the post. Shown on the blog page and in search results." value={draft.summary} readOnly={readOnly}
            onChange={(e) => set("summary", e.target.value.slice(0, 400))} rows={2}
            style={{ width: "100%", boxSizing: "border-box", border: "none", outline: "none", resize: "vertical", background: "transparent", fontFamily: SERIF, fontSize: 18, color: C.inkSoft, padding: "0 22px 12px", lineHeight: 1.5 }} />
          <button onClick={() => setShowDetails((s) => !s)} style={{ ...btn("ghost"), margin: "0 12px 8px", fontSize: 13 }}>
            <i className={`ti ti-chevron-${showDetails ? "up" : "down"}`} /> Address, tags, cover image{role === "editor" ? ", author" : ""}
          </button>
          {showDetails && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14, padding: "4px 22px 20px", borderTop: `1px solid ${C.lineSoft}`, paddingTop: 16 }}>
              <div>
                <label style={label} htmlFor="slug">Address</label>
                <div style={{ display: "flex", alignItems: "center", border: `1px solid ${C.line}`, borderRadius: 6, background: C.panel, overflow: "hidden" }}>
                  <span style={{ fontSize: 13, color: C.muted, padding: "0 0 0 10px", whiteSpace: "nowrap" }}>/blog/</span>
                  <input id="slug" value={draft.slug} readOnly={readOnly} onChange={(e) => { setSlugTouched(true); set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-").slice(0, 120)); }}
                    style={{ ...input, border: "none", paddingLeft: 2 }} />
                </div>
                {status === "published" && post && draft.slug !== post.slug && <p style={{ fontSize: 12, color: C.amber, margin: "5px 0 0" }}>Changing the address of a live post breaks links people have shared.</p>}
              </div>
              <div>
                <label style={label} htmlFor="tags">Tags <span style={{ fontWeight: 400, color: C.muted }}>(comma-separated)</span></label>
                <input id="tags" placeholder="eTMF, Inspection readiness" value={draft.tags} readOnly={readOnly} onChange={(e) => set("tags", e.target.value)} style={input} />
              </div>
              <div>
                <label style={label}>Cover image</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  {draft.cover ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={draft.cover} alt="Cover" style={{ width: 64, height: 40, objectFit: "cover", borderRadius: 4, border: `1px solid ${C.lineSoft}` }} />
                      {!readOnly && <button style={btn("ghost")} onClick={() => set("cover", "")}>Remove</button>}
                    </>
                  ) : <span style={{ fontSize: 13, color: C.muted }}>None</span>}
                  {!readOnly && <button style={btn()} disabled={busy} onClick={() => coverRef.current?.click()}><i className="ti ti-photo-up" /> Upload</button>}
                  <input ref={coverRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void setCover(f); }} />
                </div>
              </div>
              {role === "editor" && post && (
                <div>
                  <label style={label} htmlFor="author">Author</label>
                  <select id="author" value={draft.author_id} onChange={(e) => set("author_id", e.target.value)} style={input}>
                    {authors.filter((a) => a.is_active || a.id === post.author_id).map((a) => <option key={a.id} value={a.id}>{a.display_name}</option>)}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Body: editor and preview */}
        <div style={{ display: "grid", gridTemplateColumns: view === "split" ? "minmax(0,1fr) minmax(0,1fr)" : "minmax(0,1fr)", gap: 14 }}>
          {view !== "preview" && (
            <div style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 10, display: "flex", flexDirection: "column", minHeight: 560 }}>
              <div style={{ display: "flex", gap: 2, padding: "6px 8px", borderBottom: `1px solid ${C.lineSoft}`, flexWrap: "wrap", alignItems: "center" }}>
                <Tool icon="h-2" title="Heading" disabled={readOnly} onClick={() => linePrefix("## ")} />
                <Tool icon="h-3" title="Subheading" disabled={readOnly} onClick={() => linePrefix("### ")} />
                <Tool icon="bold" title="Bold" disabled={readOnly} onClick={() => wrap("**", "**", "bold text")} />
                <Tool icon="italic" title="Italic" disabled={readOnly} onClick={() => wrap("_", "_", "italic text")} />
                <Tool icon="link" title="Link" disabled={readOnly} onClick={() => wrap("[", "](https://)", "link text")} />
                <Tool icon="list" title="Bulleted list" disabled={readOnly} onClick={() => linePrefix("- ")} />
                <Tool icon="list-numbers" title="Numbered list" disabled={readOnly} onClick={() => linePrefix("1. ")} />
                <Tool icon="quote" title="Quote" disabled={readOnly} onClick={() => linePrefix("> ")} />
                <Tool icon="code" title="Code" disabled={readOnly} onClick={() => wrap("`", "`", "code")} />
                <Tool icon="separator" title="Divider" disabled={readOnly} onClick={() => wrap("\n\n---\n\n")} />
                <Tool icon="photo" title="Insert image" disabled={readOnly} onClick={() => imageRef.current?.click()} />
                <input ref={imageRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void insertImage(f); }} />
                <span style={{ marginLeft: "auto", fontSize: 12, color: C.muted, padding: "0 6px" }}>{words} words · {readingMinutes(draft.body)} min read</span>
              </div>
              <textarea ref={bodyRef} aria-label="Post text (Markdown)" value={draft.body} readOnly={readOnly} onChange={(e) => set("body", e.target.value)}
                onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/")); if (f && !readOnly) { e.preventDefault(); void insertImage(f); } }}
                placeholder={"Write in Markdown.\n\n## A heading\n\nA paragraph with **bold** and a [link](https://example.com).\n\n- A list item\n\nPaste or drop an image to upload it."}
                onDrop={(e) => { const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/")); if (f && !readOnly) { e.preventDefault(); void insertImage(f); } }}
                style={{ flex: 1, width: "100%", boxSizing: "border-box", border: "none", outline: "none", resize: "none", padding: "18px 20px", fontFamily: MONO, fontSize: 14.5, lineHeight: 1.7, color: C.ink, background: "transparent", minHeight: 520 }} />
            </div>
          )}
          {view !== "write" && (
            <div style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 10, padding: "28px 32px", minHeight: 560, overflow: "auto" }}>
              <div style={{ maxWidth: 680, margin: "0 auto" }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 14 }}>Preview</div>
                {draft.cover && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draft.cover} alt="" style={{ width: "100%", borderRadius: 8, marginBottom: 22 }} />
                )}
                <h1 style={{ fontFamily: SERIF, fontWeight: 500, fontSize: 38, lineHeight: 1.12, letterSpacing: "-0.02em", margin: "0 0 12px", color: C.ink }}>{draft.title || "Untitled post"}</h1>
                {draft.summary && <p style={{ fontFamily: SERIF, fontSize: 19, color: C.inkSoft, lineHeight: 1.55, margin: "0 0 24px" }}>{draft.summary}</p>}
                {draft.body.trim()
                  ? <div data-prose="" dangerouslySetInnerHTML={{ __html: preview }} />
                  : <p style={{ color: C.muted, fontSize: 15 }}>Your post will appear here as readers will see it.</p>}
              </div>
            </div>
          )}
        </div>
        <p style={{ fontSize: 12.5, color: C.muted, margin: "10px 2px 0" }}>Tip: Ctrl+S (⌘S) saves. Every save keeps a version in History.</p>
      </div>
    </div>
  );
}

function ConfirmPanel({ kind, busy, reason, setReason, dirty, slug, onCancel, onConfirm }: {
  kind: Exclude<Confirm, null>; busy: boolean; reason: string; setReason: (s: string) => void; dirty: boolean; slug: string;
  onCancel: () => void; onConfirm: () => void;
}) {
  const text = {
    publish: { title: "Publish this post?", next: `It goes live at trial360os.com/blog/${slug}, appears on the blog page and in the sitemap for search engines.${dirty ? " Your unsaved changes are saved first." : ""}`, action: "Publish now", kind: "primary" as const },
    review: { title: "Send for review?", next: `An editor reviews and publishes it. You can still edit it until it is published.${dirty ? " Your unsaved changes are saved first." : ""}`, action: "Send for review", kind: "primary" as const },
    unpublish: { title: "Unpublish this post?", next: "It leaves the blog straight away and becomes a draft again. Links to it will show “not found” until it is published again; its first publication date is kept.", action: "Unpublish", kind: "danger" as const },
    delete: { title: "Delete this post?", next: "It leaves the blog and the editor. It is not erased: the post and every saved version stay in the database with your reason.", action: "Delete post", kind: "danger" as const },
  }[kind];
  const needsReason = kind === "delete";
  const ok = !needsReason || reason.trim().length >= 3;
  return (
    <div role="alertdialog" aria-label={text.title} style={{ background: C.panel, border: `1px solid ${kind === "delete" || kind === "unpublish" ? "#E9B9B4" : C.line}`, borderRadius: 10, padding: "16px 18px", marginBottom: 14 }}>
      <strong style={{ fontSize: 15 }}>{text.title}</strong>
      <p style={{ fontSize: 13.5, color: C.inkSoft, margin: "6px 0 12px" }}><strong>What happens next:</strong> {text.next}</p>
      {needsReason && (
        <>
          <label style={label} htmlFor="reason">Reason</label>
          <input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Duplicate of another post" style={{ ...input, marginBottom: 12, maxWidth: 480 }} />
        </>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <button style={btn(text.kind, busy || !ok)} disabled={busy || !ok} onClick={onConfirm}>{busy ? "Working…" : text.action}</button>
        <button style={btn()} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function onResize(notify: () => void) {
  window.addEventListener("resize", notify);
  return () => window.removeEventListener("resize", notify);
}

function Tool({ icon, title, disabled, onClick }: { icon: string; title: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled}
      style={{ background: "none", border: "none", width: 32, height: 30, borderRadius: 5, cursor: disabled ? "default" : "pointer", color: C.inkSoft, fontSize: 17, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
      <i className={`ti ti-${icon}`} />
    </button>
  );
}
