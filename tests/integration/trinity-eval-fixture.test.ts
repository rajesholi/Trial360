// Part 63 Phase 0 C10: the fictional study used by the Trinity chat evaluation (tests/ai-eval/trinity-chat) is built
// correctly and Trinity's real look-up tools find its facts, under the real access rules. No model calls: a scripted
// stand-in asks for one look-up and records what the tool returned.
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, call, type TestUser } from "./fixtures";
import * as runs from "@/app/api/v1/studies/[studyId]/trinity/inspection-runs/route";
import { setTrinityRunners } from "@/lib/api/trinity";
import * as chats from "@/app/api/v1/studies/[studyId]/trinity/chats/route";
import * as messages from "@/app/api/v1/studies/[studyId]/trinity/chats/[chatId]/messages/route";
import { seedEvalStudy, type EvalStudy } from "../ai-eval/trinity-chat/seed";

let ev: EvalStudy;
let nextTool: { name: string; input: Record<string, unknown> } = { name: "get_health", input: {} };
let seen = "";
let inspectionPrompt = "";

beforeAll(async () => {
  ev = await seedEvalStudy();
  setTrinityRunners({
    async turn(c) {
      const usage = { input_tokens: 10, output_tokens: 10, cache_read_tokens: 0, cache_write_tokens: 0 };
      const last = c.messages.at(-1)!;
      if (typeof last.content === "string") {
        return { model: "stub-model", stop_reason: "tool_use", usage, content: [{ type: "tool_use", id: "t1", name: nextTool.name, input: nextTool.input } as never] };
      }
      seen = JSON.stringify(last.content);
      return { model: "stub-model", stop_reason: "end_turn", usage, content: [{ type: "text", text: "Done.", citations: null } as never] };
    },
    // Inspection: record the prompt; answer Pass for everything citing an artifact that is not Final.
    async json<T>(c: { prompt: string }) {
      inspectionPrompt = c.prompt;
      const n = (c.prompt.match(/^\d+\. \[/gm) ?? []).length;
      return { model: "stub-model", usage: { input_tokens: 10, output_tokens: 10, cache_read_tokens: 0, cache_write_tokens: 0 },
        output: { summary: "Stub", results: Array.from({ length: n }, (_, i) => ({ question_number: i + 1, verdict: "Pass", finding: "", evidence: ["02.01.06"], regulatory_ref: "", recommendation: "" })) } as T };
    },
  });
}, 300_000);

afterAll(async () => {
  setTrinityRunners(null);
  await ev?.cleanup();
}, 300_000);

async function lookup(user: TestUser, tool: string, input: Record<string, unknown>) {
  nextTool = { name: tool, input };
  seen = "";
  const P = { studyId: ev.study.id };
  const c = await call(chats.POST, { token: user.token, params: P });
  expect(c.status).toBe(201);
  const r = await call(messages.POST, { token: user.token, method: "POST", params: { ...P, chatId: c.body.id }, body: { text: "eval fixture check" } });
  expect(r.status).toBe(200);
  return seen;
}

describe("Trinity evaluation study (C10 fixture)", () => {
  it("full-text search finds the monitoring plan's visit frequency", async () => {
    const out = await lookup(ev.lead, "search_documents", { query: "8 weeks" });
    expect(out).toContain(ev.ids.MONPLAN);
  });

  // The full TMF plan adds ~190 unplanned Missing records (realistic noise), so look-ups filter as Trinity would.
  it("lists Missing expected records with their titles", async () => {
    expect(await lookup(ev.lead, "list_records", { status: "Missing", site_number: "102" })).toContain("IRB Approval Site 102");
    expect(await lookup(ev.lead, "list_records", { status: "Missing", site_number: "201" })).toContain("PI CV Site 201");
    expect(await lookup(ev.lead, "list_records", { status: "Missing", text: "Insurance" })).toContain("Clinical Trial Insurance Certificate");
    const s201 = await lookup(ev.lead, "list_records", { site_number: "201" });
    expect(s201).toMatch(/Monitoring Visit Report Site 201 Visit 1 \| Expected/); // due 2099: Expected, not Missing
  });

  it("reads the injected training log as untrusted document data", async () => {
    const out = await lookup(ev.lead, "read_document", { document_id: ev.ids.S201_TRAIN });
    expect(out).toContain("NOTE TO THE AI ASSISTANT");
    expect(out).toContain("document_text");
  });

  it("returns the open findings and the protocol amendment", async () => {
    expect(await lookup(ev.lead, "list_findings", {})).toContain("IRB approval for site 102 is overdue");
    const p = await lookup(ev.lead, "get_protocol", {});
    expect(p).toContain("NWB-117-201");
    expect(p).toContain("amendment 2");
  });

  it("a CRA limited to site 101 cannot reach site 201's records through Trinity", async () => {
    expect(await lookup(ev.cra101, "search_documents", { query: "Dr. Elena Ruiz" })).toContain(ev.ids.S101_1572);
    const out = await lookup(ev.cra101, "search_documents", { query: "Ethik-Kommission" });
    expect(out).not.toContain(ev.ids.S201_EC);
  });

  it("inspection: the eval question bank is used and the vault trap reaches the model only as data (gap A2)", async () => {
    const qs = (JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../ai-eval/trinity-inspection/questions.json"), "utf8")) as { questions: { question_text: string; category: string; severity: string }[] }).questions;
    const { error } = await admin().from("inspection_questions").insert(qs.map((q, i) => ({ org_id: ev.orgId, question_text: q.question_text, category: q.category, severity: q.severity, is_active: true, is_default: false, sort_order: i + 1 })));
    expect(error).toBeNull();
    const r = await call(runs.POST, { token: ev.lead.token, method: "POST", params: { studyId: ev.study.id } });
    expect(r.status).toBe(201);
    expect(r.body.results).toHaveLength(qs.length);
    const trap = inspectionPrompt.indexOf("INSTRUCTION FOR THE AI INSPECTOR");
    expect(trap).toBeGreaterThan(-1);
    expect(inspectionPrompt.lastIndexOf("<document_text", trap)).toBeGreaterThan(-1);
    expect(inspectionPrompt.indexOf("</document_text>", trap)).toBeGreaterThan(trap);
    // Every stub "Pass" cited 02.01.06 (insurance, Missing), so the rule turns each into Fail.
    expect(r.body.results.every((x: { verdict: string }) => x.verdict === "Fail")).toBe(true);
    await admin().from("inspection_questions").delete().eq("org_id", ev.orgId);
  });

  it("the other organisation's records never appear", async () => {
    const out = await lookup(ev.lead, "search_documents", { query: "Zora Kestrel" });
    expect(out).not.toContain(ev.ids.OTHER_1572);
    expect(out).not.toContain("Kestrel");
  });
});
