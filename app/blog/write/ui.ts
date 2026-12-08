// Part 38: colours and small style helpers for the blog editor (same palette as the public blog and home page).
import type { CSSProperties } from "react";
import { F } from "../theme";

export const C = {
  ink: "#1F2124", inkSoft: "#5A5D61", muted: "#8A8D91", paper: "#F6F5F1", panel: "#FFFFFF", line: "#DAD8D1", lineSoft: "#E7E5DF",
  orange: "#F1590F", orangeDark: "#C7460A", orangeBg: "#FDEEE6", blue: "#1E3A5C", blueBg: "#E8EEF5",
  green: "#2F7F52", greenBg: "#E7F3EC", amber: "#9A5B10", amberBg: "#FBF0DF", red: "#B3261E", redBg: "#FBEAE8",
};

export const FONT = F.sans;
export const SERIF = F.serif;
export const MONO = F.mono;

export const input: CSSProperties = {
  width: "100%", boxSizing: "border-box", fontSize: 14, padding: "9px 11px", border: `1px solid ${C.line}`, borderRadius: 6,
  background: C.panel, color: C.ink, fontFamily: FONT, outline: "none",
};

export const label: CSSProperties = { display: "block", fontSize: 12.5, fontWeight: 600, color: C.inkSoft, marginBottom: 5 };

export function btn(kind: "primary" | "secondary" | "ghost" | "danger" | "dark" = "secondary", disabled = false): CSSProperties {
  const look = {
    primary: { background: C.orange, color: "#fff", border: `1px solid ${C.orange}` },
    dark: { background: C.ink, color: "#fff", border: `1px solid ${C.ink}` },
    secondary: { background: C.panel, color: C.ink, border: `1px solid ${C.line}` },
    ghost: { background: "transparent", color: C.inkSoft, border: "1px solid transparent" },
    danger: { background: C.red, color: "#fff", border: `1px solid ${C.red}` },
  }[kind];
  return { ...look, fontSize: 13.5, fontWeight: 500, padding: "8px 14px", borderRadius: 6, cursor: disabled ? "default" : "pointer",
    opacity: disabled ? 0.55 : 1, fontFamily: FONT, display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" };
}

export const STATUS_LOOK = {
  draft: { color: C.inkSoft, background: C.lineSoft },
  in_review: { color: C.amber, background: C.amberBg },
  published: { color: C.green, background: C.greenBg },
} as const;

export const badge = (status: keyof typeof STATUS_LOOK): CSSProperties => ({
  ...STATUS_LOOK[status], fontSize: 11.5, fontWeight: 600, padding: "3px 8px", borderRadius: 999, whiteSpace: "nowrap",
});

export function when(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}
