// Suggested document titles (Part 23, IDX-06, D72). Shared by Document Intake (browser) and the template copy (server).
// A pattern is plain text with {tokens}; an empty token and the separator before it are left out.

export const TITLE_TOKENS = [
  "doc_type", "artifact", "artifact_num", "study", "country", "site", "site_name", "version", "effective_date", "date", "file_name",
] as const;
export const DEFAULT_TITLE_PATTERN = "{artifact} - {site|country|study}";
/** With an organisation document type (Part 26, RM-07) its name leads the title. */
export const DEFAULT_ORG_TYPE_TITLE_PATTERN = "{doc_type} - {site|country|study}";

export type TitleValues = Partial<Record<(typeof TITLE_TOKENS)[number], string | null | undefined>> & {
  custom?: Record<string, string | null | undefined>;
};

/** Renders a pattern. "{a|b}" takes the first token with a value; unknown tokens resolve to extra (custom) fields. */
export function renderTitle(pattern: string | null | undefined, v: TitleValues): string {
  const value = (token: string): string => {
    for (const t of token.split("|").map((s) => s.trim())) {
      const got = (TITLE_TOKENS as readonly string[]).includes(t) ? v[t as keyof TitleValues] : v.custom?.[t];
      if (typeof got === "string" && got.trim()) return got.trim();
    }
    return "";
  };
  const parts = (pattern?.trim() || DEFAULT_TITLE_PATTERN).split(/(\{[^{}]+\})/);
  const hasText = (s: string) => /[\p{L}\p{N}]/u.test(s);
  let out = "";
  let literal = "";   // text before the next token; kept only if that token has a value
  for (const p of parts) {
    if (!/^\{[^{}]+\}$/.test(p)) { literal += p; continue; }
    const got = value(p.slice(1, -1));
    // A pure separator ("-", ",") is dropped at the start of the title.
    if (got) out += (out || hasText(literal) ? literal : "") + got;
    literal = "";
  }
  if (out) out += literal;
  return out.replace(/\s+/g, " ").trim().slice(0, 300);
}
