import { describe, expect, it } from "vitest";
import { renderTitle } from "@/lib/titlepattern";

describe("title patterns (IDX-06)", () => {
  const v = { artifact: "IRB Approval", artifact_num: "04.01.02", study: "T003", country: "DE", site: "101", version: "2.0", custom: { irb_number: "IRB-41" } };

  it("fills tokens and keeps the text around them", () => {
    expect(renderTitle("{artifact} - Site {site} - v{version}", v)).toBe("IRB Approval - Site 101 - v2.0");
  });

  it("drops the text in front of an empty token", () => {
    expect(renderTitle("{artifact} - Site {site} - v{version}", { ...v, version: "" })).toBe("IRB Approval - Site 101");
    expect(renderTitle("{site} - {artifact}", { ...v, site: null })).toBe("IRB Approval");
  });

  it("takes the first token with a value in {a|b}", () => {
    expect(renderTitle("{artifact} - {site|country|study}", { ...v, site: "" })).toBe("IRB Approval - DE");
    expect(renderTitle("{artifact} - {site|country|study}", { ...v, site: "", country: "" })).toBe("IRB Approval - T003");
  });

  it("uses the default pattern when there is none and reads extra fields", () => {
    expect(renderTitle(null, v)).toBe("IRB Approval - 101");
    expect(renderTitle("{artifact} ({irb_number})", v)).toBe("IRB Approval (IRB-41)");
  });

  it("returns an empty string when nothing has a value", () => {
    expect(renderTitle("{site}", {})).toBe("");
  });
});
