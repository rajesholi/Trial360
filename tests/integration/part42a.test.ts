// Part 42a: the Trinity tables were open to the anon key (ALL to public using true). Now: no anonymous access,
// organisation and study isolation, chats private to their owner, and no hard deletes.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, anonClient, type TestUser } from "./fixtures";

const fx = new Fixtures();
let orgA: string, orgB: string;
let lead: TestUser, lead2: TestUser, cra: TestUser, outsider: TestUser;
let study: { id: string; code: string };
let vaultId: string, chatId: string, identityId: string, questionId: string;

beforeAll(async () => {
  const a = admin();
  orgA = await fx.org("p42a");
  orgB = await fx.org("p42a-other");
  lead = await fx.user("p42a-lead", { orgId: orgA, role: "TMF Lead" });
  lead2 = await fx.user("p42a-lead2", { orgId: orgA, role: "TMF Lead" });
  cra = await fx.user("p42a-cra", { orgId: orgA, role: "CRA" }); // no study grant
  outsider = await fx.user("p42a-out", { orgId: orgB, role: "TMF Lead" });
  study = await fx.study(orgA, "trinity");
  const base = { org_id: orgA, study_id: study.code };
  const ins = async (table: string, row: Record<string, unknown>) => {
    const { data, error } = await a.from(table).insert([row]).select("id").single();
    if (error) throw error;
    return data.id as string;
  };
  vaultId = await ins("study_vault", { ...base, file_name: "p.pdf", custom_name: "Protocol", document_type: "Protocol", file_path: "x", extracted_text: "secret protocol text", uploaded_by: lead.email, is_active: true });
  chatId = await ins("trinity_chats", { ...base, user_id: lead.id, title: "Mine", messages: [], is_pinned: false, is_active: true });
  identityId = await ins("study_identity", { ...base, protocol_number: "P-42", is_active: true });
  questionId = await ins("inspection_questions", { org_id: orgA, question_text: "Q?", category: "General", severity: "Major", is_active: true, sort_order: 1 });
});

afterAll(async () => {
  const a = admin();
  await a.from("study_vault").delete().eq("org_id", orgA);
  await a.from("trinity_chats").delete().eq("org_id", orgA);
  await a.from("study_identity").delete().eq("org_id", orgA);
  await a.from("inspection_questions").delete().eq("org_id", orgA);
  await fx.cleanup();
});

describe("Trinity tables (Part 42a)", () => {
  it.each(["study_vault", "study_identity", "trinity_chats", "trinity_memory", "inspection_questions", "trinity_findings", "trinity_suggestions"])(
    "anonymous visitors cannot read %s", async (table) => {
      const { data } = await anonClient().from(table).select("id").limit(1);
      expect(data ?? []).toHaveLength(0);
    });

  it("anonymous visitors cannot write the vault", async () => {
    const { error } = await anonClient().from("study_vault").insert([{ org_id: orgA, study_id: study.code, file_name: "a", custom_name: "a", document_type: "Other", file_path: "a" }]);
    expect(error).not.toBeNull();
  });

  it("the study team reads the vault and identity", async () => {
    expect((await lead.db.from("study_vault").select("id").eq("id", vaultId)).data).toHaveLength(1);
    expect((await lead2.db.from("study_identity").select("id").eq("id", identityId)).data).toHaveLength(1);
  });

  it("another organisation sees nothing", async () => {
    expect((await outsider.db.from("study_vault").select("id").eq("id", vaultId)).data).toHaveLength(0);
    expect((await outsider.db.from("inspection_questions").select("id").eq("id", questionId)).data).toHaveLength(0);
    const { error } = await outsider.db.from("study_vault").insert([{ org_id: orgA, study_id: study.code, file_name: "a", custom_name: "a", document_type: "Other", file_path: "a" }]);
    expect(error).not.toBeNull();
  });

  it("a member without access to the study sees nothing from it", async () => {
    expect((await cra.db.from("study_vault").select("id").eq("id", vaultId)).data).toHaveLength(0);
    expect((await cra.db.from("study_identity").select("id").eq("id", identityId)).data).toHaveLength(0);
  });

  it("chats are private to their owner", async () => {
    expect((await lead.db.from("trinity_chats").select("id").eq("id", chatId)).data).toHaveLength(1);
    expect((await lead2.db.from("trinity_chats").select("id").eq("id", chatId)).data).toHaveLength(0);
    const { error } = await lead2.db.from("trinity_chats").insert([{ org_id: orgA, study_id: study.code, user_id: lead.id, title: "Spoof", messages: [] }]);
    expect(error).not.toBeNull();
  });

  it("the owner can start a chat in their study", async () => {
    const { error } = await lead2.db.from("trinity_chats").insert([{ org_id: orgA, study_id: study.code, user_id: lead2.id, title: "Mine too", is_active: true }]);
    expect(error).toBeNull();
  });

  // Part 63 Phase 0, gap A1: only the server writes Trinity's answers, and only by appending.
  it("a user cannot write Trinity's answers, only the working-note fields", async () => {
    const forged = [{ role: "ai", text: "Forged answer", model: "claude-opus-5-5" }];
    const ins = await lead.db.from("trinity_chats").insert([{ org_id: orgA, study_id: study.code, user_id: lead.id, title: "Forged", messages: forged, is_active: true }]);
    expect(ins.error).not.toBeNull();
    const upd = await lead.db.from("trinity_chats").update({ messages: forged }).eq("id", chatId).select("id");
    expect(upd.error).not.toBeNull();
    const ok = await lead.db.from("trinity_chats").update({ title: "Renamed", is_pinned: true }).eq("id", chatId).select("title, is_pinned").single();
    expect(ok.error).toBeNull();
    expect(ok.data).toEqual({ title: "Renamed", is_pinned: true });
  });

  it("messages can only be appended, even by the server", async () => {
    const a = admin();
    const m1 = { role: "user", text: "Question" }, m2 = { role: "ai", text: "Answer [R1]", model: "m" };
    expect((await a.from("trinity_chats").update({ messages: [m1] }).eq("id", chatId)).error).toBeNull();
    expect((await a.from("trinity_chats").update({ messages: [m1, m2] }).eq("id", chatId)).error).toBeNull();
    const changed = await a.from("trinity_chats").update({ messages: [m1, { ...m2, text: "Edited answer" }] }).eq("id", chatId);
    expect(changed.error?.message).toMatch(/only be added/);
    const removed = await a.from("trinity_chats").update({ messages: [m1] }).eq("id", chatId);
    expect(removed.error?.message).toMatch(/only be added/);
    const { data } = await a.from("trinity_chats").select("messages").eq("id", chatId).single();
    expect(data!.messages).toEqual([m1, m2]);
  });

  it("nothing can be hard deleted", async () => {
    await lead.db.from("study_vault").delete().eq("id", vaultId);
    await lead.db.from("trinity_chats").delete().eq("id", chatId);
    expect((await admin().from("study_vault").select("id").eq("id", vaultId)).data).toHaveLength(1);
    expect((await admin().from("trinity_chats").select("id").eq("id", chatId)).data).toHaveLength(1);
  });

  it("a member without the quality permission cannot change the question bank", async () => {
    const { data } = await cra.db.from("inspection_questions").update({ is_active: false }).eq("id", questionId).select("id");
    expect(data ?? []).toHaveLength(0);
    const { error } = await cra.db.from("inspection_questions").insert([{ org_id: orgA, question_text: "X?", category: "General", severity: "Minor", is_active: true, sort_order: 2 }]);
    expect(error).not.toBeNull();
  });
});
