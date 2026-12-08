"use client";
// Part 38 (D2): every author edits their own byline (name, title, bio); editors also add authors, change roles and
// switch access off. Authors are never removed, so old posts keep their byline.
import { useState } from "react";
import { apiFetch } from "../../../lib/api/client";
import type { BlogAuthor, BlogRole } from "../../../lib/blog";
import { C, SERIF, btn, input, label } from "./ui";

export function Authors({ role, me, authors, onChanged }: {
  role: BlogRole; me: BlogAuthor | null; authors: BlogAuthor[]; onChanged: (list: BlogAuthor[], mine?: BlogAuthor) => void;
}) {
  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: "32px 20px 64px" }}>
      {me ? <Profile me={me} onSaved={(a) => onChanged(authors.map((x) => (x.id === a.id ? a : x)), a)} /> : (
        <p style={{ background: C.amberBg, color: C.amber, padding: "12px 16px", borderRadius: 8, fontSize: 14 }}>
          You have editor access as a platform administrator but no byline yet. Add yourself below as an author to write posts.
        </p>
      )}
      {role === "editor" && <Team me={me} authors={authors} onChanged={(list) => onChanged(list)} />}
    </main>
  );
}

function Profile({ me, onSaved }: { me: BlogAuthor; onSaved: (a: BlogAuthor) => void }) {
  const [name, setName] = useState(me.display_name);
  const [title, setTitle] = useState(me.title ?? "");
  const [bio, setBio] = useState(me.bio ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const dirty = name !== me.display_name || title !== (me.title ?? "") || bio !== (me.bio ?? "");

  async function save() {
    setBusy(true); setError(""); setMsg("");
    try {
      const a = await apiFetch<BlogAuthor>(`/blog/authors/${me.id}`, { method: "PATCH", body: JSON.stringify({ display_name: name.trim(), title: title.trim() || null, bio: bio.trim() || null }) });
      onSaved(a); setMsg("Saved. Your byline is updated on every post.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save"); }
    setBusy(false);
  }

  return (
    <section style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 10, padding: "22px 24px", marginBottom: 28 }}>
      <h2 style={{ fontFamily: SERIF, fontWeight: 500, fontSize: 26, margin: "0 0 4px" }}>My byline</h2>
      <p style={{ color: C.inkSoft, fontSize: 14, margin: "0 0 18px" }}>Readers see this on your posts. Your e-mail ({me.email}) is never shown.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14, marginBottom: 14 }}>
        <div><label style={label} htmlFor="pname">Name</label><input id="pname" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} style={input} /></div>
        <div><label style={label} htmlFor="ptitle">Title</label><input id="ptitle" value={title} maxLength={160} placeholder="e.g. Head of Clinical Operations" onChange={(e) => setTitle(e.target.value)} style={input} /></div>
      </div>
      <label style={label} htmlFor="pbio">Short bio <span style={{ fontWeight: 400, color: C.muted }}>(shown under your posts)</span></label>
      <textarea id="pbio" value={bio} maxLength={1000} rows={3} onChange={(e) => setBio(e.target.value)} style={{ ...input, resize: "vertical", marginBottom: 12 }} />
      {error && <p role="alert" style={{ color: C.red, fontSize: 13.5, margin: "0 0 10px" }}>{error}</p>}
      {msg && <p style={{ color: C.green, fontSize: 13.5, margin: "0 0 10px" }}>{msg}</p>}
      <button style={btn("primary", busy || !dirty || name.trim().length < 2)} disabled={busy || !dirty || name.trim().length < 2} onClick={() => void save()}>{busy ? "Saving…" : "Save byline"}</button>
    </section>
  );
}

