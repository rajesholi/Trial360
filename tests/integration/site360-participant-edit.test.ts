// Part 65d (docs/part65-plan.md): correct a participant's details in Site360 (DEV only). Reason required; nothing
// changed is refused; old and new values and the reason are audited; the email is locked once the Participant360
// login exists; another organisation can't edit.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import * as details from "@/app/api/v1/site360/participants/[participantId]/details/route";

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let outsider: TestUser;

async function participant(code: string) {
  const { data, error } = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `${code}-${fx.runId}`,
    full_name: "Jon Smyth", email: `e65-${code.toLowerCase()}-${fx.runId}@example.test`, phone: "555-0100", language_preference: "en", status: "enrolled" }]).select("id, email").single();
  if (error) throw error;
  return data as { id: string; email: string };
}
const edit = (u: TestUser, id: string, body: Record<string, unknown>) => call(details.POST, { token: u.token, method: "POST", params: { participantId: id }, body });
const row = async (id: string) => (await admin().from("participants").select("full_name, email, phone, language_preference").eq("id", id).single()).data!;

beforeAll(async () => {
  org = await fx.org("e65", "Site");
  otherOrg = await fx.org("e65-other", "Site");
  study = await fx.study(org, "E65");
  coordinator = await fx.user("e65-coord", { orgId: org, role: "Site Coordinator" });
  outsider = await fx.user("e65-out", { orgId: otherOrg, role: "Site Coordinator" });
});
afterAll(async () => { await fx.cleanup(); });

describe("Edit participant details", () => {
  it("changes the name and phone with a reason, and audits old and new values", async () => {
    const p = await participant("A");
    const r = await edit(coordinator, p.id, { full_name: "John Smith", email: p.email, phone: "555-0199", language_preference: "es", reason: "Name misspelled at enrolment" });
    expect(r.status).toBe(200);
    expect(await row(p.id)).toMatchObject({ full_name: "John Smith", phone: "555-0199", language_preference: "es", email: p.email });
    const { data: audit } = await admin().from("p360_audit_trail").select("action, actor_id, detail").eq("participant_id", p.id).single();
    expect(audit).toMatchObject({ action: "Participant details changed", actor_id: coordinator.id, detail: { reason: "Name misspelled at enrolment",
      changes: { name: { from: "Jon Smyth", to: "John Smith" }, phone: { from: "555-0100", to: "555-0199" }, language: { from: "en", to: "es" } } } });
    expect(audit!.detail.changes.email).toBeUndefined();
  });

  it("needs a reason, a real change and a valid email", async () => {
    const p = await participant("B");
    expect((await edit(coordinator, p.id, { full_name: "Other", email: p.email, reason: " " })).status).toBe(400);
    expect((await edit(coordinator, p.id, { full_name: "Jon Smyth", email: p.email, phone: "555-0100", reason: "no change" })).status).toBe(400);
    expect((await edit(coordinator, p.id, { full_name: "Jon Smyth", email: "not-an-email", reason: "typo" })).status).toBe(400);
    expect((await row(p.id)).full_name).toBe("Jon Smyth");
  });

  it("the email can change before a Participant360 login exists, not after", async () => {
    const p = await participant("C");
    const next = `e65-c2-${fx.runId}@example.test`;
    expect((await edit(coordinator, p.id, { full_name: "Jon Smyth", email: next, phone: "555-0100", reason: "Participant gave a new email" })).status).toBe(200);
    expect((await row(p.id)).email).toBe(next);

    const { error } = await admin().from("p360_accounts").insert([{ org_id: org, participant_id: p.id, status: "active" }]);
    if (error) throw error;
    const r = await edit(coordinator, p.id, { full_name: "Jon Smyth", email: `e65-c3-${fx.runId}@example.test`, phone: "555-0100", reason: "Another new email" });
    expect(r.status).toBe(409);
    expect((await row(p.id)).email).toBe(next);
    // Other details can still be corrected.
    expect((await edit(coordinator, p.id, { full_name: "Jon Smythe", email: next, phone: "555-0100", reason: "Spelling" })).status).toBe(200);
    await admin().from("p360_accounts").delete().eq("participant_id", p.id);
  });

  it("another organisation can't edit", async () => {
    const p = await participant("D");
    expect((await edit(outsider, p.id, { full_name: "Hacked", email: p.email, reason: "not mine" })).status).toBe(404);
    expect((await row(p.id)).full_name).toBe("Jon Smyth");
  });
});
