// Part 66: Trinity cites the exact page. Pages of a document's current file are stored on the server
// (document_text_pages); the page search runs as the caller, so a page of a document the caller cannot open is
// never found; pages of an older file (another file hash) are never returned; Trinity's tools hand out page references.
import { createHash } from "node:crypto";
import JSZip from "jszip";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/lib/api/auth";
import { indexDocument } from "@/lib/api/textindex";
import { SourceBook, runTool } from "@/lib/api/trinity-tools";
import { Fixtures, admin, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser, outsider: TestUser, otherStudyCra: TestUser;
let study: { id: string; code: string };
const ids: Record<string, string> = {};
const hashes: Record<string, string> = {};
const paths: string[] = [];

async function pdf(pages: string[]) {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  for (const t of pages) d.addPage([600, 800]).drawText(t, { x: 30, y: 760, size: 10, font });
  return d.save();
}
async function docx(text: string) {
  const z = new JSZip();
  z.file("word/document.xml", `<?xml version="1.0"?><w:document xmlns:w="x"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`);
  return z.generateAsync({ type: "uint8array" });
}
async function seed(key: string, bytes: Uint8Array, name: string, type: string) {
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `${org}/${study.code}/${hash}-${name}`;
  await admin().storage.from("Documents").upload(path, bytes, { contentType: type });
  paths.push(path);
  const { data, error } = await admin().from("documents").insert([{ org_id: org, user_id: lead.id, study_id: study.code, status: "Approved", approved_at: new Date().toISOString(),
    approved_by: "seed@example.test", artifact_num: "02.01.02", artifact_name: "Protocol", custom_file_name: key, file_path: path, file_name: name, file_type: type, file_hash: hash }]).select("*").single();
  if (error) throw error;
  ids[key] = data.id;
  hashes[key] = hash;
  return data;
}
const ctxOf = (u: TestUser) => ({ user: { id: u.id, email: u.email }, orgId: u.orgId, db: u.db }) as unknown as RequestContext;
const studyRef = () => ({ id: study.id, study_id: study.code, org_id: org });
const pageSearch = (u: TestUser, q: string) => u.db.rpc("search_document_pages", { p_study: study.id, p_query: q, p_limit: 20 });

beforeAll(async () => {
  org = await fx.org("p66");
  lead = await fx.user("p66-lead", { orgId: org, role: "TMF Lead" });
  otherStudyCra = await fx.user("p66-cra", { orgId: org, role: "CRA" });
  outsider = await fx.user("p66-out", { orgId: await fx.org("p66-b"), role: "System Administrator" });
  study = await fx.study(org, "P66");
  const other = await fx.study(org, "P66B");
  await fx.member(org, other.code, otherStudyCra, "CRA");
  for (const d of [
    await seed("protocol", await pdf(["Synopsis of the AURORA protocol", "Inclusion criteria list", "Serious adverse events are reported to the sponsor within 24 hours"]), "protocol.pdf", "application/pdf"),
    await seed("plan", await docx("Monitoring plan covering source data verification at every visit"), "plan.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
  ]) await indexDocument(d, true);
});

afterAll(async () => {
  await admin().from("document_text_pages").delete().eq("org_id", org);
  await admin().from("document_text").delete().eq("org_id", org);
  await admin().storage.from("Documents").remove(paths);
  await admin().from("documents").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("Part 66: page text and page search", () => {
  it("stores each PDF page with the file's hash and marks the text as paged", async () => {
    const { data: pages } = await admin().from("document_text_pages").select("page_no, file_hash, content").eq("document_id", ids.protocol).order("page_no");
    expect(pages?.map((p) => p.page_no)).toEqual([1, 2, 3]);
    expect(pages?.every((p) => p.file_hash === hashes.protocol)).toBe(true);
    expect(pages?.[2].content).toMatch(/within 24 hours/);
    const { data: text } = await admin().from("document_text").select("page_index").in("document_id", [ids.protocol, ids.plan]);
    expect(text?.map((t) => t.page_index)).toEqual(["v1", "v1"]);
    const { count } = await admin().from("document_text_pages").select("id", { count: "exact", head: true }).eq("document_id", ids.plan);
    expect(count).toBe(0);   // Word files have no fixed pages
  });

  it("finds the page that holds the words; a Word file matches as a whole record", async () => {
    const { data, error } = await pageSearch(lead, "serious adverse 24 hours");
    expect(error).toBeNull();
    expect(data).toEqual([expect.objectContaining({ document_id: ids.protocol, page_no: 3 })]);
    expect(data![0].snippet).toMatch(/\[\[serious\]\]/i);
    const word = await pageSearch(lead, "verification");
    expect(word.data).toEqual([expect.objectContaining({ document_id: ids.plan, page_no: null })]);
  });

  it("matches word forms, and falls back to pages with any of the words when none holds all of them", async () => {
    const forms = await pageSearch(lead, "reporting serious adverse event");   // the page says "reported", "events"
    expect(forms.data).toEqual([expect.objectContaining({ document_id: ids.protocol, page_no: 3 })]);
    const any = await pageSearch(lead, "SAE reporting timeline 24 hours");     // "SAE" and "timeline" are on no page
    expect(any.error).toBeNull();
    expect(any.data?.[0]).toMatchObject({ document_id: ids.protocol, page_no: 3 });
    expect(any.data![0].snippet).toMatch(/\[\[reported\]\]|\[\[24\]\]|\[\[hours\]\]/i);
    const word = await pageSearch(lead, "verification zebra");                 // the fallback covers Word files too
    expect(word.data).toEqual([expect.objectContaining({ document_id: ids.plan, page_no: null })]);
    const none = await pageSearch(lead, "zebra giraffe");
    expect(none.data).toEqual([]);
  });

  it("never returns pages of an older file (another file hash)", async () => {
    await admin().from("document_text_pages").insert([{ document_id: ids.protocol, org_id: org, file_hash: "an-older-file", page_no: 9, content: "quokka dosing table" }]);
    const { data } = await pageSearch(lead, "quokka");
    expect(data).toEqual([]);
  });

  it("finds nothing for people who cannot open the document", async () => {
    for (const u of [outsider, otherStudyCra]) {
      const { data } = await pageSearch(u, "serious adverse");
      expect(data ?? []).toEqual([]);
      const { data: rows } = await u.db.from("document_text_pages").select("page_no").eq("document_id", ids.protocol);
      expect(rows ?? []).toEqual([]);
    }
    const { error } = await lead.db.from("document_text_pages").insert([{ document_id: ids.protocol, org_id: org, file_hash: hashes.protocol, page_no: 7, content: "x" }]);
    expect(error).not.toBeNull();   // users never write page text
  });

  it("Trinity's search gives each matching page its own reference, with the page from the server", async () => {
    const book = new SourceBook();
    const out = await runTool(ctxOf(lead), studyRef(), book, "search_documents", { query: "serious adverse" });
    expect(out.content).toMatch(/\[R1\] page 3 document_id=/);
    const [src] = book.cited("Reported within 24 hours [R1].");
    expect(src).toMatchObject({ document_id: ids.protocol, page: 3 });
  });

  it("Trinity reads a document page by page and 'find' starts at the page with the phrase", async () => {
    const book = new SourceBook();
    const out = await runTool(ctxOf(lead), studyRef(), book, "read_document", { document_id: ids.protocol, find: "inclusion criteria" });
    expect(out.content).toMatch(/showing pages 2–3/);
    expect(out.content).toMatch(/\[R2\] page 2:/);
    expect(out.content).not.toMatch(/page 9/);   // the older file's page is never read
    expect(book.cited("[R1] [R2] [R3]").map((s) => s.page)).toEqual([null, 2, 3]);
    const outsiderBook = new SourceBook();
    const denied = await runTool(ctxOf(otherStudyCra), studyRef(), outsiderBook, "read_document", { document_id: ids.protocol });
    expect(denied.content).toMatch(/No record with that id is visible to you/);
  });
});