function Team({ me, authors, onChanged }: { me: BlogAuthor | null; authors: BlogAuthor[]; onChanged: (list: BlogAuthor[]) => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [newRole, setNewRole] = useState<BlogRole>("writer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) && name.trim().length >= 2;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true); setError(""); setMsg("");
    try {
      const r = await apiFetch<{ author: BlogAuthor; emailed: boolean }>("/blog/authors", { method: "POST",
        body: JSON.stringify({ email: email.trim(), display_name: name.trim(), title: title.trim() || undefined, role: newRole }) });
      onChanged([...authors, r.author].sort((a, b) => a.display_name.localeCompare(b.display_name)));
      setMsg(r.emailed ? `${r.author.display_name} was added and e-mailed a link to start writing.` : `${r.author.display_name} was added, but the e-mail could not be sent. Ask them to use “Forgot password?” on the sign-in page.`);
      setEmail(""); setName(""); setTitle(""); setNewRole("writer");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not add the author"); }
    setBusy(false);
  }

  async function update(a: BlogAuthor, patch: Partial<Pick<BlogAuthor, "role" | "is_active">>) {
    setError(""); setMsg("");
    try {
      const next = await apiFetch<BlogAuthor>(`/blog/authors/${a.id}`, { method: "PATCH", body: JSON.stringify(patch) });
      onChanged(authors.map((x) => (x.id === next.id ? next : x)));
    } catch (err) { setError(err instanceof Error ? err.message : "Could not change the author"); }
  }

  return (
    <section>
      <h2 style={{ fontFamily: SERIF, fontWeight: 500, fontSize: 26, margin: "0 0 4px" }}>Authors</h2>
      <p style={{ color: C.inkSoft, fontSize: 14, margin: "0 0 16px" }}>
        <strong>Writers</strong> write their own posts and send them for review. <strong>Editors</strong> edit any post, publish, and manage authors.
      </p>

      <form onSubmit={add} style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 10, padding: "18px 20px", marginBottom: 18 }}>
        <strong style={{ fontSize: 15, display: "block", marginBottom: 12 }}>Add an author</strong>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12, marginBottom: 12 }}>
          <div><label style={label} htmlFor="aemail">E-mail</label><input id="aemail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} style={input} /></div>
          <div><label style={label} htmlFor="aname">Name on posts</label><input id="aname" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} style={input} /></div>
          <div><label style={label} htmlFor="atitle">Title <span style={{ fontWeight: 400, color: C.muted }}>(optional)</span></label><input id="atitle" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} style={input} /></div>
          <div><label style={label} htmlFor="arole">Role</label>
            <select id="arole" value={newRole} onChange={(e) => setNewRole(e.target.value as BlogRole)} style={input}>
              <option value="writer">Writer</option><option value="editor">Editor</option>
            </select>
          </div>
        </div>
        <p style={{ fontSize: 13, color: C.inkSoft, margin: "0 0 12px" }}>
          <strong>What happens next:</strong> they get an e-mail. Someone new to Trial360 gets a single-use link to choose a password; someone with an account is told to sign in at trial360os.com/blog/write.
        </p>
        {error && <p role="alert" style={{ color: C.red, fontSize: 13.5, margin: "0 0 10px" }}>{error}</p>}
        {msg && <p style={{ color: C.green, fontSize: 13.5, margin: "0 0 10px" }}>{msg}</p>}
        <button type="submit" style={btn("primary", busy || !valid)} disabled={busy || !valid}>{busy ? "Adding…" : "Add author"}</button>
      </form>

      <div style={{ background: C.panel, border: `1px solid ${C.lineSoft}`, borderRadius: 10, overflow: "hidden" }}>
        {authors.length === 0 && <p style={{ padding: 18, color: C.inkSoft, margin: 0 }}>No authors yet.</p>}
        {authors.map((a, i) => {
          const self = a.id === me?.id;
          return (
            <div key={a.id} style={{ display: "flex", gap: 14, alignItems: "center", padding: "14px 18px", borderTop: i ? `1px solid ${C.lineSoft}` : "none", flexWrap: "wrap", opacity: a.is_active ? 1 : 0.6 }}>
              <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14.5 }}>{a.display_name}{self && <span style={{ color: C.muted, fontWeight: 400 }}> (you)</span>}</div>
                <div style={{ fontSize: 13, color: C.inkSoft }}>{a.email}{a.title ? ` · ${a.title}` : ""}</div>
              </div>
              <select aria-label={`Role of ${a.display_name}`} value={a.role} disabled={self} onChange={(e) => void update(a, { role: e.target.value as BlogRole })} style={{ ...input, width: 120 }}>
                <option value="writer">Writer</option><option value="editor">Editor</option>
              </select>
              {!self && (
                <button style={btn(a.is_active ? "secondary" : "primary")} onClick={() => void update(a, { is_active: !a.is_active })}>
                  {a.is_active ? "Switch off access" : "Give access again"}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <p style={{ fontSize: 12.5, color: C.muted, margin: "10px 2px 0" }}>Switching off access stops someone signing in to the editor. Their published posts stay up with their byline.</p>
    </section>
  );
}
