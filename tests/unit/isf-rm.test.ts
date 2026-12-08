// ISF Reference Model loader (scripts/isf-rm-seed.mjs) against the CDISC Excel, and the ISF Index tree builder.
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildModel, loadModel, seedSql } from "../../scripts/isf-rm-seed.mjs";
import { buildTree, type IndexItem } from "../../app/api/v1/isf/_lib/isf";

const root = path.resolve(import.meta.dirname, "../..");
type Model = Awaited<ReturnType<typeof loadModel>>;
let model: Model;

beforeAll(async () => {
  model = await loadModel(readFileSync(path.join(root, "docs/isf/sources/ISF_Reference_Model_Version_1.0_Provisional.xlsx")));
});

describe("ISF RM loader", () => {
  it("reads the full model from the Excel", () => {
    expect(model.zones).toHaveLength(14);
    expect(model.sections).toHaveLength(71);
    expect(model.artifacts).toHaveLength(123);
    expect(model.subartifacts).toHaveLength(400);
    expect(model.subartifacts.filter((s) => s.inclusion === "Core")).toHaveLength(284);
  });

  it("numbers subartifacts across the two rows of a split artifact", () => {
    const subs = model.subartifacts.filter((s) => s.artifact_code === "ISF_01.05.12");
    expect(subs.map((s) => [s.code, s.name, s.inclusion])).toEqual([
      ["ISF_01.05.12-01", "Site Operational Procedures TOC", "Core"],
      ["ISF_01.05.12-02", "Site Operating Procedure", "Recommended"],
      ["ISF_01.05.12-03", "Site SOP", "Recommended"],
      ["ISF_01.05.12-04", "Site Policy", "Recommended"],
    ]);
  });

  it("keeps the TMF mapping per subartifact", () => {
    const crf = model.subartifacts.filter((s) => s.artifact_code === "ISF_01.05.16");
    expect(crf.map((s) => s.tmf_artifact)).toEqual(["02.01.07 Sample Case Report Form", "02.01.07 Sample Case Report Form", null, null]);
  });

  it("trims names and inclusion values (the Excel has 'Core ')", () => {
    expect(model.subartifacts.filter((s) => s.artifact_code === "ISF_07.06.01").every((s) => s.inclusion === "Core")).toBe(true);
    expect([...model.zones, ...model.sections, ...model.artifacts, ...model.subartifacts].every((x) => x.name === x.name.trim())).toBe(true);
  });

  it("matches the committed data file", () => {
    const file = JSON.parse(readFileSync(path.join(root, "docs/isf/data/isf-rm-v1.0.json"), "utf8"));
    expect(file.subartifacts).toEqual(model.subartifacts);
    expect(file.artifacts).toEqual(model.artifacts);
  });

  it("matches the committed seed migration", () => {
    const sql = readFileSync(path.join(root, "supabase/migrations/20261216000002_isf_rm_v1_seed.sql"), "utf8").replace(/\r\n/g, "\n");
    const sha = /sha256 ([0-9a-f]{64})/.exec(sql)![1];
    expect(sql).toBe(seedSql(model, sha));
  });

  it("rejects an unknown inclusion value", () => {
    const header = ["A", "B", "C", "D", "E", "F", "G", "ISF Artifact Number", "I", "J", "K", "ISF Inclusion"];
    const row = ["", "ISF_01", "Z", "", "ISF_01.01", "S", "", "ISF_01.01.01", "A", "Sub", "n/a", "Optional"];
    expect(() => buildModel([header, row])).toThrow(/inclusion/);
  });
});

describe("ISF Index tree", () => {
  it("nests items under zone, section and artifact with counts", () => {
    const sub = model.subartifacts.find((s) => s.code === "ISF_05.02.01-02")!;
    const base = { na_proposed_by: null, na_proposed_by_email: null, na_proposed_at: null, na_rationale: null, na_approved_by_email: null,
      na_approved_at: null, reassess_due: false, reassess_reason: null, updated_at: "", updated_by_email: null, expected_count: 1 };
    const items: IndexItem[] = [
      { ...base, id: "1", subartifact_code: sub.code, artifact_code: "ISF_05.02.01", section_code: "ISF_05.02", zone_code: "ISF_05", inclusion: "Core", applicability: "Applicable" },
      { ...base, id: "2", subartifact_code: "ISF_05.02.01-01", artifact_code: "ISF_05.02.01", section_code: "ISF_05.02", zone_code: "ISF_05", inclusion: "Core", applicability: "Not Applicable" },
    ];
    const tree = buildTree(model as never, items);
    const zone = tree.zones.find((z) => z.code === "ISF_05")!;
    const artifact = zone.sections.find((s) => s.code === "ISF_05.02")!.artifacts[0];
    expect(artifact.items.map((i) => i.subartifact_code)).toEqual(["ISF_05.02.01-01", "ISF_05.02.01-02"]);
    expect(artifact.items[1].name).toBe("Ethics Approval");
    expect(zone.counts).toMatchObject({ total: 2, applicable: 1, notApplicable: 1 });
    expect(tree.zones).toHaveLength(14);
  });
});
