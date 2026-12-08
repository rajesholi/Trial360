// Part 42: Trinity answers cite records as [R3]; models also write lists and ranges. Every cited reference must keep
// its proof link, and references no tool returned must never become proof.
import { describe, expect, it } from "vitest";
import { SourceBook, expandCitation } from "@/lib/api/trinity-tools";
import { finalEvidence } from "@/lib/api/trinity";

describe("inspection evidence", () => {
  const isFinal = finalEvidence([
    { artifact_num: "02.01.02", doc_ref: "NWB-NWB-301-101-02.01.02-0001" },
    { artifact_num: "01.01.08", doc_ref: null },
  ]);
  it("accepts a Final record by artifact number or record reference", () => {
    expect(isFinal("02.01.02")).toBe(true);
    expect(isFinal("01.01.08 Monitoring Plan v2.0")).toBe(true);
    expect(isFinal("NWB-NWB-301-101-02.01.02-0001")).toBe(true);
  });
  it("rejects records that are not Final, and loose mentions", () => {
    expect(isFinal("05.02.08")).toBe(false);
    expect(isFinal("NWB-NWB-301-101-05.02.08-0001")).toBe(false);
    expect(isFinal("see 02.01.02")).toBe(false);
  });
});

describe("Trinity citations", () => {
  it("expands single references, lists and ranges", () => {
    expect(expandCitation("[R3]")).toEqual(["R3"]);
    expect(expandCitation("[R24, R25]")).toEqual(["R24", "R25"]);
    expect(expandCitation("[R1–R4]")).toEqual(["R1", "R2", "R3", "R4"]);
    expect(expandCitation("[R5-7]")).toEqual(["R5", "R6", "R7"]);
    expect(expandCitation("[R1-R1000]")).toHaveLength(100);
  });

  it("keeps only cited references the tools returned, in citation order", () => {
    const book = new SourceBook();
    for (let i = 1; i <= 6; i++) book.add(`d${i}`, { kind: "record", document_id: `d${i}`, title: `Doc ${i}`, artifact_num: null, doc_ref: null, status: "Final", page: null });
    const cited = book.cited("Plan is Final [R5]. Sites [R1–R3] and [R2, R6]. Invented [R99].");
    expect(cited.map((s) => s.ref)).toEqual(["R5", "R1", "R2", "R3", "R6"]);
  });
});
