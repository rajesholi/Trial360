// Part 62a: Site360 drug accountability ledger and Site360 audit trail (DEV only).
// Balance follows the ledger and never goes below zero; roles; participants of this study only; expired lots are not
// dispensed; corrections need a reason; retired items take nothing more; browsers can't write the tables directly;
// every change is in site360_audit_trail with server time and the person.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import { POST as addItem } from "@/app/api/v1/site360/supplies/route";
import { POST as recordTxn } from "@/app/api/v1/site360/supplies/[itemId]/transactions/route";
import { POST as retireItem } from "@/app/api/v1/site360/supplies/[itemId]/retire/route";

const fx = new Fixtures();
let org: string, otherOrg: string, siteId: string, otherSiteId: string;
let study: { id: string; code: string }, study2: { id: string; code: string }, otherStudy: { id: string; code: string };
let coordinator: TestUser, auditor: TestUser, outsider: TestUser;
let pid: string, pidOther: string, itemId: string, expiredItemId: string;
const today = new Date().toISOString().slice(0, 10);
const recent = (t: string | null) => !!t && Math.abs(Date.now() - new Date(t).getTime()) < 120_000;
const add = (u: TestUser, body: unknown) => call(addItem, { token: u.token, method: "POST", body });
const rec = (u: TestUser, id: string, body: unknown) => call(recordTxn, { token: u.token, method: "POST", body, params: { itemId: id } });
const retire = (u: TestUser, id: string, body: unknown) => call(retireItem, { token: u.token, method: "POST", body, params: { itemId: id } });
const balance = async (id: string) => Number((await admin().from("ip_inventory").select("quantity_on_site").eq("id", id).single()).data!.quantity_on_site);

beforeAll(async () => {
  org = await fx.org("p62a-site", "Site");
  otherOrg = await fx.org("p62a-other", "Site");
  coordinator = await fx.user("p62a-coord", { orgId: org, role: "Site Coordinator" });
  auditor = await fx.user("p62a-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p62a-out", { orgId: otherOrg, role: "Site Coordinator" });
  study = await fx.study(org, "p62a");
  study2 = await fx.study(org, "p62b");
  otherStudy = await fx.study(otherOrg, "p62o");
  const db = admin();
  siteId = (await db.from("sites").insert([{ org_id: org, site_name: `p62a-${fx.runId}` }]).select("id").single()).data!.id;
  otherSiteId = (await db.from("sites").insert([{ org_id: otherOrg, site_name: `p62o-${fx.runId}` }]).select("id").single()).data!.id;
  await db.from("site_studies").insert([
    { org_id: org, site_id: siteId, study_id: study.id, status: "Active" },
    { org_id: org, site_id: siteId, study_id: study2.id, status: "Active" },
    { org_id: otherOrg, site_id: otherSiteId, study_id: otherStudy.id, status: "Active" }]);
  pid = (await db.from("participants").insert([{ org_id: org, study_id: study.id, site_id: siteId, participant_code: `A-${fx.runId}`, email: `p62a-a-${fx.runId}@example.test`, status: "enrolled" }]).select("id").single()).data!.id;
  pidOther = (await db.from("participants").insert([{ org_id: org, study_id: study2.id, site_id: siteId, participant_code: `B-${fx.runId}`, email: `p62a-b-${fx.runId}@example.test`, status: "enrolled" }]).select("id").single()).data!.id;
});

afterAll(async () => {
  const db = admin();
  const studies = [study.id, study2.id, otherStudy.id];
  // Ledger and audit rows are append-only (D210/D211) and stay on DEV with their items, like other test evidence.
  await db.from("ip_inventory").delete().in("study_id", studies);
  await db.from("participants").delete().in("id", [pid, pidOther]);
  await db.from("site_studies").delete().in("site_id", [siteId, otherSiteId]);
  await db.from("sites").delete().in("id", [siteId, otherSiteId]);
  await fx.cleanup();
});

describe("IP items", () => {
  it("a coordinator adds an item; the balance starts at 0 and the audit trail records it", async () => {
    const r = await add(coordinator, { study: study.id, item_name: "Study drug 10 mg", lot_number: "L-1", expiry_date: "2099-12-31", storage_condition: "2-8 C", unit: "tablets" });
    expect(r.status).toBe(201);
    itemId = r.body.id;
    expect(Number(r.body.quantity_on_site)).toBe(0);
    expect(r.body.site_id).toBe(siteId);
    const { data: a } = await admin().from("site360_audit_trail").select("action, actor_id, created_at").eq("entity_id", itemId);
    expect(a?.[0]?.action).toBe("Supply item added");
    expect(a?.[0]?.actor_id).toBe(coordinator.id);
    expect(recent(a?.[0]?.created_at)).toBe(true);
  });

  it("an auditor can read but not record", async () => {
    expect((await add(auditor, { study: study.id, item_name: "Not allowed" })).status).toBe(403);
    expect((await rec(auditor, itemId, { type: "Received", quantity: 5, event_date: today })).status).toBe(403);
    const { data } = await auditor.db.from("ip_inventory").select("id").eq("id", itemId);
    expect(data?.length).toBe(1);
  });

  it("another organisation can't see or change the item", async () => {
    expect((await rec(outsider, itemId, { type: "Received", quantity: 5, event_date: today })).status).toBe(404);
    expect((await add(outsider, { study: study.id, item_name: "Not mine" })).status).toBe(404);
    const { data } = await outsider.db.from("ip_inventory").select("id").eq("id", itemId);
    expect(data?.length ?? 0).toBe(0);
  });
});

