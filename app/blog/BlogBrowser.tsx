"use client";
// Part 38: the blog index's topic filters, keyword search and card grid. The posts come from the server page; the
// chosen topic and search are kept in the address (?topic=…&q=…) so a filtered view can be shared.
// Restyled 2026-11 to the public site's design; styles are the .bl-* classes in Chrome.tsx.
import { useMemo, useState, useSyncExternalStore } from "react";
import { coverFor } from "./theme";

export type Card = {
  id: string; slug: string; title: string; summary: string; tags: string[]; cover: string | null;
  date: string; minutes: number; author: string | null;
};

const PAGE = 9;
const noSubscribe = () => () => undefined;
const currentSearch = () => window.location.search;

export function BlogBrowser({ cards, intro, photo }: { cards: Card[]; intro: React.ReactNode; photo?: { src: string; width: number; height: number } }) {
  // The address the page opened with; the reader's own choices (undefined until they make one) take over from it.
  const opened = new URLSearchParams(useSyncExternalStore(noSubscribe, currentSearch, () => ""));
  const [chosenTopic, setChosenTopic] = useState<string | null | undefined>(undefined);
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [shown, setShown] = useState(PAGE);
  const topic = chosenTopic === undefined ? opened.get("topic") : chosenTopic;
  const q = typed ?? opened.get("q") ?? "";

  function remember(nextTopic: string | null, nextQ: string) {
    const p = new URLSearchParams();
    if (nextTopic) p.set("topic", nextTopic);
    if (nextQ.trim()) p.set("q", nextQ.trim());
    const qs = p.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  }
  const setTopic = (t: string | null) => { setChosenTopic(t); remember(t, q); };
  const setQ = (text: string) => { setTyped(text); remember(topic, text); };

  const topics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of cards) for (const t of c.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [cards]);

  const matches = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return cards.filter((c) => {
      if (topic && !c.tags.some((t) => t.toLowerCase() === topic.toLowerCase())) return false;
      const hay = `${c.title} ${c.summary} ${c.tags.join(" ")} ${c.author ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [cards, topic, q]);

  const pick = (t: string | null) => { setTopic(t); setShown(PAGE); };
  const isTopic = (t: string) => topic?.toLowerCase() === t.toLowerCase();
  // The newest post gets a wide card on the unfiltered list (posts arrive newest first).
  const featured = !topic && !q.trim() && matches.length > 1 ? matches[0] : null;
  const rest = featured ? matches.slice(1) : matches;

  return (
    <>
      <section className={`bl-hero${photo ? " has-photo" : ""}`}>
        {photo && (
          <div className="bl-hero-photo" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.src} width={photo.width} height={photo.height} alt="" fetchPriority="high" />
          </div>
        )}
        <div className="bl-wrap"><div className="bl-hero-text">
          {intro}
          {cards.length > 0 && (
            <>
              <form role="search" className="bl-search bl-glass" onSubmit={(e) => e.preventDefault()}>
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
                <input type="search" aria-label="Search the blog" placeholder="Search posts, e.g. inspection readiness" value={q}
                  onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} />
                <span className="bl-count" aria-live="polite">{matches.length} {matches.length === 1 ? "post" : "posts"}</span>
              </form>
              <div className="bl-topics" role="group" aria-label="Topics">
                <span>Topics:</span>
                <button type="button" className="bl-chip" aria-pressed={!topic} aria-label={`All (${cards.length})`} onClick={() => pick(null)}>All<i>{cards.length}</i></button>
                {topics.map(([t, n]) => (
                  <button key={t} type="button" className="bl-chip" aria-pressed={isTopic(t)} aria-label={`${t} (${n})`} onClick={() => pick(isTopic(t) ? null : t)}>{t}<i>{n}</i></button>
                ))}
              </div>
            </>
          )}
        </div></div>
      </section>

      <div className="bl-zone">
        <div className="bl-wrap" style={{ paddingTop: 44, paddingBottom: 96 }}>
          {cards.length === 0 ? (
            <div className="bl-state bl-glass">
              <h3>The first posts are on their way.</h3>
              <p>Check back soon, or <a className="bl-link" href="/trialfinder360.html">find a clinical trial</a> in the meantime.</p>
            </div>
          ) : matches.length === 0 ? (
            <div className="bl-state bl-glass">
              <h3>No posts match{q.trim() ? ` “${q.trim()}”` : ""}{topic ? ` in ${topic}` : ""}.</h3>
              <p><button type="button" className="bl-link" onClick={() => { setQ(""); pick(null); }}>Show all posts</button></p>
            </div>
          ) : (
            <>
              {featured && <PostCard c={featured} onTopic={pick} featured />}
              <div className="bl-grid">
                {rest.slice(0, featured ? shown - 1 : shown).map((c, i) => <PostCard key={c.id} c={c} onTopic={pick} delay={Math.min(i, 8) * 0.05} />)}
              </div>
            </>
          )}

          {matches.length > shown && (
            <div style={{ textAlign: "center", marginTop: 44 }}>
              <button type="button" className="bl-pill solid" onClick={() => setShown((s) => s + PAGE)}>Load more posts</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** One post card; on the index a tag filters the list, elsewhere it opens the blog filtered by that topic. */
export function PostCard({ c, onTopic, featured, delay = 0 }: { c: Card; onTopic?: (t: string) => void; featured?: boolean; delay?: number }) {
  return (
    <article className={`bl-card bl-glass${featured ? " feature" : ""}`} style={{ animationDelay: `${delay}s` }}>
      <span className="bl-sweep" aria-hidden="true" />
      <a href={`/blog/${c.slug}`} aria-hidden tabIndex={-1} className="bl-cover">
        {c.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.cover} alt="" loading={featured ? "eager" : "lazy"} />
        ) : (
          <div className="bl-art" style={{ background: coverFor(c.slug), fontSize: featured ? 40 : 26 }}>{c.tags[0] ?? "Trial360"}</div>
        )}
      </a>
      <div className="bl-card-body">
        {featured && <span className="bl-new">Latest post</span>}
        {c.tags.length > 0 && (
          <div className="bl-tags">
            {c.tags.slice(0, 4).map((t) => (
              <button key={t} type="button" className="bl-tag" title={`More on ${t}`}
                onClick={() => (onTopic ? (onTopic(t), window.scrollTo({ top: 0, behavior: "smooth" })) : window.location.assign(`/blog?topic=${encodeURIComponent(t)}`))}>
                {t}
              </button>
            ))}
          </div>
        )}
        <h3><a href={`/blog/${c.slug}`}>{c.title}</a></h3>
        {c.summary && <p className="bl-sum">{c.summary}</p>}
        <div className="bl-card-foot">
          <a href={`/blog/${c.slug}`} className="bl-pill line sm" aria-label={`Read ${c.title}`}>Read it</a>
          <span className="bl-meta">{c.author ? `${c.author} · ` : ""}{c.date} · {c.minutes} min</span>
        </div>
      </div>
    </article>
  );
}
