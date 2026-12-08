// Part 66: page text helpers (no database).
import { describe, expect, it } from "vitest";
import { pageRows, parseOcrPages } from "@/lib/api/textindex";
import { SourceBook, fitPages, pageSource } from "@/lib/api/trinity-tools";

describe("pageRows", () => {
  it("numbers pages from 1, tidies whitespace and leaves empty pages out without shifting numbers", () => {
    expect(pageRows(["  a\n b ", "", "   ", "c"])).toEqual([{ page_no: 1, content: "a b" }, { page_no: 4, content: "c" }]);
  });
});

describe("parseOcrPages", () => {
  it("reads the pages of a stored OCR text file", () => {
    const text = "--- Page 1 ---\nfirst page\n\n--- Page 2 ---\nsecond\n\n--- Page 4 ---\nfourth";
    const pages = parseOcrPages(text);
    expect(pages.length).toBe(4);
    expect(pages[0].trim()).toBe("first page");
    expect(pages[2]).toBe("");
    expect(pages[3].trim()).toBe("fourth");
  });
  it("gives no pages for text without markers", () => {
    expect(parseOcrPages("just text")).toEqual([]);
  });
});

describe("fitPages", () => {
  const rows = [{ page_no: 2, content: "a".repeat(40) }, { page_no: 3, content: "b".repeat(40) }, { page_no: 4, content: "c".repeat(40) }];
  it("keeps whole pages up to the limit and says more follow", () => {
    const r = fitPages(rows, undefined, 90, false);
    expect(r.pages.map((p) => p.page_no)).toEqual([2, 3]);
    expect(r.more).toBe(true);
  });
  it("all pages fit: no more", () => {
    expect(fitPages(rows, undefined, 500, false)).toMatchObject({ more: false });
  });
  it("a first page longer than the limit is cut around the phrase", () => {
    const long = [{ page_no: 5, content: `${"x".repeat(5000)} the needle here ${"y".repeat(5000)}` }];
    const r = fitPages(long, "NEEDLE", 3000, false);
    expect(r.pages).toHaveLength(1);
    expect(r.pages[0].content).toContain("needle");
    expect(r.pages[0].content.startsWith("… ")).toBe(true);
    expect(r.pages[0].content).toMatch(/\(page continues\)$/);
  });
});

describe("page references", () => {
  it("each page of a record is its own reference; the same page gets the same reference", () => {
    const book = new SourceBook();
    const d = { document_id: "doc-1", title: "Protocol", artifact_num: "02.01.02", doc_ref: null, status: "Final" };
    const a = pageSource(book, d, 3), b = pageSource(book, d, 7), again = pageSource(book, d, 3);
    expect([a, b, again]).toEqual(["R1", "R2", "R1"]);
    expect(book.cited("x [R2] y [R1]").map((s) => s.page)).toEqual([7, 3]);
  });
});