describe("ledger", () => {
  it("Received adds; the server sets who and when", async () => {
    const r = await rec(coordinator, itemId, { type: "Received", quantity: 100, event_date: today, notes: "Shipment 1" });
    expect(r.status).toBe(201);
    expect(Number(r.body.balance_after)).toBe(100);
    expect(r.body.recorded_by).toBe(coordinator.id);
    expect(recent(r.body.recorded_at)).toBe(true);
    expect(await balance(itemId)).toBe(100);
  });

  it("Dispensed needs a participant of this study and takes away", async () => {
    expect((await rec(coordinator, itemId, { type: "Dispensed", quantity: 30, event_date: today })).status).toBe(400);
    expect((await rec(coordinator, itemId, { type: "Dispensed", quantity: 30, event_date: today, participant_id: pidOther })).status).toBe(400);
    const r = await rec(coordinator, itemId, { type: "Dispensed", quantity: 30, event_date: today, participant_id: pid });
    expect(r.status).toBe(201);
    expect(Number(r.body.quantity)).toBe(-30);
    expect(await balance(itemId)).toBe(70);
  });

  it("the balance can never go below zero", async () => {
    const r = await rec(coordinator, itemId, { type: "Destroyed", quantity: 1000, event_date: today });
    expect(r.status).toBe(400);
    expect(String(r.body.error.message)).toMatch(/more than the site has on hand/);
    expect(await balance(itemId)).toBe(70);
  });

  it("a correction needs a reason and may go either way", async () => {
    expect((await rec(coordinator, itemId, { type: "Correction", quantity: -5, event_date: today })).status).toBe(400);
    const r = await rec(coordinator, itemId, { type: "Correction", quantity: -5, event_date: today, reason: "Count after inventory check" });
    expect(r.status).toBe(201);
    expect(await balance(itemId)).toBe(65);
  });

  it("dates in the future are refused", async () => {
    const next = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    expect((await rec(coordinator, itemId, { type: "Received", quantity: 1, event_date: next })).status).toBe(400);
  });

  it("an expired lot is not dispensed", async () => {
    const r = await add(coordinator, { study: study.id, item_name: "Old lot", lot_number: "L-0", expiry_date: "2020-01-01" });
    expiredItemId = r.body.id;
    await rec(coordinator, expiredItemId, { type: "Received", quantity: 10, event_date: "2019-06-01" });
    const d = await rec(coordinator, expiredItemId, { type: "Dispensed", quantity: 1, event_date: today, participant_id: pid });
    expect(d.status).toBe(400);
    expect(String(d.body.error.message)).toMatch(/expired/);
    expect((await rec(coordinator, expiredItemId, { type: "Destroyed", quantity: 10, event_date: today })).status).toBe(201);
  });
});

describe("no direct writes, no deletes", () => {
  it("browsers can't change items, ledger or audit directly", async () => {
    const u = await coordinator.db.from("ip_inventory").update({ quantity_on_site: 9999 }).eq("id", itemId).select();
    expect(u.error || (u.data ?? []).length === 0).toBeTruthy();
    expect(await balance(itemId)).toBe(65);
    const i = await coordinator.db.from("ip_transactions").insert({ org_id: org, site_id: siteId, study_id: study.id, item_id: itemId, txn_type: "Received", quantity: 1, balance_after: 66, event_date: today });
    expect(i.error).not.toBeNull();
    const del = await coordinator.db.from("ip_inventory").delete().eq("id", itemId).select();
    expect(del.error || (del.data ?? []).length === 0).toBeTruthy();
    const au = await coordinator.db.from("site360_audit_trail").delete().eq("entity_id", itemId).select();
    expect(au.error || (au.data ?? []).length === 0).toBeTruthy();
    const mv = await coordinator.db.from("monitoring_visits").delete().eq("study_id", study.id);
    expect(mv.error).not.toBeNull();
  });

  it("the ledger can be read by the site, newest last, with running balances", async () => {
    const { data } = await coordinator.db.from("ip_transactions").select("txn_type, quantity, balance_after").eq("item_id", itemId).order("recorded_at");
    expect((data ?? []).map((r) => [r.txn_type, Number(r.quantity), Number(r.balance_after)])).toEqual([
      ["Received", 100, 100], ["Dispensed", -30, 70], ["Correction", -5, 65]]);
  });
});

describe("retire", () => {
  it("needs a reason; afterwards nothing more can be recorded", async () => {
    expect((await retire(coordinator, itemId, { reason: "" })).status).toBe(400);
    const r = await retire(coordinator, itemId, { reason: "Study drug switched to new strength" });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("Retired");
    expect(recent(r.body.retired_at)).toBe(true);
    expect((await rec(coordinator, itemId, { type: "Received", quantity: 1, event_date: today })).status).toBe(400);
  });

  it("every change is in the Site360 audit trail", async () => {
    const { data } = await coordinator.db.from("site360_audit_trail").select("action").eq("entity_id", itemId).order("created_at");
    expect((data ?? []).map((r) => r.action)).toEqual(["Supply item added", "Supply received", "Supply dispensed", "Supply correction", "Supply item retired"]);
  });
});
