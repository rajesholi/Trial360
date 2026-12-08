// Part 42b: Trinity server API. No model calls are made (runners are stubbed).
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import { setModelRunner } from "@/lib/api/ai";
import { PROMPTS, setTrinityRunners } from "@/lib/api/trinity";
import * as chats from "@/app/api/v1/studies/[studyId]/trinity/chats/route";
import * as chat from "@/app/api/v1/studies/[studyId]/trinity/chats/[chatId]/route";
import * as messages from "@/app/api/v1/studies/[studyId]/trinity/chats/[chatId]/messages/route";
import * as feedback from "@/app/api/v1/studies/[studyId]/trinity/chats/[chatId]/feedback/route";
import * as budget from "@/app/api/v1/trinity/budget/route";
import * as vault from "@/app/api/v1/studies/[studyId]/trinity/vault/route";
import * as vaultItem from "@/app/api/v1/studies/[studyId]/trinity/vault/[vaultId]/route";
import * as identity from "@/app/api/v1/studies/[studyId]/trinity/identity/route";
import * as runs from "@/app/api/v1/studies/[studyId]/trinity/inspection-runs/route";
import * as run from "@/app/api/v1/studies/[studyId]/trinity/inspection-runs/[runId]/route";
import * as questions from "@/app/api/v1/trinity/inspection-questions/route";
import * as question from "@/app/api/v1/trinity/inspection-questions/[questionId]/route";

const fx = new Fixtures();
let orgA: string;
let lead: TestUser, lead2: TestUser, cra: TestUser, outsider: TestUser, sysadmin: TestUser;
let study: { id: string; code: string };
const stored: string[] = [];
let lastBrief = "";
let docId: string;

beforeAll(async () => {
  orgA = await fx.org("p42b");
  const orgB = await fx.org("p42b-other");
  lead = await fx.user("p42b-lead", { orgId: orgA, role: "TMF Lead" });
  lead2 = await fx.user("p42b-lead2", { orgId: orgA, role: "TMF Lead" });
  cra = await fx.user("p42b-cra", { orgId: orgA, role: "CRA" });
  outsider = await fx.user("p42b-out", { orgId: orgB, role: "TMF Lead" });
  sysadmin = await fx.user("p42b-admin", { orgId: orgA, role: "System Administrator" });
  study = await fx.study(orgA, "trinity42b");
  await fx.member(orgA, study.code, cra, "CRA");
  docId = await fx.document({ orgId: orgA, userId: lead.id, studyId: study.code, title: "Monitoring Plan" });
  setTrinityRunners({
    async turn(c, onText) {
      lastBrief = c.brief;
      const last = c.messages.at(-1)!;
      const question = [...c.messages].reverse().find((m) => m.role === "user" && typeof m.content === "string")?.content;
      const usage = { input_tokens: 1000, output_tokens: 100, cache_read_tokens: 0, cache_write_tokens: 0 };
      // One look-up, then the answer; the question "loop" keeps asking for look-ups until tools are taken away.
      const fresh = typeof last.content === "string";
      if (c.allowTools && (fresh || question === "loop")) {
        return { model: "stub-model", stop_reason: "tool_use", usage, content: [{ type: "tool_use", id: `t${Math.random()}`, name: "get_record", input: { document_id: docId } } as never] };
      }
      const saw = JSON.stringify(last).includes("[R1]");
      const text = saw ? "The monitoring plan is a draft [R1]. Unknown [R9]." : "Nothing found.";
      onText(text);
      return { model: "stub-model", stop_reason: "end_turn", usage, content: [{ type: "text", text, citations: null } as never] };
    },
    async json<T>() {
      return { model: "stub-model", usage: { input_tokens: 5000, output_tokens: 2000, cache_read_tokens: 0, cache_write_tokens: 0 }, output: { summary: "Stub summary", results: [
        { question_number: 1, verdict: "Pass", finding: "Looks fine", evidence: ["99.99.99"], regulatory_ref: "ICH E6(R3) C.1", recommendation: "" },
        { question_number: 2, verdict: "Fail", finding: "Missing", evidence: [], regulatory_ref: "ICH E6(R3) C.2", recommendation: "File it" },
      ] } as T };
    },
  });
  setModelRunner(async <T,>() => ({ model: "stub-model", output: {
    protocol_number: "P42B-001", sponsor_name: "Trial360 OS", study_title: "A test study", phase: "II", imp_name: "X", indication: "Y",
    primary_endpoint: null, study_duration: null, planned_sites: [], countries: ["US"], irb_names: [], key_milestones: [], expected_documents: [],
  } as T }));
});

