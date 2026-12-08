// Fix 27: participants are read-only for signed-in users (DEV only). A coordinator can still read their participants
// and change them through the audited Site360 routes, but a direct insert, update or delete from the browser client
// changes nothing; a signed-out client sees nothing.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, anonClient, call, type TestUser } from "./fixtures";
import { POST as setStatus } from "@/app/api/v1/site360/participants/status/route";

const fx = new Fixtures();
let org: string;
let study: { id: string; code: string };
let coordinator: TestUser;
let pid: string;

const row = async () => (await admin().from("participants").select("status, full_name, enrolled_at").eq("id", pid).single()).data!;

beforeAll(async () => {
  org = await fx.org("f27", "Site");
  study = await fx.study(org, "F27");
  coordinator = await fx.user("f27-coord", { orgId: org, role: "Site Coordinator" });
  const { data, error } = await admin().from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `G-${fx.runId}`,
    full_name: "Gale Guard", email: `f27-${fx.runId}@example.test`, status: "screening" }]).select("id").single();
  if (error) throw error;
  pid = data.id;
});
afterAll(async () => { await fx.cleanup(); });

describe("Participants table is read-only for users", () => {
  it("the coordinator can still read the participant", async () => {
    const { data, error } = await coordinator.db.from("participants").select("id").eq("id", pid);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("a direct status change, edit or delete is refused and changes nothing", async () => {
    const upd = await coordinator.db.from("participants").update({ status: "enrolled", enrolled_at: "2020-01-01T00:00:00Z", full_name: "Hacked" }).eq("id", pid);
    expect(upd.error).not.toBeNull();
    const del = await coordinator.db.from("participants").delete().eq("id", pid);
    expect(del.error).not.toBeNull();
    expect(await row()).toMatchObject({ status: "screening", full_name: "Gale Guard", enrolled_at: null });
  });

  it("a direct insert is refused", async () => {
    const ins = await coordinator.db.from("participants").insert([{ org_id: org, study_id: study.id, participant_code: `X-${fx.runId}`, status: "enrolled" }]);
    expect(ins.error).not.toBeNull();
    const { count } = await admin().from("participants").select("id", { count: "exact", head: true }).eq("participant_code", `X-${fx.runId}`);
    expect(count).toBe(0);
  });

  it("a signed-out client can't read participants", async () => {
    const { data } = await anonClient().from("participants").select("id").eq("id", pid);
    expect(data ?? []).toHaveLength(0);
  });

  it("the audited route still changes the status and records it", async () => {
    const r = await call(setStatus, { token: coordinator.token, method: "POST", body: { participant_id: pid, status: "enrolled", reason: "Eligible, PI confirmed" } });
    expect(r.status).toBe(200);
    expect((await row()).status).toBe("enrolled");
    const { data: audit } = await admin().from("p360_audit_trail").select("action").eq("participant_id", pid);
    expect(audit!.map((a) => a.action)).toContain("Participant status changed");
  });
});
