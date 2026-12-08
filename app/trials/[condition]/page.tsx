// TrialFinder condition page, e.g. /trials/asthma. Rendered on the server on first visit and refreshed daily with
// live numbers from ClinicalTrials.gov, so search engines see real content. Every number links into TrialFinder.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SITE_URL } from "@/lib/blogPublic";
import { conditionBySlug, TRIAL_CONDITIONS, trialFinderUrl } from "@/lib/trialConditions";
import { conditionStats, recentStudies, SAMPLE_MAX, type ConditionStats, type RecentStudy } from "@/lib/trialRegistry";
import { C, F, TrialsChrome, wrap } from "../ui";

export const revalidate = 86400;

export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ condition: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = conditionBySlug((await params).condition);
  if (!c) return { title: "Condition not found | TrialFinder" };
  const url = `${SITE_URL}/trials/${c.slug}`;
  const title = `${c.name} clinical trials recruiting now | TrialFinder`;
  const description = `Find ${c.name.toLowerCase()} clinical trials looking for volunteers, near you or across the U.S., explained in plain language. Live data from ClinicalTrials.gov, updated daily.`;
  return {
    title, description, alternates: { canonical: url },
    openGraph: { type: "website", url, title, description, siteName: "Trial360 OS", images: [{ url: `${SITE_URL}/images/trialfinder-og.png`, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, description },
  };
}

const n = (x: number) => x.toLocaleString("en-US");
const link: React.CSSProperties = { color: C.blue, textDecoration: "underline", textDecorationColor: C.line, textUnderlineOffset: 3, display: "inline-block", lineHeight: "24px" };
const h2: React.CSSProperties = { fontFamily: F.serif, fontWeight: 500, fontSize: 26, lineHeight: 1.25, margin: "0 0 6px", letterSpacing: "-0.015em" };
const sub: React.CSSProperties = { fontSize: 14.5, color: C.inkSoft, margin: "0 0 18px" };
const card: React.CSSProperties = { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 4, padding: "22px 24px" };

export default async function ConditionPage({ params }: Props) {
  const c = conditionBySlug((await params).condition);
  if (!c) notFound();

  // A registry outage still leaves a useful page: the search form and links work without the numbers.
  let stats: ConditionStats | null = null;
  let recent: RecentStudy[] = [];
  try {
    [stats, recent] = await Promise.all([conditionStats(c.term), recentStudies(c.term)]);
  } catch {
    stats = null;
  }

  const name = c.name;
  const lower = name.toLowerCase();
  const related = TRIAL_CONDITIONS.filter((o) => o.group === c.group && o.slug !== c.slug);
  const partial = stats && stats.total > stats.sampled;
  const maxPhase = stats ? Math.max(...stats.phases.map((p) => p.count), 1) : 1;
  const jsonLd = {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "TrialFinder", item: `${SITE_URL}/trialfinder360.html` },
      { "@type": "ListItem", position: 2, name: "Conditions", item: `${SITE_URL}/trials` },
      { "@type": "ListItem", position: 3, name: `${name} clinical trials`, item: `${SITE_URL}/trials/${c.slug}` },
    ],
  };

  return (
    <TrialsChrome>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <section style={{ borderBottom: `1px solid ${C.line}` }}>
        <div style={{ ...wrap, padding: "40px 24px 36px" }}>
          <nav aria-label="Breadcrumb" style={{ fontSize: 13.5, color: C.inkSoft, marginBottom: 14 }}>
            <Link href="/trials" style={link}>All conditions</Link> <span aria-hidden="true">/</span> {c.group}
          </nav>
          <h1 style={{ fontFamily: F.serif, fontWeight: 500, fontSize: "clamp(32px, 4.4vw, 48px)", lineHeight: 1.1, letterSpacing: "-0.025em", margin: 0, maxWidth: 820 }}>
            {name} clinical trials
          </h1>
          <p style={{ fontSize: 18, color: C.inkSoft, maxWidth: 680, margin: "14px 0 0" }}>
            {stats
              ? <><b style={{ color: C.ink, fontWeight: 600 }}>{n(stats.total)} studies</b> are looking for volunteers right now. Search near you to see which are close by and who can take part.</>
              : <>Search near you to see which studies are looking for volunteers and who can take part.</>}
          </p>
          <form action="/trialfinder360.html" method="get" role="search" style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 24, maxWidth: 640 }}>
            <input type="hidden" name="q" value={c.term} />
            <label htmlFor="loc" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>City or ZIP code</label>
            <input id="loc" name="loc" type="text" placeholder="City or ZIP code" autoComplete="postal-code"
              style={{ flex: "1 1 240px", minWidth: 0, padding: "13px 14px", border: `1px solid ${C.ink}`, borderRadius: 4, fontSize: 16, background: C.panel, color: C.ink, fontFamily: "inherit" }} />
            <button type="submit" style={{ background: C.orange, color: "#fff", border: "none", borderRadius: 4, padding: "13px 22px", fontSize: 15.5, fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>
              Find {lower} trials
            </button>
          </form>
          <p style={{ fontSize: 13.5, color: C.inkSoft, margin: "10px 0 0" }}>
            Or <a href={trialFinderUrl(c.term)} style={link}>see all {lower} studies</a> in TrialFinder. Live data from ClinicalTrials.gov, updated daily.
          </p>
        </div>
      </section>

      {stats ? (
        <div style={{ ...wrap, padding: "36px 24px 8px", display: "grid", gap: 28 }}>
          <section aria-labelledby="glance" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
            <h2 id="glance" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>At a glance</h2>
            {[
              { k: "Recruiting now", v: n(stats.total), href: trialFinderUrl(c.term) },
              { k: "With U.S. sites", v: n(stats.usStudies), href: trialFinderUrl(c.term, "United States"), note: partial ? `of ${n(stats.sampled)} checked` : undefined },
              { k: "Accept healthy volunteers", v: n(stats.healthyVolunteers), note: partial ? `of ${n(stats.sampled)} checked` : "people without the condition" },
            ].map((s) => (
              <div key={s.k} style={card}>
                <div style={{ fontSize: 13, color: C.inkSoft, fontWeight: 600 }}>{s.k}</div>
                <div style={{ fontFamily: F.serif, fontSize: 36, lineHeight: 1.15, marginTop: 4 }}>
                  {s.href ? <a href={s.href} style={{ color: C.ink, textDecoration: "none" }}>{s.v}</a> : s.v}
                </div>
                {s.note ? <div style={{ fontSize: 13, color: C.inkFaint }}>{s.note}</div> : null}
              </div>
            ))}
          </section>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 28 }}>
            <section aria-labelledby="where" style={card}>
              <h2 id="where" style={h2}>Where the studies are</h2>
              <p style={sub}>U.S. states with the most recruiting {lower} studies. A study counts once in each state where it has a site.</p>
              {stats.usStates.length ? (
                <ol style={{ listStyle: "none", padding: 0, margin: 0, columns: "2 160px", columnGap: 24 }}>
                  {stats.usStates.map((s) => (
                    <li key={s.name} style={{ breakInside: "avoid", padding: "5px 0", borderBottom: `1px dashed ${C.lineSoft}`, display: "flex", justifyContent: "space-between", gap: 10, fontSize: 15 }}>
                      <a href={trialFinderUrl(c.term, s.name)} style={link}>{s.name}</a>
                      <span style={{ fontFamily: F.mono, fontSize: 13.5, color: C.inkSoft }}>{n(s.count)}</span>
                    </li>
                  ))}
                </ol>
              ) : <p style={{ margin: 0, color: C.inkSoft }}>None of these studies list a U.S. site yet.</p>}
              {stats.countries.length ? (
                <p style={{ fontSize: 14, color: C.inkSoft, margin: "16px 0 0" }}>
                  Also in{" "}
                  {stats.countries.map((s, i) => (
                    <span key={s.name}>{i ? ", " : ""}<a href={trialFinderUrl(c.term, s.name)} style={link}>{s.name}</a> ({n(s.count)})</span>
                  ))}.
                </p>
              ) : null}
            </section>

            <section aria-labelledby="phases" style={card}>
              <h2 id="phases" style={h2}>Types of study</h2>
              <p style={sub}>
                Phases 1 to 4 test medicines, from first safety checks to long-term follow-up after approval. Trials of devices and programs have no phase. Observational studies give no study treatment.
              </p>
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 9 }}>
                {stats.phases.map((p) => (
                  <li key={p.name} style={{ display: "grid", gridTemplateColumns: "minmax(110px, 38%) 1fr auto", alignItems: "center", gap: 10, fontSize: 14.5 }}>
                    <span>{p.name}</span>
                    <span aria-hidden="true" style={{ height: 8, background: C.lineSoft, borderRadius: 4, overflow: "hidden" }}>
                      <span style={{ display: "block", height: "100%", width: `${Math.max(2, (p.count / maxPhase) * 100)}%`, background: C.blueSoft }} />
                    </span>
                    <span style={{ fontFamily: F.mono, fontSize: 13.5, color: C.inkSoft, minWidth: 44, textAlign: "right" }}>{n(p.count)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          {partial ? (
            <p style={{ fontSize: 13.5, color: C.inkSoft, margin: "-12px 0 0" }}>
              There are more than {n(SAMPLE_MAX)} recruiting studies, so the location and study-type counts cover the {n(stats.sampled)} most relevant.
            </p>
          ) : null}

          {recent.length ? (
            <section aria-labelledby="recent">
              <h2 id="recent" style={h2}>Recently updated studies</h2>
              <p style={sub}>Recruiting {lower} studies whose listing changed most recently. Open one in TrialFinder to check if you might qualify.</p>
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 12 }}>
                {recent.map((s) => (
                  <li key={s.nctId} style={{ ...card, padding: "18px 22px" }}>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 12.5, marginBottom: 6 }}>
                      <span style={{ background: C.greenPale, color: C.green, fontWeight: 500, padding: "2px 10px", borderRadius: 999 }}>Recruiting</span>
                      <span style={{ color: C.inkSoft, border: `1px solid ${C.line}`, borderRadius: 999, padding: "1px 10px" }}>{s.phase}</span>
                      <span style={{ fontFamily: F.mono, color: C.inkFaint }}>{s.nctId}</span>
                    </div>
                    <h3 style={{ fontFamily: F.serif, fontWeight: 500, fontSize: 19, lineHeight: 1.3, margin: "0 0 6px" }}>
                      <a href={trialFinderUrl(s.nctId)} style={{ color: C.ink, textDecoration: "none" }}>{s.title}</a>
                    </h3>
                    <p style={{ fontSize: 14, color: C.inkSoft, margin: 0 }}>
                      Ages {s.ages}
                      {s.places ? <> · {s.places}{s.placeCount > 2 ? ` +${n(s.placeCount - 2)} more` : ""}</> : null}
                      {s.sponsor ? <> · {s.sponsor}</> : null}
                    </p>
                    <p style={{ fontSize: 14, margin: "8px 0 0", display: "flex", gap: 18, flexWrap: "wrap" }}>
                      <a href={trialFinderUrl(s.nctId)} style={link}>Am I a match? Open in TrialFinder</a>
                      <a href={`https://clinicaltrials.gov/study/${s.nctId}`} target="_blank" rel="noreferrer" style={link}>ClinicalTrials.gov ↗</a>
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : (
        <div style={{ ...wrap, padding: "32px 24px 0" }}>
          <p style={{ ...card, margin: 0, color: C.inkSoft }}>
            Live numbers from ClinicalTrials.gov aren&apos;t available right now. The search above still works.
          </p>
        </div>
      )}

      <div style={{ ...wrap, padding: "36px 24px 64px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 28 }}>
        <section aria-labelledby="know" style={{ borderLeft: `3px solid ${C.blue}`, paddingLeft: 20 }}>
          <h2 id="know" style={{ ...h2, fontSize: 22 }}>Worth knowing</h2>
          <ul style={{ margin: 0, paddingLeft: 18, color: C.inkSoft, fontSize: 15, display: "grid", gap: 6 }}>
            <li>Taking part is your choice, and you can stop at any time.</li>
            <li>Each study has rules about who can join. The study team checks them with you before you start.</li>
            <li>Talk to your doctor about whether a study is a good fit for you.</li>
          </ul>
        </section>
        {related.length ? (
          <section aria-labelledby="related">
            <h2 id="related" style={{ ...h2, fontSize: 22 }}>Related conditions</h2>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexWrap: "wrap", gap: 8 }}>
              {related.map((o) => (
                <li key={o.slug}>
                  <Link href={`/trials/${o.slug}`} style={{ display: "inline-block", border: `1px solid ${C.line}`, background: C.panel, borderRadius: 999, padding: "4px 14px", fontSize: 14, color: C.ink, textDecoration: "none" }}>
                    {o.name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </TrialsChrome>
  );
}
