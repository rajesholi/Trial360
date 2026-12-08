// TrialFinder: every condition that has its own page, grouped by body system. Static; the list lives in lib/trialConditions.ts.
import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/blogPublic";
import { CONDITION_GROUPS, TRIAL_CONDITIONS } from "@/lib/trialConditions";
import { C, F, TrialsChrome, wrap } from "./ui";

export const metadata: Metadata = {
  title: "Clinical trials by condition | TrialFinder",
  description: "Browse clinical trials that are looking for volunteers, by condition: cancer, heart disease, diabetes, mental health and more. Live data from ClinicalTrials.gov.",
  alternates: { canonical: `${SITE_URL}/trials` },
  openGraph: { type: "website", url: `${SITE_URL}/trials`, title: "Clinical trials by condition | TrialFinder", siteName: "Trial360 OS",
    description: "Browse clinical trials that are looking for volunteers, by condition.", images: [{ url: `${SITE_URL}/images/trialfinder-og.png`, width: 1200, height: 630 }] },
};

export default function TrialsIndex() {
  return (
    <TrialsChrome>
      <section style={{ borderBottom: `1px solid ${C.line}` }}>
        <div style={{ ...wrap, padding: "40px 24px 32px" }}>
          <h1 style={{ fontFamily: F.serif, fontWeight: 500, fontSize: "clamp(32px, 4.4vw, 48px)", lineHeight: 1.1, letterSpacing: "-0.025em", margin: 0 }}>
            Clinical trials by condition
          </h1>
          <p style={{ fontSize: 18, color: C.inkSoft, maxWidth: 640, margin: "14px 0 0" }}>
            Choose a condition to see how many studies are recruiting, where they are and which were updated recently.
            Don&apos;t see yours?{" "}
            <a href="/trialfinder360.html" style={{ color: C.blue, textDecoration: "underline", textUnderlineOffset: 3 }}>Search any condition</a>.
          </p>
        </div>
      </section>
      <div style={{ ...wrap, padding: "32px 24px 72px", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "28px 32px" }}>
        {CONDITION_GROUPS.map((g, i) => (
          <section key={g} aria-labelledby={`group-${i}`}>
            <h2 id={`group-${i}`} style={{ fontSize: 13.5, fontWeight: 600, color: C.inkSoft, margin: "0 0 8px", paddingBottom: 8, borderBottom: `1px solid ${C.ink}` }}>{g}</h2>
            <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
              {TRIAL_CONDITIONS.filter((c) => c.group === g).map((c) => (
                <li key={c.slug} style={{ borderBottom: `1px dashed ${C.lineSoft}` }}>
                  <Link href={`/trials/${c.slug}`} style={{ display: "block", padding: "7px 0", color: C.ink, textDecoration: "none", fontSize: 16 }}>
                    {c.name} clinical trials <span aria-hidden="true" style={{ color: C.inkFaint }}>→</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </TrialsChrome>
  );
}
