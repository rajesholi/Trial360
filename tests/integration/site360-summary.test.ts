// Part 69e: the Summary (DEV only). The week runs Monday to Sunday; visits come from the same schedule as the visits
// API; windows closing soon and overdue tasks are listed; the pop-up setting is per user, off by default, readable and
// changeable only by that user, and shown at most once a day; other organisations are refused.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import * as sdRoot from "@/app/api/v1/site360/source-docs/route";
import { PUT as saveRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/route";
import { POST as approveRoute } from "@/app/api/v1/site360/source-docs/versions/[versionId]/approve/route";
import * as visits from "@/app/api/v1/site360/visits/route";
import * as summary from "@/app/api/v1/site360/summary/route";
import { addDays, mondayOf } from "@/lib/site360/visitSchedule";
import type { Content } from "@/lib/site360/sourceDocs";

const fx = new Fixtures();
let org: string, otherOrg: string, siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser, coord2: TestUser, pi: TestUser, outsider: TestUser;
let pA: string;
const today = new Date().toISOString().slice(0, 10);
const plan: Content = {
  schedule: { cycle_length_days: 7, cycle_anchor: "previous_actual" },
  visits: [{ key: "d1", code: "D1", name: "Day 1", kind: "cycle", day: 1, window_before: 1, window_after: 1, assessments: [] }],
  assessments: [],
};
const get = (u: TestUser, week = "this", s = study.id) => summary.GET(apiRequest(`/api/v1/site360/summary?study=${s}&week=${week}&today=${today}`, { token: u.token }))
  .then(async (r) => ({ status: r.status, body: await r.json() }));
const post = (u: TestUser, body: Record<string, unknown>) => call(summary.POST, { token: u.token, method: "POST", body });

beforeAll(async () => {
  org = await fx.org("p69e-site", "Site");
  otherOrg = await fx.org("p69e-other", "Site");
  coordinator = await fx.user("p69e-coord", { orgId: org, role: "Site Coordinator" });
  coord2 = await fx.user("p69e-coord2", { orgId: org, role: "Site Coordinator" });
  pi = await fx.user("p69e-pi", { orgId: org, role: "Investigator" });
  outsider = await fx.user("p69e-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p69e");
  const db = admin();
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p69e-${fx.runId}`, site_code: "101", pi_name: "Dr Pat Lee" }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([{ org_id: org, site_id: siteId, study_id: study.id, status: "Active" }]);
  await db.from("study_members").insert([{ org_id: org, study_id: study.id, user_id: pi.id, email: pi.email, full_name: "PI", role: "PI", is_active: true }]);
  pA = (await db.from("participants").insert([{ org_id: org, site_id: siteId, study_id: study.id, participant_code: `S-${fx.runId}`, full_name: "Hidden Name", status: "active" }]).select("id").single()).data!.id;
  const start = await call(sdRoot.POST, { token: coordinator.token, method: "POST", body: { study: study.id, name: "Visit schedule" } });
  const versionId = start.body.id as string;
  const rv = async () => (await db.from("visit_plan_versions").select("row_version").eq("id", versionId).single()).data!.row_version as number;
  expect((await call(saveRoute, { token: coordinator.token, method: "PUT", body: { content: plan, row_version: await rv() }, params: { versionId } })).status).toBe(200);
  expect((await call(approveRoute, { token: pi.token, method: "POST", body: { row_version: await rv(), password: pi.password }, params: { versionId } })).status).toBe(200);
  // Cycle 1 Day 1 a week ago: Cycle 2 Day 1 is due today, window yesterday to tomorrow.
  expect((await call(visits.POST, { token: coordinator.token, method: "POST", body: { participant: pA, occurrence: "C1.d1", action: "done", date: addDays(today, -7), today } })).status).toBe(200);
  await db.from("site_tasks").insert([
    { org_id: org, site_id: siteId, study_id: study.id, title: "Order lab kits", due_date: addDays(today, -1), status: "Open", assigned_to: coordinator.id, assigned_to_name: "Coord" },
    { org_id: org, site_id: siteId, study_id: study.id, title: "File monitoring letter", due_date: addDays(today, 2), status: "Open", assigned_to: coord2.id, assigned_to_name: "Coord 2" }]);
});

afterAll(async () => {
  const db = admin();
  await db.from("site_tasks").delete().eq("study_id", study.id);
  await db.from("participant_visits").delete().eq("study_id", study.id);
  await db.from("participants").delete().eq("study_id", study.id);
  await db.from("site360_user_prefs").delete().in("user_id", [coordinator.id, coord2.id, pi.id, outsider.id]);
  // Visit plans can't be deleted (Part 68 D214); they stay on DEV with their site as test evidence.
  await db.from("site_studies").delete().eq("site_id", siteId);
  await fx.cleanup();
});

describe("week", () => {
  it("runs Monday to Sunday", () => {
    expect(mondayOf("2026-12-07")).toBe("2026-12-07"); // a Monday
    expect(mondayOf("2026-12-13")).toBe("2026-12-07"); // Sunday
    expect(mondayOf("2026-12-09")).toBe("2026-12-07");
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
  });

  it("this week lists the visit due today, its closing window and my overdue task; codes only", async () => {
    const r = await get(coordinator);
    expect(r.status).toBe(200);
    expect(r.body.start).toBe(mondayOf(today));
    expect(r.body.end).toBe(addDays(mondayOf(today), 6));
    const v = r.body.visits.find((x: { key: string }) => x.key === "C2.d1");
    expect(v).toMatchObject({ participant_id: pA, date: today, basis: "estimated", label: "Cycle 2 · Day 1" });
    expect(r.body.attention.closing.some((x: { key: string }) => x.key === "C2.d1")).toBe(true);
    expect(r.body.my_tasks.map((t: { title: string }) => t.title)).toEqual(["Order lab kits"]);
    expect(r.body.counts).toMatchObject({ my_tasks: 1, tasks_overdue: 1 });
    expect(JSON.stringify(r.body)).not.toContain("Hidden Name");
    expect(r.body.pref.summary_on_login).toBe(false);
  });

  it("next week starts seven days later", async () => {
    const r = await get(coordinator, "next");
    expect(r.body.start).toBe(addDays(mondayOf(today), 7));
    expect(r.body.visits.every((x: { date: string }) => x.date >= r.body.start && x.date <= r.body.end)).toBe(true);
  });

  it("refuses other organisations", async () => {
    expect((await get(outsider)).status).toBe(404);
  });
});

describe("pop-up setting", () => {
  it("is off by default, so the pop-up is not shown", async () => {
    const r = await post(coordinator, { action: "check", today });
    expect(r.status).toBe(200);
    expect(r.body.show).toBe(false);
  });

  it("when turned on, shows once a day for that user only", async () => {
    expect((await post(coordinator, { action: "pref", summary_on_login: true })).body.summary_on_login).toBe(true);
    expect((await post(coordinator, { action: "check", today })).body.show).toBe(true);
    expect((await post(coordinator, { action: "check", today })).body.show).toBe(false);
    expect((await post(coord2, { action: "check", today })).body.show).toBe(false);
    expect((await get(coordinator)).body.pref.summary_on_login).toBe(true);
    expect((await get(coord2)).body.pref.summary_on_login).toBe(false);
  });

  it("each user sees and changes only their own row; no direct writes; a wrong browser date does not reopen it", async () => {
    await post(coord2, { action: "pref", summary_on_login: false });
    const mine = await coordinator.db.from("site360_user_prefs").select("user_id");
    expect(mine.data!.map((x) => x.user_id)).toEqual([coordinator.id]);
    const direct = await coordinator.db.from("site360_user_prefs").update({ summary_on_login: false }).eq("user_id", coord2.id).select();
    expect(direct.error !== null || (direct.data ?? []).length === 0).toBe(true);
    const ins = await coordinator.db.from("site360_user_prefs").insert([{ user_id: coord2.id, summary_on_login: true }]);
    expect(ins.error).not.toBeNull();
    // A date far from the server's is replaced by the server's date, so it can't be used to show the pop-up again.
    expect((await post(coordinator, { action: "check", today: addDays(today, 5) })).body.show).toBe(false);
    expect((await post(coordinator, { action: "pref", summary_on_login: "yes" })).status).toBe(400);
  });
});
