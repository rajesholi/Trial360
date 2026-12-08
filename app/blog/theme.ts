// Part 38 (D8): colours and fonts of the public blog, matching the home page (public/index.html).
import { IBM_Plex_Mono, IBM_Plex_Sans, Source_Serif_4 } from "next/font/google";
import localFont from "next/font/local";

const serif = Source_Serif_4({ subsets: ["latin"], weight: ["400", "500", "600"], display: "swap" });
const sans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], display: "swap" });
// The public site's font (public/fonts/fonts.css), used by the blog pages since the 2026-11 restyle.
const display = localFont({ src: "../../public/fonts/reddit-sans-var-latin.woff2", weight: "200 900", display: "swap" });

/** Older palette, still used by the blog editor (/blog/write) and /trials. */
export const C = {
  ink: "#1F2124", inkSoft: "#5A5D61", muted: "#8A8D91", paper: "#F6F5F1", panel: "#FFFFFF", line: "#DAD8D1", lineSoft: "#E7E5DF",
  orange: "#F1590F", orangeDark: "#C7460A", orangeBg: "#FDEEE6", blue: "#1E3A5C", blueDeep: "#13263D", blueBg: "#E8EEF5",
};
/** The public site's palette (public/index.html, trialfinder360.html), used by the public blog pages. */
export const N = {
  navy: "#1F2B4D", inkSoft: "#4A5370", faint: "#5F6784", line: "#DDE0E8", lineSoft: "#E9EBF1",
  orange: "#C9470A", orangeDark: "#9A3412", brand: "#F1590F", peach: "#FDF3EC", blue: "#2A4A86", green: "#1F7A4A",
};
export const F = { serif: serif.style.fontFamily, sans: sans.style.fontFamily, mono: mono.style.fontFamily, display: display.style.fontFamily };

/** Branded artwork for posts without a cover image; the same post always gets the same one. */
export const COVERS = [
  `radial-gradient(circle at 85% 20%, rgba(241,89,15,0.55) 0, transparent 45%), linear-gradient(135deg, #13263D 0%, #1E3A5C 60%, #2C4F78 100%)`,
  `radial-gradient(circle at 15% 85%, rgba(241,89,15,0.45) 0, transparent 50%), linear-gradient(160deg, #1F2124 0%, #2E3238 100%)`,
  `radial-gradient(circle at 80% 80%, rgba(30,58,92,0.55) 0, transparent 50%), linear-gradient(135deg, #C7460A 0%, #F1590F 100%)`,
  `radial-gradient(circle at 20% 20%, rgba(241,89,15,0.35) 0, transparent 45%), linear-gradient(135deg, #2C4F78 0%, #1E3A5C 100%)`,
];
export function coverFor(slug: string): string {
  let h = 0;
  for (const ch of slug) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COVERS[h % COVERS.length];
}

/** Post-body stylesheet (lib/blog.ts PROSE_CSS) in the public site's font and colours. The editor's preview uses the
 *  same function, so a draft looks the way the published post will. */
export function proseCss(prose: string): string {
  return prose.replaceAll("'Source Serif 4',Georgia,serif", F.display).replaceAll("'IBM Plex Sans',system-ui,sans-serif", F.display)
    .replaceAll("'IBM Plex Mono',monospace", F.mono)
    + `[data-prose]{color:#2E3654}[data-prose] h1,[data-prose] h2,[data-prose] h3{font-weight:700;color:${N.navy};letter-spacing:-0.02em}`
    + `[data-prose] a{color:${N.orange}}[data-prose] blockquote{color:${N.inkSoft};font-style:italic}`;
}