afterAll(async () => {
  setTrinityRunners(null);
  setModelRunner(null);
  const a = admin();
  if (stored.length) await a.storage.from("Documents").remove(stored);
  await a.from("study_vault").delete().eq("org_id", orgA);
  await a.from("study_identity").delete().eq("org_id", orgA);
  await a.from("trinity_chats").delete().eq("org_id", orgA);
  await a.from("inspection_questions").delete().eq("org_id", orgA);
  await a.from("ai_settings").delete().eq("org_id", orgA);
  await a.from("trinity_feedback").delete().eq("org_id", orgA);
  await a.from("trinity_budgets").delete().eq("org_id", orgA);
  await fx.cleanup();
});

const P = () => ({ studyId: study.id });

async function storeVaultFile(user: TestUser, name: string, bytes: Uint8Array, type: string) {
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `vault/${orgA}/${study.code}/${hash}.${name.split(".").pop()}`;
  const { error } = await user.db.storage.from("Documents").upload(path, bytes, { contentType: type, upsert: true });
  if (error) throw error;
  stored.push(path);
  return { file_path: path, file_name: name, file_type: type, file_hash: hash };
}

describe("authentication and isolation", () => {
  it.each([
    ["chats GET", chats.GET], ["chats POST", chats.POST], ["vault GET", vault.GET], ["identity GET", identity.GET], ["runs GET", runs.GET], ["runs POST", runs.POST],
  ] as const)("%s refuses anonymous callers", async (_, h) => {
    expect((await call(h as never, { params: P() })).status).toBe(401);
  });

  it("questions refuse anonymous callers", async () => {
    expect((await call(questions.GET as never, {})).status).toBe(401);
  });

  it("another organisation cannot reach the study", async () => {
    expect((await call(chats.GET, { token: outsider.token, params: P() })).status).toBe(404);
    expect((await call(vault.GET, { token: outsider.token, params: P() })).status).toBe(404);
    expect((await call(runs.GET, { token: outsider.token, params: P() })).status).toBe(404);
  });
});

