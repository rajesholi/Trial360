// Part 32 (D130, D132): checks on the due-diligence question bank (docs/trust/question-bank.csv) so an answer can
// never claim more than the system does. Pure functions: the script scripts/trust-check.mjs supplies the
// traceability statuses, a file-exists test and today's date. No imports, so Node can run it directly.

export const TRUST_STATUSES = ["Available", "Partial", "Planned", "Not available", "Owner action"] as const;
export const TRUST_DOMAINS = [
  "company", "product", "validation", "part11", "standards", "tmf", "device", "integration", "ai", "security",
  "privacy", "continuity", "support", "inspection", "commercial", "contract", "exit", "references",
] as const;

export type BankRow = {
  id: string; domain: string; question: string; answer: string; status: string; evidence: string;
  planned_date: string; owner: string; last_verified: string;
};
export type TrustFinding = { id: string; level: "error" | "warning"; message: string };
export type TrustContext = {
  requirementStatus: Map<string, string>;   // requirement ID → traceability status
  exists: (path: string) => boolean;         // repo-relative path
  today: string;                             // YYYY-MM-DD
  clientNames?: string[];                    // answers must not name a client (D130)
  staleDays?: number;
};

// Traceability statuses that support an "Available" answer. Partial, Not built, Designed only, Process /
// platform (owner actions such as the restore drill) and Not traced do not.
const SUPPORTS_AVAILABLE = new Set(["Verified by test", "Implemented (no test cites it)", "Not provided (by design)"]);
const REQ_ID = /^[A-Z]{2,4}-\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function evidenceTokens(evidence: string): { requirements: string[]; paths: string[] } {
  const tokens = evidence.split(/\s+/).filter(Boolean);
  return { requirements: tokens.filter((t) => REQ_ID.test(t)), paths: tokens.filter((t) => !REQ_ID.test(t)) };
}

export function checkBank(rows: BankRow[], ctx: TrustContext): TrustFinding[] {
  const out: TrustFinding[] = [];
  const err = (id: string, message: string) => out.push({ id, level: "error", message });
  const seen = new Set<string>();
  const stale = ctx.staleDays ?? 180;

  for (const r of rows) {
    const id = r.id || "(no id)";
    if (!/^DD-\d{3}$/.test(r.id)) err(id, "id must look like DD-001");
    if (seen.has(r.id)) err(id, "duplicate id");
    seen.add(r.id);
    if (!(TRUST_DOMAINS as readonly string[]).includes(r.domain)) err(id, `unknown domain "${r.domain}"`);
    if (!(TRUST_STATUSES as readonly string[]).includes(r.status)) err(id, `unknown status "${r.status}"`);
    if (!r.question.trim() || !r.answer.trim()) err(id, "question and answer are required");
    if (!r.owner.trim()) err(id, "owner is required");

    for (const name of ctx.clientNames ?? []) {
      if (name && new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(`${r.question} ${r.answer}`)) {
        err(id, `names a client ("${name}"); the bank must be client-neutral`);
      }
    }

    const { requirements, paths } = evidenceTokens(r.evidence);
    for (const p of paths) if (!ctx.exists(p)) err(id, `evidence not found: ${p}`);
    for (const q of requirements) {
      const s = ctx.requirementStatus.get(q);
      if (!s) err(id, `unknown requirement ${q}`);
      else if (r.status === "Available" && !SUPPORTS_AVAILABLE.has(s)) err(id, `says Available but ${q} is "${s}"`);
    }
    if (r.status === "Available" && !requirements.length && !paths.length) err(id, "Available needs evidence");

    if (r.status === "Planned") {
      if (!DATE.test(r.planned_date)) err(id, "Planned needs planned_date (YYYY-MM-DD)");
      else if (r.planned_date < ctx.today) err(id, `planned date ${r.planned_date} has passed; update the answer`);
    }

    if (!DATE.test(r.last_verified)) err(id, "last_verified (YYYY-MM-DD) is required");
    else if (daysBetween(r.last_verified, ctx.today) > stale) {
      out.push({ id, level: "warning", message: `not verified for more than ${stale} days` });
    }
  }
  return out;
}

// ---- Part 32c (D134): response draft for one client questionnaire ----

export type MappingRow = { ref: string; question: string; dd: string };

// Weakest status first: a client question answered by several bank rows takes the weakest of them.
const WEAKNESS = ["Not available", "Owner action", "Planned", "Partial", "Available"];
export const weakestStatus = (statuses: string[]) =>
  statuses.slice().sort((a, b) => WEAKNESS.indexOf(a) - WEAKNESS.indexOf(b))[0] ?? "Not available";

/** Evidence a client can be given: shareable documents only (requirement IDs and test files stay internal). */
export function shareableEvidence(evidence: string): string[] {
  return evidenceTokens(evidence).paths.filter((p) => /^docs\/(trust|validation|enterprise|api|standards)\/.+\.(md|csv)$/.test(p) && p !== "docs/trust/question-bank.csv");
}

