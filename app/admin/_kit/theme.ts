// Part 43 F: shared look of the platform admin portals (/admin for TMF360, /site360/admin for Site360).
// Colours, font and card shapes follow the public site design (trial360.html / landing.html): navy ink, the site's
// orange, warm peach tints, Reddit Sans, rounded cards with a soft navy shadow.
export const P = {
  primary: "#C9470A", primaryLight: "#FDF3EC", primaryDark: "#9A3412", brand: "#F1590F",
  navy: "#1F2B4D", navyLight: "#25335E",
  text: "#1F2B4D", textSec: "#4A5370", textTert: "#5F6784", textMuted: "#8A91A8",
  bg: "#FFFFFF", bgSec: "#F7F7FA", bgTert: "#EEF0F5", page: "#FBF8F5",
  border: "#E3E6EE", borderSec: "#CBD0DB",
  success: "#1F7A4A", successLight: "#E3F4EA", successDark: "#17603A",
  danger: "#B4232C", dangerLight: "#FDECEC",
  warning: "#B86E0A", warningLight: "#FFF4E0",
  blue: "#2F5BD3", blueLight: "#EAF0FD", blueDark: "#2349A8",
  purple: "#6A4FD1", purpleLight: "#F1EEFC",
};

/** The site font, with system fallbacks. Loaded from /fonts/fonts.css by the screens that use it. */
export const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
export const FONTS_CSS = "/fonts/fonts.css";

/** Soft navy shadow used on every card. */
export const SHADOW = "0 14px 32px -22px rgba(31,43,77,.38), 0 3px 8px -4px rgba(31,43,77,.08)";
/** Warm page background with faint orange and blue glows (same feel as the public hero). */
export const WARM_BG =
  "radial-gradient(760px 460px at -4% -8%, rgba(253,222,198,.95), transparent 70%), radial-gradient(620px 420px at 104% 70%, rgba(253,228,208,.75), transparent 70%), " +
  "radial-gradient(420px 300px at 30% 96%, rgba(124,140,232,.18), transparent 70%), linear-gradient(180deg,#FFF7F1 0%,#FFFFFF 100%)";
/** Navy gradient of the site's closing card and footer band. */
export const NAVY_BG = "radial-gradient(80% 50% at 100% 100%, rgba(241,89,15,.22), transparent 60%), linear-gradient(170deg,#1C2748 0%,#25335E 100%)";
/** Orange gradient of the site's primary buttons. */
export const BTN_BG = "linear-gradient(180deg,#E2652B 0%,#C9480F 100%)";

export const priorityColor = (p: string | null) => p === "High" ? "#D6323B" : p === "Medium" ? "#E0920F" : "#22A562";
export const statusBg = (s: string | null) => s === "Open" ? P.blueLight : s === "In progress" ? P.primaryLight : P.successLight;
export const statusColor = (s: string | null) => s === "Open" ? P.blueDark : s === "In progress" ? P.primary : P.successDark;

export const th = { textAlign: "left" as const, padding: "12px 14px", fontSize: "11px", fontWeight: 700, color: P.textTert, textTransform: "uppercase" as const, letterSpacing: ".05em", background: P.bgSec };
export const td = { padding: "12px 14px", fontSize: "13px", color: P.textSec };
export const card = { background: P.bg, border: `1px solid ${P.border}`, borderRadius: "16px", overflow: "hidden" as const, boxShadow: SHADOW };
export const h1 = { fontSize: "20px", fontWeight: 700, color: P.text, margin: 0, letterSpacing: "-0.02em" };
export const smallBtn = (bg: string, fg: string, border = "none") =>
  ({ fontSize: "11.5px", fontWeight: 600, padding: "5px 12px", background: bg, color: fg, border, borderRadius: "999px", cursor: "pointer" });

export const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString() : "-");
export const fmtWhen = (s: string | null) => (s ? new Date(s).toLocaleString() : "-");