describe("chats", () => {
  let chatId: string;

  it("starts a chat with a server time and the greeting", async () => {
    const r = await call(chats.POST, { token: lead.token, params: P() });
    expect(r.status).toBe(201);
    chatId = r.body.id;
    expect(r.body.messages[0].role).toBe("ai");
    expect(Math.abs(Date.parse(r.body.created_at) - Date.now())).toBeLessThan(120000);
  });

  it("looks facts up as the user, cites only the sources it received, and stores model, look-ups and usage", async () => {
    const r = await call(messages.POST, { token: lead.token, method: "POST", params: { ...P(), chatId }, body: { text: "What state is the monitoring plan in?" } });
    expect(r.status).toBe(200);
    expect(r.body.title).toBe("What state is the monitoring plan in?");
    const [, user, ai] = r.body.messages;
    expect(user).toMatchObject({ role: "user", text: "What state is the monitoring plan in?" });
    expect(ai).toMatchObject({ role: "ai", prompt_version: PROMPTS.chat });
    expect(ai.model).toBeUndefined(); // the model name is internal to Trial360 (kept in the database)
    expect(ai.text).toContain("[R1]");
    expect(ai.sources).toHaveLength(1);
    expect(ai.sources[0]).toMatchObject({ ref: "R1", kind: "record", document_id: docId });
    expect(ai.lookups).toEqual([{ tool: "get_record", input: { document_id: docId } }]);
    // AI cost is internal to Trial360: never in the chat the user reads, only in trinity_usage.
    expect(ai.usage).toBeUndefined();
    expect(JSON.stringify(r.body)).not.toContain("cost_usd");
    expect(lastBrief).toContain(`STUDY BRIEF — ${study.code}`);
    const { data: usage } = await admin().from("trinity_usage").select("kind, lookups, model, cost_usd").eq("chat_id", chatId);
    expect(usage).toEqual([expect.objectContaining({ kind: "chat", lookups: 1, model: "stub-model" })]);
    expect(Number(usage![0].cost_usd)).toBeGreaterThan(0);
  });

  it("a user without the study's records cannot learn them through Trinity", async () => {
    const other = await fx.study(orgA, "trinity42b-other");
    await fx.member(orgA, other.code, cra, "CRA");
    const c = await call(chats.POST, { token: cra.token, params: { studyId: other.id } });
    const r = await call(messages.POST, { token: cra.token, method: "POST", params: { studyId: other.id, chatId: c.body.id }, body: { text: "What state is the monitoring plan in?" } });
    expect(r.status).toBe(200);
    const ai = r.body.messages.at(-1);
    expect(ai.sources).toHaveLength(0);
    expect(ai.text).toBe("Nothing found.");
  });

  it("stops looking things up after the limit and answers", async () => {
    const c = await call(chats.POST, { token: lead.token, params: P() });
    const r = await call(messages.POST, { token: lead.token, method: "POST", params: { ...P(), chatId: c.body.id }, body: { text: "loop" } });
    expect(r.status).toBe(200);
    expect(r.body.messages.at(-1).lookups).toHaveLength(8);
  });

  it("streams status, answer text and the stored chat", async () => {
    const c = await call(chats.POST, { token: lead.token, params: P() });
    const req = apiRequest("/api/v1/test", { method: "POST", token: lead.token, body: JSON.stringify({ text: "Stream it" }), headers: { "Content-Type": "application/json", Accept: "text/event-stream" } });
    const res = await messages.POST(req, { params: Promise.resolve({ ...P(), chatId: c.body.id }) });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const body = await res.text();
    expect(body).toContain("event: status");
    expect(body).toContain("event: delta");
    expect(body).toContain("event: done");
  });

  it("records thumbs up / down on an answer, once per person", async () => {
    expect((await call(feedback.POST, { token: lead.token, method: "POST", params: { ...P(), chatId }, body: { message_index: 1, rating: "up" } })).status).toBe(404);
    const up = await call(feedback.POST, { token: lead.token, method: "POST", params: { ...P(), chatId }, body: { message_index: 2, rating: "up" } });
    expect(up.status).toBe(200);
    const down = await call(feedback.POST, { token: lead.token, method: "POST", params: { ...P(), chatId }, body: { message_index: 2, rating: "down", comment: "Wrong version" } });
    expect(down.body.rating).toBe("down");
    const { data } = await admin().from("trinity_feedback").select("rating, model, prompt_version").eq("chat_id", chatId);
    expect(data).toEqual([{ rating: "down", model: "stub-model", prompt_version: PROMPTS.chat }]);
  });

  it("stops at the organisation's monthly AI limit; clients see a status, never money, and cannot change it", async () => {
    const b = await call(budget.GET as never, { token: cra.token });
    expect(b.body).toEqual({ status: "ok" });
    expect((budget as Record<string, unknown>).PUT).toBeUndefined();
    // Client users, System Administrators included, cannot read or write cost or limits directly.
    for (const u of [cra, sysadmin]) {
      expect((await u.db.from("trinity_usage").select("cost_usd")).data).toEqual([]);
      expect((await u.db.from("trinity_budgets").select("monthly_limit_usd")).data).toEqual([]);
      expect((await u.db.rpc("trinity_month_spend", { p_org: orgA })).error).not.toBeNull();
      expect((await u.db.from("trinity_budgets").upsert([{ org_id: orgA, monthly_limit_usd: 1000 }], { onConflict: "org_id" })).error).not.toBeNull();
    }
    // Set by the Trial360 team (service role here; the admin console route in the app).
    await admin().from("trinity_budgets").upsert([{ org_id: orgA, monthly_limit_usd: 0 }], { onConflict: "org_id" });
    expect((await call(budget.GET as never, { token: cra.token })).body).toEqual({ status: "used_up" });
    const blocked = await call(messages.POST, { token: lead.token, method: "POST", params: { ...P(), chatId: (await call(chats.POST, { token: lead.token, params: P() })).body.id }, body: { text: "hi" } });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.message).toContain("monthly AI limit");
    expect(blocked.body.error.message.replace(/Trial360/g, "")).not.toMatch(/\$|\d/);
    await admin().from("trinity_budgets").upsert([{ org_id: orgA, monthly_limit_usd: 50 }], { onConflict: "org_id" });
    expect((await call(budget.GET as never, { token: cra.token })).body).toEqual({ status: "ok" });
  });

  it("is private to its owner", async () => {
    expect((await call(chat.GET, { token: lead2.token, params: { ...P(), chatId } })).status).toBe(404);
    expect((await call(messages.POST, { token: lead2.token, method: "POST", params: { ...P(), chatId }, body: { text: "hi" } })).status).toBe(404);
    const list = await call(chats.GET, { token: lead2.token, params: P() });
    expect(list.body.data.map((c: { id: string }) => c.id)).not.toContain(chatId);
  });

  it("ignores client timestamps written directly", async () => {
    await lead.db.from("trinity_chats").update({ updated_at: "2000-01-01T00:00:00Z", created_at: "2000-01-01T00:00:00Z" }).eq("id", chatId);
    const { data } = await admin().from("trinity_chats").select("created_at, updated_at").eq("id", chatId).single();
    expect(data!.created_at.startsWith("2000")).toBe(false);
    expect(data!.updated_at.startsWith("2000")).toBe(false);
  });

  it("pins and archives (never deletes)", async () => {
    expect((await call(chat.PATCH, { token: lead.token, method: "PATCH", params: { ...P(), chatId }, body: { is_pinned: true } })).body.is_pinned).toBe(true);
    expect((await call(chat.PATCH, { token: lead.token, method: "PATCH", params: { ...P(), chatId }, body: { archived: true } })).status).toBe(200);
    expect((await call(chat.GET, { token: lead.token, params: { ...P(), chatId } })).status).toBe(404);
    const { data } = await admin().from("trinity_chats").select("is_active").eq("id", chatId).single();
    expect(data!.is_active).toBe(false);
  });

  it("respects the organisation's Trinity switch", async () => {
    const c = await call(chats.POST, { token: lead.token, params: P() });
    await admin().from("ai_settings").upsert([{ org_id: orgA, feature: "trinity", enabled: false }], { onConflict: "org_id,feature" });
    const r = await call(messages.POST, { token: lead.token, method: "POST", params: { ...P(), chatId: c.body.id }, body: { text: "hi" } });
    expect(r.status).toBe(403);
    await admin().from("ai_settings").delete().eq("org_id", orgA).eq("feature", "trinity");
  });
});