export function buildResponse(title: string, mapping: MappingRow[], bank: Map<string, BankRow>, today: string): { markdown: string; unknown: string[] } {
  const unknown: string[] = [];
  const out: string[] = [];
  const counts = new Map<string, number>();
  const open: { ref: string; status: string; row: BankRow }[] = [];
  const body: string[] = [];

  for (const m of mapping) {
    const ids = m.dd.split(/\s+/).filter(Boolean);
    const rows = ids.map((id) => bank.get(id)).filter((r): r is BankRow => !!r);
    for (const id of ids) if (!bank.has(id)) unknown.push(`${m.ref}: ${id}`);
    const status = rows.length ? weakestStatus(rows.map((r) => r.status)) : "Not available";
    counts.set(status, (counts.get(status) ?? 0) + 1);
    body.push(`### ${m.ref} · ${m.question}`, "", `**Status: ${status}**`, "");
    for (const r of rows) {
      body.push(rows.length > 1 ? `- *(${r.status})* ${r.answer}` : r.answer);
      if (r.status !== "Available" && r.status !== "Partial") open.push({ ref: m.ref, status: r.status, row: r });
    }
    const docs = [...new Set(rows.flatMap((r) => shareableEvidence(r.evidence)))];
    const dates = rows.filter((r) => r.status === "Planned").map((r) => r.planned_date);
    if (rows.length > 1) body.push("");
    if (dates.length) body.push("", `Planned by: ${dates.sort().join(", ")}`);
    if (docs.length) body.push("", `Evidence: ${docs.map((d) => `\`${d.replace(/^docs\//, "")}\``).join(", ")}`);
    body.push("");
  }

  out.push(`# Response: ${title}`, "", `Draft generated ${today} from the Trial360 question bank. **Review before sending.**`, "",
    "Status key: **Available**: exists today with evidence · **Partial**: exists in part, gap stated · " +
    "**Planned**: dated commitment · **Owner action**: company, contract or third-party item in progress · " +
    "**Not available**: does not exist today.", "",
    "## Summary", "", "| Status | Questions |", "|---|---:|",
    ...WEAKNESS.slice().reverse().map((s) => `| ${s} | ${counts.get(s) ?? 0} |`), `| **Total** | **${mapping.length}** |`, "");
  if (open.length) {
    out.push("## Open items", "", "| Ref | Status | Item | Date |", "|---|---|---|---|");
    const seen = new Set<string>();
    for (const o of open) {
      if (seen.has(o.row.id)) continue;
      seen.add(o.row.id);
      out.push(`| ${o.ref} | ${o.status} | ${o.row.question.replace(/\|/g, "/")} | ${o.row.planned_date || "-"} |`);
    }
    out.push("");
  }
  out.push("## Answers", "", ...body);
  return { markdown: out.join("\n"), unknown };
}

/** Markdown summary for docs/trust/trust-status.md. */
export function trustStatusMarkdown(rows: BankRow[], findings: TrustFinding[], today: string): string {
  const statuses = TRUST_STATUSES as readonly string[];
  const byDomain = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const m = byDomain.get(r.domain) ?? new Map<string, number>();
    m.set(r.status, (m.get(r.status) ?? 0) + 1);
    byDomain.set(r.domain, m);
  }
  const total = (s: string) => rows.filter((r) => r.status === s).length;
  const lines = [
    "# Due-diligence readiness (generated)",
    "",
    `Generated by \`node scripts/trust-check.mjs\` on ${today} from \`docs/trust/question-bank.csv\`. Do not edit by hand.`,
    "",
    `**${rows.length} questions:** ` + statuses.map((s) => `${s} ${total(s)}`).join(" · "),
    "",
    "| Domain | " + statuses.join(" | ") + " |",
    "|---|" + statuses.map(() => "---:").join("|") + "|",
    ...[...byDomain.keys()].sort().map((d) => `| ${d} | ` + statuses.map((s) => byDomain.get(d)!.get(s) ?? 0).join(" | ") + " |"),
    "",
    "## Owner actions",
    "",
    ...rows.filter((r) => r.status === "Owner action").map((r) => `- **${r.id}** (${r.owner}) ${r.question}`),
    "",
    "## Planned",
    "",
    ...rows.filter((r) => r.status === "Planned").sort((a, b) => a.planned_date.localeCompare(b.planned_date))
      .map((r) => `- ${r.planned_date} **${r.id}** ${r.question}`),
    "",
    "## Check findings",
    "",
    ...(findings.length ? findings.map((f) => `- ${f.level === "error" ? "❌" : "⚠️"} ${f.id}: ${f.message}`) : ["None."]),
    "",
  ];
  return lines.join("\n");
}
