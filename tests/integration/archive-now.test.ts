// Fix 7: the archive dialogs send archived_at "now", which PostgreSQL turns into its own time; the browser clock is
// never sent (rule 10). Covers TMF360 documents and ISF documents.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, coordinator: TestUser;
let study: { id: string; code: string };
const recent = (t: string | null) => !!t && Math.abs(Date.now() - new Date(t).getTime()) < 120_000;

beforeAll(async () => {
  org = await fx.org("arch");
  lead = await fx.user("arch-lead", { orgId: org, role: "TMF Lead" });
  coordinator = await fx.user("arch-coord", { orgId: org, role: "Site Coordinator" });
  study = await fx.study(org, "ARCH");
});
afterAll(async () => { await fx.cleanup(); });

describe("archive with archived_at 'now'", () => {
  it("a TMF360 document gets the database's time and the signed-in archiver", async () => {
    const id = await fx.document({ orgId: org, userId: lead.id, studyId: study.code, title: "Old SOP" });
    const { data, error } = await lead.db.from("documents").update({ status: "Archived", archived_by: "someone@example.test", archived_at: "now", archive_reason: "Superseded", pre_archive_status: "Draft" })
      .eq("id", id).select("status, archived_at, archived_by").single();
    expect(error).toBeNull();
    expect(data!.status).toBe("Archived");
    expect(recent(data!.archived_at)).toBe(true);
    expect(data!.archived_by).toBe(lead.email);
  });

  it("an ISF document gets the database's time and the signed-in archiver", async () => {
    const { data: site, error: sErr } = await admin().from("sites").insert([{ org_id: org, site_name: `test-${fx.runId}` }]).select("id").single();
    if (sErr) throw sErr;
    const { data: doc, error: dErr } = await admin().from("isf_documents").insert([{ org_id: org, site_id: site.id, study_id: study.id, title: "Old log", status: "Draft" }]).select("id").single();
    if (dErr) throw dErr;
    // Since ISF Phase 2 (ISF-D12) the browser can't write isf_documents at all: a direct update changes nothing.
    const direct = await coordinator.db.from("isf_documents").update({ status: "Archived", archived_by: "someone@example.test", archived_at: "2000-01-01T00:00:00Z", archive_reason: "Superseded" })
      .eq("id", doc.id).select("id");
    expect(direct.data ?? []).toEqual([]);
    // Archiving goes through isf_archive_record, which stamps the database's time and the signed-in archiver.
    const { error } = await coordinator.db.rpc("isf_archive_record", { p_doc: doc.id, p_reason: "Superseded by v2" });
    expect(error).toBeNull();
    const { data } = await admin().from("isf_documents").select("status, archived_at, archived_by").eq("id", doc.id).single();
    expect(data!.status).toBe("Archived");
    expect(recent(data!.archived_at)).toBe(true);
    expect(data!.archived_by).toBe(coordinator.email);
  });
});
