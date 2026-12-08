// SOP-009 §4.3 Trinity quality measures (Part 63 Phase 0, D14/D15): platform admins only, counts only, per org/month.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as quality from "@/app/api/v1/admin/trinity-quality/route";

const fx = new Fixtures();
let org: string, operator: TestUser, lead: TestUser;
const month = new Date().toISOString().slice(0, 7);
async function get(m: string, token: string) {
  const res = await (quality.GET as unknown as (r: Request) => Promise<Response>)(apiRequest(`/api/v1/admin/trinity-quality?month=${m}`, { token }));
  return { status: res.status, body: await res.json() };
}

beforeAll(async () => {
  org = await fx.org("tq");
  lead = await fx.user("tq-lead", { orgId: org, role: "TMF Lead" });
  operator = await fx.platformAdmin(await fx.user("tq-operator"));
  const study = await fx.study(org, "tq");
  const a = admin();
  const { data: chat, error } = await a.from("trinity_chats").insert([{ org_id: org, study_id: study.code, user_id: lead.id, title: "q", is_active: true,
    messages: [{ role: "ai", text: "Hi, I'm Trinity, your AI TMF Specialist." }, { role: "user", text: "Secret question about subject 1001" },
      { role: "ai", text: "Every 8 weeks [R1].", lookups: [{ tool: "search_documents" }], sources: [{ ref: "R1" }] },
      { role: "user", text: "q2" }, { role: "ai", text: "I could not find an answer in the TMF.", lookups: [{ tool: "list_records" }], sources: [] }] }]).select("id").single();
  if (error) throw error;
  const usage = { org_id: org, study_id: study.id, user_id: lead.id, model: "claude-opus-5-5", input_tokens: 1, output_tokens: 1, cache_read_tokens: 0, cache_write_tokens: 0, lookups: 1, cost_usd: 0.01 };
  const { error: uErr } = await a.from("trinity_usage").insert([{ ...usage, kind: "chat", chat_id: chat.id }, { ...usage, kind: "chat", chat_id: chat.id }, { ...usage, kind: "inspection" }]);
  if (uErr) throw uErr;
  const { error: fErr } = await a.from("trinity_feedback").insert([{ org_id: org, study_id: study.id, chat_id: chat.id, message_index: 4, user_id: lead.id, rating: "down", comment: null, model: "claude-opus-5-5", prompt_version: "trinity-chat-v3" }]);
  if (fErr) throw fErr;
}, 120_000);

afterAll(async () => {
  const a = admin();
  await a.from("trinity_feedback").delete().eq("org_id", org);
  await a.from("trinity_chats").delete().eq("org_id", org);
  await fx.cleanup();
}, 120_000);

describe("GET /admin/trinity-quality", () => {
  it("refuses anyone who is not a platform admin", async () => {
    expect((await call(quality.GET as never, {})).status).toBe(401);
    expect((await call(quality.GET as never, { token: lead.token })).status).toBe(403);
  });

  it("refuses a bad month", async () => {
    expect((await get("2026-13", operator.token)).status).toBe(400);
  });

  it("returns this month's counts for the organisation, and no record text", async () => {
    const r = await get(month, operator.token);
    expect(r.status).toBe(200);
    const q = r.body.orgs.find((o: { org_id: string }) => o.org_id === org);
    expect(q).toMatchObject({ answers: 2, inspection_runs: 1, thumbs_down: 1, thumbs_down_rate: 0.5, stored_answers: 2, not_found: 1, uncited_with_lookups: 0 });
    expect(q.flags.length).toBe(1);
    expect(JSON.stringify(r.body)).not.toContain("subject 1001");
  });
});