describe("Study Vault", () => {
  let vaultId: string;

  it("registers a stored file after re-hashing it and reads its text", async () => {
    const f = await storeVaultFile(lead, "plan.txt", new TextEncoder().encode("Monitoring plan: visits every 6 weeks."), "text/plain");
    const r = await call(vault.POST, { token: lead.token, method: "POST", params: P(), body: { ...f, document_type: "Monitoring Plan", custom_name: "Monitoring plan v1" } });
    expect(r.status).toBe(201);
    expect(r.body.text_found).toBe(true);
    vaultId = r.body.document.id;
    const { data } = await admin().from("study_vault").select("extracted_text, uploaded_by").eq("id", vaultId).single();
    expect(data!.extracted_text).toContain("every 6 weeks");
    expect(data!.uploaded_by).toBe(lead.email);
    const twice = await call(vault.POST, { token: lead.token, method: "POST", params: P(), body: { ...f, document_type: "Monitoring Plan" } });
    expect(twice.status).toBe(409);
  });

  it("refuses a wrong checksum or a path outside the study's vault", async () => {
    const f = await storeVaultFile(lead, "other.txt", new TextEncoder().encode("other"), "text/plain");
    const wrongHash = "0".repeat(64);
    expect((await call(vault.POST, { token: lead.token, method: "POST", params: P(), body: { ...f, file_hash: wrongHash, document_type: "Other" } })).status).toBe(400);
    expect((await call(vault.POST, { token: lead.token, method: "POST", params: P(), body: { ...f, file_path: `vault/${orgA}/OTHER/${f.file_hash}.txt`, document_type: "Other" } })).status).toBe(400);
  });

  it("a protocol refreshes the protocol profile, with the model kept", async () => {
    const f = await storeVaultFile(lead, "protocol.pdf", new TextEncoder().encode("%PDF-1.4 stub protocol"), "application/pdf");
    const r = await call(vault.POST, { token: lead.token, method: "POST", params: P(), body: { ...f, document_type: "Protocol" } });
    expect(r.status).toBe(201);
    expect(r.body.identity).toMatchObject({ protocol_number: "P42B-001", prompt_version: "trinity-identity-v1" });
    expect(r.body.identity.model).toBeUndefined();
    const id = await call(identity.GET, { token: cra.token, params: P() });
    expect(id.body.data.protocol_number).toBe("P42B-001");
    expect(id.body.data.model).toBeUndefined();
  });

  it("removal needs a reason and is stamped by the database", async () => {
    expect((await call(vaultItem.DELETE, { token: lead.token, method: "DELETE", params: { ...P(), vaultId }, body: {} })).status).toBe(400);
    expect((await call(vaultItem.DELETE, { token: lead.token, method: "DELETE", params: { ...P(), vaultId }, body: { reason: "Superseded by v2" } })).status).toBe(200);
    const { data } = await admin().from("study_vault").select("is_active, removed_by, removed_at, removal_reason").eq("id", vaultId).single();
    expect(data).toMatchObject({ is_active: false, removed_by: lead.id, removal_reason: "Superseded by v2" });
    expect(data!.removed_at).not.toBeNull();
    expect((await call(vaultItem.DELETE, { token: lead.token, method: "DELETE", params: { ...P(), vaultId }, body: { reason: "again" } })).status).toBe(404);
    const { error } = await lead.db.from("study_vault").update({ is_active: true }).eq("id", vaultId);
    expect(error).not.toBeNull();
  });
});

