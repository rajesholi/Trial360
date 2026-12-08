"use client";
// Part 38 (D1–D3): the blog editor. Authors sign in (POST /api/auth/sign-in: lockout and password expiry as TMF360),
// pass two-factor when their account has it, then write, review and publish posts. Editors also manage authors.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { apiFetch, ApiClientError } from "../../../lib/api/client";
import { discardUnsavedChanges, hasUnsavedChanges } from "../../../lib/unsaved";
import { STATUS_LABEL, type BlogAuthor, type BlogPost, type BlogRole, type BlogStatus } from "../../../lib/blog";
import { MfaGate, needsSecondFactor } from "../../platform/Mfa";
import { Editor } from "./Editor";
import { Authors } from "./Authors";
import { C, FONT, SERIF, badge, btn, input, label, when } from "./ui";

type Phase = "loading" | "signin" | "mfa" | "noaccess" | "ready";
type View = { kind: "list" } | { kind: "edit"; id: string | null } | { kind: "authors" };
type Filter = "all" | "mine" | BlogStatus;

export default function BlogWritePage() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [role, setRole] = useState<BlogRole>("writer");
  const [me, setMe] = useState<BlogAuthor | null>(null);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");

  const enter = useCallback(async () => {
    if (await needsSecondFactor()) { setPhase("mfa"); return; }
    try {
      const r = await apiFetch<{ role: BlogRole; author: BlogAuthor | null }>("/blog/me");
      setRole(r.role); setMe(r.author); setPhase("ready");
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 401) { setPhase("signin"); return; }
      setNotice(e instanceof Error ? e.message : "You are not a blog author.");
      setPhase("noaccess");
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user.email ?? "");
      if (data.session) void enter(); else setPhase("signin");
    });
  }, [enter]);

  async function signOut() {
    discardUnsavedChanges();
    await supabase.auth.signOut();
    setMe(null); setPhase("signin");
  }

  if (phase === "loading") return <Center><p style={{ color: C.inkSoft, fontFamily: FONT }}>Loading…</p></Center>;
  if (phase === "signin") return <SignIn onSignedIn={(mail) => { setEmail(mail); void enter(); }} />;
  if (phase === "mfa") return <MfaGate onPass={() => void enter()} onSignOut={() => void signOut()} />;
  if (phase === "noaccess") {
    return (
      <Center>
        <div style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 10, padding: 28, maxWidth: 420, fontFamily: FONT }}>
          <Brand />
          <p style={{ color: C.ink, fontSize: 15, margin: "18px 0 6px" }}>{notice}</p>
          <p style={{ color: C.inkSoft, fontSize: 13.5, margin: "0 0 18px" }}>Signed in as {email}. An editor of the Trial360 blog can add you as an author.</p>
          <button style={btn()} onClick={() => void signOut()}>Sign out</button>
        </div>
      </Center>
    );
  }
  return <Workspace role={role} me={me} email={email} onMe={setMe} onSignOut={() => void signOut()} />;
}

