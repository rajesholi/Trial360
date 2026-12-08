import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { csvRecords } from "@/lib/csv";
import { buildResponse, checkBank, type BankRow, shareableEvidence, trustStatusMarkdown, weakestStatus } from "@/lib/trust";

const today = "2026-10-12";
const requirementStatus = new Map([
  ["SIG-01", "Verified by test"],
  ["HLT-07", "Not built"],
  ["REG-14", "Process / platform"],
  ["PLT-01", "Partial (tested part verified)"],
]);
const files = new Set(["docs/validation/validation-plan.md"]);
const ctx = { requirementStatus, exists: (p: string) => files.has(p), today, clientNames: ["acme"] };

const row = (over: Partial<BankRow> = {}): BankRow => ({
  id: "DD-001", domain: "part11", question: "Q?", answer: "A.", status: "Available", evidence: "SIG-01",
  planned_date: "", owner: "Claude", last_verified: today, ...over,
});
const errors = (rows: BankRow[]) => checkBank(rows, ctx).filter((f) => f.level === "error").map((f) => f.message);

describe("trust question bank check (Part 32, D132)", () => {
  it("accepts an Available answer backed by a verified requirement and an existing file", () => {
    expect(errors([row({ evidence: "SIG-01 docs/validation/validation-plan.md" })])).toEqual([]);
  });

  it("fails an Available answer that cites a requirement which is not built (mutation)", () => {
    expect(errors([row({ evidence: "HLT-07" })])).toEqual(['says Available but HLT-07 is "Not built"']);
    expect(errors([row({ evidence: "REG-14" })])[0]).toMatch(/Process \/ platform/);
    expect(errors([row({ evidence: "PLT-01" })])[0]).toMatch(/Partial/);
  });

  it("lets Partial and Planned answers cite unfinished requirements", () => {
    expect(errors([row({ status: "Partial", evidence: "PLT-01 HLT-07" })])).toEqual([]);
  });

  it("fails missing evidence files, unknown requirements and Available without evidence", () => {
    expect(errors([row({ evidence: "docs/nope.md" })])).toEqual(["evidence not found: docs/nope.md"]);
    expect(errors([row({ evidence: "ZZZ-01" })])).toEqual(["unknown requirement ZZZ-01"]);
    expect(errors([row({ evidence: "" })])).toEqual(["Available needs evidence"]);
  });

  it("needs a future planned date for Planned answers", () => {
    expect(errors([row({ status: "Planned", evidence: "" })])).toEqual(["Planned needs planned_date (YYYY-MM-DD)"]);
    expect(errors([row({ status: "Planned", evidence: "", planned_date: "2026-10-01" })])[0]).toMatch(/has passed/);
    expect(errors([row({ status: "Planned", evidence: "", planned_date: "2026-12-01" })])).toEqual([]);
  });

  it("rejects bad ids, duplicates, unknown domains/statuses and client names", () => {
    expect(errors([row({ id: "X1" })])).toContain("id must look like DD-001");
    expect(errors([row(), row()])).toContain("duplicate id");
    expect(errors([row({ domain: "misc" })])).toContain('unknown domain "misc"');
    expect(errors([row({ status: "Yes" })])).toContain('unknown status "Yes"');
    expect(errors([row({ answer: "Built for ACME." })])[0]).toMatch(/names a client/);
  });

  it("warns when an answer has not been verified for 180 days", () => {
    const f = checkBank([row({ last_verified: "2026-01-01" })], ctx);
    expect(f).toEqual([{ id: "DD-001", level: "warning", message: "not verified for more than 180 days" }]);
  });

  it("summarises counts, owner actions and plans", () => {
    const md = trustStatusMarkdown([row(), row({ id: "DD-002", status: "Owner action", question: "Entity?" }),
      row({ id: "DD-003", status: "Planned", planned_date: "2026-11-01", question: "Matrix?" })], [], today);
    expect(md).toContain("**3 questions:** Available 1 · Partial 0 · Planned 1 · Not available 0 · Owner action 1");
    expect(md).toContain("- **DD-002** (Claude) Entity?");
    expect(md).toContain("- 2026-11-01 **DD-003** Matrix?");
  });

  it("drafts a client response: weakest status wins, internal evidence and owners stay out (32c)", () => {
    const bank = new Map([
      ["DD-001", row({ id: "DD-001", evidence: "SIG-01 docs/trust/part11-matrix.md tests/integration/qc-api.test.ts", answer: "Signed." })],
      ["DD-002", row({ id: "DD-002", status: "Owner action", owner: "Counsel", answer: "In the contract.", question: "Clause?" })],
    ]);
    expect(weakestStatus(["Available", "Partial", "Owner action"])).toBe("Owner action");
    expect(shareableEvidence("SIG-01 docs/trust/part11-matrix.md tests/integration/x.test.ts docs/trust/question-bank.csv lib/a.ts"))
      .toEqual(["docs/trust/part11-matrix.md"]);
    const { markdown, unknown } = buildResponse("acme", [
      { ref: "Q1", question: "E-signatures?", dd: "DD-001" },
      { ref: "Q2", question: "Contract?", dd: "DD-001 DD-002 DD-999" },
    ], bank, today);
    expect(unknown).toEqual(["Q2: DD-999"]);
    expect(markdown).toContain("| Available | 1 |");
    expect(markdown).toContain("| Owner action | 1 |");
    expect(markdown).toContain("### Q2 · Contract?\n\n**Status: Owner action**");
    expect(markdown).toContain("Evidence: `trust/part11-matrix.md`");
    expect(markdown).not.toMatch(/tests\/integration|SIG-01|Counsel|Claude/);
  });

  it("the real bank is valid against the current traceability matrix", () => {
    const read = (p: string) => readFileSync(p, "utf8");
    const rows = csvRecords(read("docs/trust/question-bank.csv")).records as unknown as BankRow[];
    const status = new Map(csvRecords(read("docs/validation/traceability-matrix.csv")).records.map((r) => [r.id, r.status]));
    const real = checkBank(rows, { requirementStatus: status, exists: (p) => { try { read(p); return true; } catch { return false; } }, today });
    expect(real.filter((f) => f.level === "error")).toEqual([]);
    expect(rows.length).toBeGreaterThan(100);
  });
});