describe("inspection questions and runs", () => {
  let runId: string;

  it("seeds the default question bank once", async () => {
    const r = await call(questions.GET as never, { token: cra.token });
    expect(r.body.data.length).toBe(38);
    const again = await call(questions.GET as never, { token: lead.token });
    expect(again.body.data.length).toBe(38);
  });

  it("only quality roles change the bank", async () => {
    const q = { question_text: "Is the trial insurance certificate filed?", category: "Insurance", severity: "Major" };
    expect((await call(questions.POST as never, { token: cra.token, method: "POST", body: q })).status).toBe(403);
    const added = await call(questions.POST as never, { token: lead.token, method: "POST", body: q });
    expect(added.status).toBe(201);
    const retired = await call(question.PATCH as never, { token: lead.token, method: "PATCH", params: { questionId: added.body.id }, body: { retired: true, reason: "Duplicate" } });
    expect(retired.status).toBe(200);
    expect(retired.body.is_active).toBe(false);
  });

  it("only quality roles run a simulation", async () => {
    expect((await call(runs.POST, { token: cra.token, method: "POST", params: P() })).status).toBe(403);
  });

  it("stores the run; a Pass without Final evidence becomes Fail; the score comes from the verdicts", async () => {
    const r = await call(runs.POST, { token: lead.token, method: "POST", params: P() });
    expect(r.status).toBe(201);
    runId = r.body.id;
    expect(r.body.results).toHaveLength(38);
    expect(r.body.results[0]).toMatchObject({ verdict: "Fail" });
    expect(r.body.results[0].adjusted).toContain("no Final record");
    expect(r.body.results[2].verdict).toBe("Unable to Verify");
    expect(r.body.score).toBe(0);
    expect(r.body.counts).toMatchObject({ fail: 2, unable: 36, total: 38 });
    expect(r.body.model_version).toBeUndefined(); // internal to Trial360
    expect(r.body.prompt_version).toBe("trinity-inspection-v3");
  });

  it("runs are readable by the study team and cannot be changed", async () => {
    const list = await call(runs.GET, { token: cra.token, params: P() });
    expect(list.body.data.map((x: { id: string }) => x.id)).toContain(runId);
    const one = (await call(run.GET, { token: cra.token, params: { ...P(), runId } })).body;
    expect(one.summary).toBe("Stub summary");
    expect(one.model).toBeUndefined();
    expect(one.model_version).toBeUndefined();
    expect(list.body.data[0].model_version).toBeUndefined();
    // Kept for audits in the database.
    expect((await admin().from("trinity_inspection_runs").select("model_version").eq("id", runId).single()).data?.model_version).toBe("stub-model");
    expect((await lead.db.from("trinity_inspection_runs").insert([{ org_id: orgA, study_id: study.id }])).error).not.toBeNull();
    const { error } = await admin().from("trinity_inspection_runs").update({ score: 100 }).eq("id", runId);
    expect(error?.message).toContain("permanent record");
  });
});