function Workspace({ role, me, email, onMe, onSignOut }: { role: BlogRole; me: BlogAuthor | null; email: string; onMe: (a: BlogAuthor) => void; onSignOut: () => void }) {
  const [view, setView] = useState<View>({ kind: "list" });
  const [posts, setPosts] = useState<BlogPost[] | null>(null);
  const [authors, setAuthors] = useState<BlogAuthor[]>([]);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>(role === "editor" ? "all" : "mine");
  const [leaving, setLeaving] = useState<View | null>(null);

  const load = useCallback(() => Promise.all([apiFetch<{ posts: BlogPost[] }>("/blog/posts"), apiFetch<{ authors: BlogAuthor[] }>("/blog/authors")])
    .then(([p, a]) => { setError(""); setPosts(p.posts); setAuthors(a.authors); })
    .catch((e) => setError(e instanceof Error ? e.message : "Posts could not be loaded")), []);
  useEffect(() => { void load(); }, [load]);

  const names = useMemo(() => new Map(authors.map((a) => [a.id, a.display_name])), [authors]);
  const counts = useMemo(() => {
    const c = { all: 0, mine: 0, draft: 0, in_review: 0, published: 0 } as Record<Filter, number>;
    for (const p of posts ?? []) { c.all++; c[p.status]++; if (p.author_id === me?.id) c.mine++; }
    return c;
  }, [posts, me]);
  const shown = (posts ?? []).filter((p) => filter === "all" || (filter === "mine" ? p.author_id === me?.id : p.status === filter));

  function go(next: View) {
    if (view.kind === "edit" && hasUnsavedChanges()) { setLeaving(next); return; }
    setView(next);
  }

  return (
    <div style={{ minHeight: "100vh", background: C.paper, fontFamily: FONT, color: C.ink }}>
      <header style={{ background: C.panel, borderBottom: `1px solid ${C.lineSoft}`, position: "sticky", top: 0, zIndex: 20 }}>
        <div style={{ maxWidth: 1320, margin: "0 auto", padding: "10px 20px", display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
          <button onClick={() => go({ kind: "list" })} style={{ background: "none", border: "none", padding: 0, cursor: "pointer" }}><Brand /></button>
          <nav style={{ display: "flex", gap: 4 }}>
            <Tab active={view.kind !== "authors"} onClick={() => go({ kind: "list" })}>Posts</Tab>
            <Tab active={view.kind === "authors"} onClick={() => go({ kind: "authors" })}>{role === "editor" ? "Authors" : "My profile"}</Tab>
          </nav>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12, fontSize: 13, color: C.inkSoft, flexWrap: "wrap" }}>
            <a href="/blog" target="_blank" rel="noopener noreferrer" style={{ color: C.inkSoft, textDecoration: "none" }}><i className="ti ti-external-link" /> View blog</a>
            <span>{me?.display_name ?? email} · <span style={{ color: role === "editor" ? C.orangeDark : C.inkSoft, fontWeight: 600 }}>{role === "editor" ? "Editor" : "Writer"}</span></span>
            <button style={btn("ghost")} onClick={onSignOut}>Sign out</button>
          </div>
        </div>
      </header>

      {leaving && (
        <div role="alertdialog" aria-label="Unsaved changes" style={{ maxWidth: 1320, margin: "12px auto 0", padding: "0 20px" }}>
          <div style={{ background: C.amberBg, border: `1px solid #EBCB97`, borderRadius: 8, padding: "12px 16px", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 14, color: C.amber, flex: 1 }}>This post has unsaved changes. Leave without saving?</span>
            <button style={btn()} onClick={() => setLeaving(null)}>Keep editing</button>
            <button style={btn("danger")} onClick={() => { discardUnsavedChanges(); setView(leaving); setLeaving(null); }}>Discard changes</button>
          </div>
        </div>
      )}

      {view.kind === "authors" && (
        <Authors role={role} me={me} authors={authors} onChanged={(list, mine) => { setAuthors(list); if (mine) onMe(mine); }} />
      )}

      {view.kind === "edit" && (
        <Editor key={view.id ?? "new"} id={view.id} role={role} me={me} authors={authors}
          onSaved={(p) => { setPosts((all) => [p, ...(all ?? []).filter((x) => x.id !== p.id)]); if (view.id !== p.id) setView({ kind: "edit", id: p.id }); }}
          onDeleted={(id) => { setPosts((all) => (all ?? []).filter((x) => x.id !== id)); setView({ kind: "list" }); }}
          onClose={() => go({ kind: "list" })} />
      )}

      {view.kind === "list" && (
        <main style={{ maxWidth: 1080, margin: "0 auto", padding: "32px 20px 64px" }}>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 22 }}>
            <div>
              <h1 style={{ fontFamily: SERIF, fontWeight: 500, fontSize: 34, margin: 0, letterSpacing: "-0.015em" }}>Posts</h1>
              <p style={{ margin: "4px 0 0", color: C.inkSoft, fontSize: 14 }}>
                {role === "editor" ? "Write, review and publish posts on trial360os.com/blog." : "Write posts and send them to an editor for review."}
              </p>
            </div>
            <button style={btn("primary")} onClick={() => go({ kind: "edit", id: null })}><i className="ti ti-plus" /> New post</button>
          </div>

          <div role="tablist" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
            {(["all", "mine", "draft", "in_review", "published"] as Filter[]).map((f) => (
              <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
                style={{ ...btn(filter === f ? "dark" : "secondary"), padding: "6px 12px", fontSize: 13 }}>
                {f === "all" ? "All" : f === "mine" ? "Mine" : STATUS_LABEL[f]} <span style={{ opacity: 0.7 }}>{counts[f]}</span>
              </button>
            ))}
          </div>

          {role === "editor" && counts.in_review > 0 && filter !== "in_review" && (
            <button onClick={() => setFilter("in_review")} style={{ display: "block", width: "100%", textAlign: "left", background: C.amberBg, border: `1px solid #EBCB97`, color: C.amber, borderRadius: 8, padding: "10px 14px", fontSize: 14, marginBottom: 14, cursor: "pointer", fontFamily: FONT }}>
              <i className="ti ti-eye-check" /> {counts.in_review} {counts.in_review === 1 ? "post is" : "posts are"} waiting for your review.
            </button>
          )}

          {error && <p role="alert" style={{ color: C.red, background: C.redBg, padding: "10px 14px", borderRadius: 8, fontSize: 14 }}>{error} <button style={btn("ghost")} onClick={() => void load()}>Try again</button></p>}
          {!posts && !error && <p style={{ color: C.inkSoft }}>Loading posts…</p>}
          {posts && shown.length === 0 && (
            <div style={{ background: C.panel, border: `1px dashed ${C.line}`, borderRadius: 10, padding: "40px 24px", textAlign: "center" }}>
              <p style={{ fontFamily: SERIF, fontSize: 22, margin: "0 0 6px" }}>{posts.length ? "Nothing here." : "No posts yet."}</p>
              <p style={{ color: C.inkSoft, fontSize: 14, margin: "0 0 16px" }}>{posts.length ? "Try another filter." : "Write the first post for the Trial360 blog."}</p>
              {!posts.length && <button style={btn("primary")} onClick={() => go({ kind: "edit", id: null })}>Write a post</button>}
            </div>
          )}
          {shown.length > 0 && (
            <div style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 10, overflow: "hidden" }}>
              {shown.map((p, i) => (
                <button key={p.id} onClick={() => go({ kind: "edit", id: p.id })}
                  style={{ display: "flex", width: "100%", textAlign: "left", gap: 16, alignItems: "center", padding: "16px 18px", background: "none", border: "none", borderTop: i ? `1px solid ${C.lineSoft}` : "none", cursor: "pointer", fontFamily: FONT, color: C.ink, flexWrap: "wrap" }}>
                  <div style={{ flex: "1 1 320px", minWidth: 0 }}>
                    <div style={{ fontFamily: SERIF, fontSize: 19, fontWeight: 500, marginBottom: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.title}</div>
                    <div style={{ fontSize: 13, color: C.inkSoft }}>
                      {names.get(p.author_id) ?? "Unknown author"} · edited {when(p.updated_at)}{p.published_at ? ` · published ${when(p.published_at)}` : ""}
                    </div>
                  </div>
                  <span style={badge(p.status)}>{STATUS_LABEL[p.status]}</span>
                  <i className="ti ti-chevron-right" style={{ color: C.muted }} />
                </button>
              ))}
            </div>
          )}
        </main>
      )}
    </div>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [expired, setExpired] = useState<number | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setMessage("");
    if (expired !== null && newPassword.length < 8) { setError("Choose a new password of at least 8 characters."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/sign-in", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password, ...(expired !== null ? { new_password: newPassword } : {}) }) });
      const body = await res.json().catch(() => null);
      if (res.status === 409 && body?.password_expired) { setExpired(body.max_age_days ?? 0); return; }
      if (!res.ok) { setError(body?.error?.message ?? "Sign-in failed"); return; }
      const { error: sErr } = await supabase.auth.setSession(body.session);
      if (sErr) { setError(sErr.message); return; }
      onSignedIn(email.trim());
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    setError(""); setMessage("");
    if (!email.trim()) { setError("Enter your e-mail address first."); return; }
    const res = await fetch("/api/auth/password-reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), app: "blog" }) });
    const body = await res.json().catch(() => null);
    if (res.ok) setMessage(body?.message ?? "A link to choose a new password is on its way."); else setError(body?.error?.message ?? "Could not send the link");
  }

  return (
    <Center>
      <form onSubmit={submit} style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 12, padding: 30, width: "100%", maxWidth: 400, fontFamily: FONT, boxSizing: "border-box" }}>
        <Brand />
        <p style={{ fontSize: 13.5, color: C.inkSoft, margin: "6px 0 22px" }}>Sign in to write for trial360os.com/blog.</p>
        <label style={label} htmlFor="email">E-mail</label>
        <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} style={{ ...input, marginBottom: 12 }} />
        <label style={label} htmlFor="password">Password</label>
        <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} style={{ ...input, marginBottom: 14 }} />
        {expired !== null && <>
          <p style={{ fontSize: 13, color: C.amber, margin: "0 0 8px" }}>Your password has expired{expired ? ` (passwords last ${expired} days)` : ""}. Choose a new one to continue.</p>
          <label style={label} htmlFor="newpw">New password</label>
          <input id="newpw" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} style={{ ...input, marginBottom: 14 }} />
        </>}
        {error && <p role="alert" style={{ fontSize: 13, color: C.red, margin: "0 0 10px" }}>{error}</p>}
        {message && <p style={{ fontSize: 13, color: C.green, margin: "0 0 10px" }}>{message}</p>}
        <button type="submit" disabled={busy} style={{ ...btn("primary", busy), width: "100%", justifyContent: "center", padding: "10px 14px" }}>{busy ? "Signing in…" : "Sign in"}</button>
        <button type="button" onClick={() => void forgot()} style={{ ...btn("ghost"), width: "100%", justifyContent: "center", marginTop: 6 }}>Forgot password?</button>
        <p style={{ fontSize: 12, color: C.muted, margin: "14px 0 0", lineHeight: 1.5 }}>New author? Use the link in your invitation e-mail to choose your password.</p>
      </form>
    </Center>
  );
}

function Brand() {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 9, fontFamily: FONT, color: C.ink }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/trial360-mark.png" alt="" width={24} height={24} style={{ objectFit: "contain" }} />
      <span style={{ fontWeight: 600, fontSize: 16 }}>Trial360 <span style={{ color: C.orange }}>Blog</span></span>
    </span>
  );
}

function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} style={{ background: active ? C.paper : "transparent", border: "none", borderRadius: 6, padding: "7px 12px", fontSize: 14,
      fontWeight: active ? 600 : 500, color: active ? C.ink : C.inkSoft, cursor: "pointer", fontFamily: FONT }}>{children}</button>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div style={{ minHeight: "100vh", background: C.paper, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px" }}>{children}</div>;
}
