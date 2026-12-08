// Part 62d: Site360 support tickets (DEV only).
// Any site user (Auditor too) raises a ticket through the route; the server sets the org, site, person, time and status;
// the browser can't insert, change or delete tickets; other organisations can't see them; inputs and the daily limit
// are checked; TMF360 users can't use it (Rule 2).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import { POST as createTicket } from "@/app/api/v1/site360/tickets/route";

const fx = new Fixtures();
let org: string, otherOrg: string, tmfOrg: string, siteId: string;
let coordinator: TestUser, auditor: TestUser, outsider: TestUser, tmfUser: TestUser;
let ticketId: string;
const recent = (t: string | null) => !!t && Math.abs(Date.now() - new Date(t).getTime()) < 120_000;
const send = (u: TestUser, body: unknown) => call(createTicket, { token: u.token, method: "POST", body });
const good = { title: "Upload fails on the ISF", description: "The upload button spins and never finishes.", priority: "High" };

beforeAll(async () => {
  org = await fx.org("p62d-site", "Site");
  otherOrg = await fx.org("p62d-other", "Site");
  tmfOrg = await fx.org("p62d-tmf", "Sponsor");
  coordinator = await fx.user("p62d-coord", { orgId: org, role: "Site Coordinator" });
  auditor = await fx.user("p62d-aud", { orgId: org, role: "Auditor" });
  outsider = await fx.user("p62d-out", { orgId: otherOrg, role: "Site Coordinator" });
  tmfUser = await fx.user("p62d-tmf", { orgId: tmfOrg, role: "System Administrator" });
  siteId = (await admin().from("sites").insert([{ org_id: org, site_name: `p62d-${fx.runId}` }]).select("id").single()).data!.id;
});

afterAll(async () => {
  const db = admin();
  await db.from("site360_support_tickets").delete().in("org_id", [org, otherOrg]);
  await db.from("sites").delete().eq("id", siteId);
  await fx.cleanup();
});

describe("raising a ticket", () => {
  it("a coordinator raises a ticket; org, site, person, time and status come from the server", async () => {
    const r = await send(coordinator, { ...good, status: "Resolved", created_at: "2000-01-01T00:00:00Z", created_by_email: "someone@else.test" });
    expect(r.status).toBe(201);
    ticketId = r.body.id;
    expect(r.body.org_id).toBe(org);
    expect(r.body.site_id).toBe(siteId);
    expect(r.body.created_by_email).toBe(coordinator.email);
    expect(r.body.status).toBe("Open");
    expect(r.body.priority).toBe("High");
    expect(recent(r.body.created_at)).toBe(true);
  });

  it("an auditor can raise a ticket too", async () => {
    const r = await send(auditor, { ...good, priority: "Low" });
    expect(r.status).toBe(201);
    expect(r.body.created_by_email).toBe(auditor.email);
  });

  it("checks the subject, description and priority", async () => {
    expect((await send(coordinator, { ...good, title: "ab" })).status).toBe(400);
    expect((await send(coordinator, { ...good, description: "short" })).status).toBe(400);
    expect((await send(coordinator, { ...good, priority: "Urgent" })).status).toBe(400);
  });

  it("a TMF360 user can't raise a Site360 ticket (Rule 2)", async () => {
    expect((await send(tmfUser, good)).status).toBe(404);
  });

  it("the database function checks inputs even when called directly", async () => {
    const { error } = await coordinator.db.rpc("site360_create_ticket", { p_title: "Fine title", p_description: "x", p_priority: "Medium" });
    expect(error?.message).toBe("ticket_description_required");
  });
});

describe("who can see and change tickets", () => {
  it("site users see their organisation's tickets; other organisations see none", async () => {
    const mine = await auditor.db.from("site360_support_tickets").select("id").eq("id", ticketId);
    expect(mine.data?.length).toBe(1);
    const theirs = await outsider.db.from("site360_support_tickets").select("id").eq("id", ticketId);
    expect(theirs.data?.length).toBe(0);
  });

  it("the browser can't insert, change or delete tickets directly", async () => {
    const ins = await coordinator.db.from("site360_support_tickets")
      .insert([{ org_id: org, title: "Direct insert", description: "Should be refused", priority: "Low", status: "Resolved" }]).select("id");
    expect(ins.error).not.toBeNull();
    const upd = await coordinator.db.from("site360_support_tickets").update({ status: "Resolved" }).eq("id", ticketId).select("id");
    expect(upd.data ?? []).toHaveLength(0);
    const del = await coordinator.db.from("site360_support_tickets").delete().eq("id", ticketId).select("id");
    expect(del.data ?? []).toHaveLength(0);
    const { data } = await admin().from("site360_support_tickets").select("status").eq("id", ticketId).single();
    expect(data!.status).toBe("Open");
  });

  it("only the listed statuses and priorities can be stored", async () => {
    const { error } = await admin().from("site360_support_tickets").update({ status: "Closed" }).eq("id", ticketId);
    expect(error).not.toBeNull();
  });
});

describe("daily limit", () => {
  it("a site can raise at most 20 tickets a day", async () => {
    const { count } = await admin().from("site360_support_tickets").select("id", { count: "exact", head: true }).eq("org_id", org);
    const fill = Array.from({ length: 20 - (count ?? 0) }, (_, i) => ({ org_id: org, site_id: siteId, created_by_email: coordinator.email, title: `fill ${i}`, description: "filler ticket", priority: "Low", status: "Open" }));
    if (fill.length) await admin().from("site360_support_tickets").insert(fill);
    const r = await send(coordinator, good);
    expect(r.status).toBe(429);
  });
});
