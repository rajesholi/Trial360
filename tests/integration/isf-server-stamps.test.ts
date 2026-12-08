// Fix 4: ISF queries and tickets take times and actors from the server (rule 10), and ISF records can't be
// hard deleted (rule 9). Rows made here stay behind on DEV, like other append-only evidence.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let siteId: string;
let study: { id: string; code: string };
let coordinator: TestUser;
const past = "2001-01-01T00:00:00+00:00";
const recent = (t: string | null) => !!t && Math.abs(Date.now() - new Date(t).getTime()) < 120_000;

beforeAll(async () => {
  org = await fx.org("isfs");
  coordinator = await fx.user("isfs-coord", { orgId: org, role: "Site Coordinator" });
  study = await fx.study(org, "ISFS");
  const { data, error } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}` }]).select("id").single();
  if (error) throw error;
  siteId = data.id;
});
afterAll(async () => { await fx.cleanup(); });

// Since ISF Phase 3 (20261216000004) users write queries only through isf_add_query / isf_resolve_query /
// isf_reopen_query; the Fix 4 trigger still stamps the times and the raiser.
describe("isf_queries", () => {
  let id: string;
  const read = async () => (await admin().from("isf_queries").select("*").eq("id", id).single()).data!;

  it("can't be written directly by the browser", async () => {
    const { error } = await coordinator.db.from("isf_queries").insert([{ org_id: org, site_id: siteId, study_id: study.id, description: "Direct", status: "Open", created_at: past }]);
    expect(error).not.toBeNull();
  });

  it("stamps the raiser and times on the server", async () => {
    const { data, error } = await coordinator.db.rpc("isf_add_query", { p_site_id: siteId, p_study_id: study.id, p_query_number: "Q-1", p_description: "Missing signature",
      p_raised_by_name: "", p_assigned_to_name: "", p_priority: "High", p_due_date: null, p_document_id: null });
    expect(error).toBeNull();
    id = data as string;
    const q = await read();
    expect(q).toMatchObject({ raised_by: coordinator.id, raised_by_name: coordinator.email, status: "Open", priority: "High", resolved_at: null });
    expect(recent(q.created_at)).toBe(true);
  });

  it("stamps resolved_at itself when the query is resolved, with the answer", async () => {
    const { error } = await coordinator.db.rpc("isf_resolve_query", { p_id: id, p_response: "Signed copy filed" });
    expect(error).toBeNull();
    const q = await read();
    expect(q.status).toBe("Resolved");
    expect(q.response).toBe("Signed copy filed");
    expect(recent(q.resolved_at)).toBe(true);
    const { data: audit } = await admin().from("isf_audit_trail").select("action, signature_reason, actor_id").eq("org_id", org).eq("action", "ISF query resolved").single();
    expect(audit).toMatchObject({ signature_reason: "Signed copy filed", actor_id: coordinator.id });
  });

  it("clears resolved_at when the query is reopened, with a reason", async () => {
    const short = await coordinator.db.rpc("isf_reopen_query", { p_id: id, p_reason: "x" });
    expect(short.error?.message).toMatch(/at least 3/);
    await coordinator.db.rpc("isf_reopen_query", { p_id: id, p_reason: "Copy is unsigned" });
    expect((await read()).resolved_at).toBeNull();
  });

  it("can't be deleted, not even by the service role", async () => {
    const { error } = await admin().from("isf_queries").delete().eq("id", id);
    expect(error?.message).toMatch(/cannot be deleted/);
  });
});

describe("isf_tickets", () => {
  let id: string;

  it("ignores the creator and times sent by the browser", async () => {
    const { data, error } = await coordinator.db.from("isf_tickets").insert([{ org_id: org, site_id: siteId, study_id: study.id, title: "Login help", description: "Cannot open ISF",
      priority: "Medium", status: "Open", created_by: "00000000-0000-0000-0000-000000000001", created_by_email: "someone@example.test", created_at: past, resolved_at: past }]).select("*").single();
    expect(error).toBeNull();
    id = data!.id;
    expect(data!.created_by).toBe(coordinator.id);
    expect(data!.created_by_email).toBe(coordinator.email);
    expect(recent(data!.created_at)).toBe(true);
    expect(data!.resolved_at).toBeNull();
  });

  it("stamps resolved_at itself on Resolved and clears it on reopening", async () => {
    const resolved = await coordinator.db.from("isf_tickets").update({ status: "Resolved", resolved_at: past }).eq("id", id).select("resolved_at, created_by").single();
    expect(recent(resolved.data!.resolved_at)).toBe(true);
    expect(resolved.data!.created_by).toBe(coordinator.id);
    const reopened = await coordinator.db.from("isf_tickets").update({ status: "Open" }).eq("id", id).select("resolved_at").single();
    expect(reopened.data!.resolved_at).toBeNull();
  });

  it("can't be deleted", async () => {
    const { error } = await admin().from("isf_tickets").delete().eq("id", id);
    expect(error?.message).toMatch(/cannot be deleted/);
  });
});

describe("isf_documents", () => {
  it("can't be hard deleted by a site user (archive instead)", async () => {
    const { data, error } = await admin().from("isf_documents").insert([{ org_id: org, site_id: siteId, study_id: study.id, title: "Delegation log", status: "Draft" }]).select("id").single();
    if (error) throw error;
    // Since the ISF rebuild (20261216000003) users have no write policies on isf_documents, so the delete matches no
    // rows; the no-delete trigger still stops every role that could reach the table.
    await coordinator.db.from("isf_documents").delete().eq("id", data.id);
    expect((await admin().from("isf_documents").delete().eq("id", data.id)).error?.message).toMatch(/cannot be deleted/);
    const { data: still } = await admin().from("isf_documents").select("id").eq("id", data.id);
    expect(still).toHaveLength(1);
  });
});
