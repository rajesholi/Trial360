// Part 45: Participant360 server helpers.
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-02, PTP-44
import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/http";
import { inviteEmail, maskEmail, p360DbError, passwordProblem } from "@/lib/api/p360";

describe("maskEmail", () => {
  it("keeps the first letter and the domain", () => {
    expect(maskEmail("jane.doe@example.com")).toBe("j•••@example.com");
    expect(maskEmail("  A@b.org ")).toBe("A•••@b.org");
  });
  it("returns nothing for values that are not email addresses", () => {
    expect(maskEmail("")).toBe("");
    expect(maskEmail(null)).toBe("");
    expect(maskEmail("@example.com")).toBe("");
  });
});

describe("passwordProblem", () => {
  it("accepts 10+ characters with a letter and a number", () => {
    expect(passwordProblem("diary2026now")).toBeNull();
  });
  it("explains what is missing, in the participant's language", () => {
    expect(passwordProblem("short1")).toMatch(/10 characters/);
    expect(passwordProblem("onlyletterslong")).toMatch(/letter and one number/);
    expect(passwordProblem("1234567890")).toMatch(/letter and one number/);
    expect(passwordProblem("x".repeat(73) + "1")).toMatch(/72/);
    expect(passwordProblem("short1", "es")).toMatch(/10 caracteres/);
  });
});

describe("p360DbError", () => {
  it("maps known database keys to API errors", () => {
    const e = p360DbError({ message: "not_enrolled" });
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).code).toBe("conflict");
    expect((p360DbError({ message: "window_closed" }) as ApiError).status).toBe(409);
    expect((p360DbError({ message: "gone" }) as ApiError).status).toBe(410);
    expect((p360DbError({ message: "not_found" }) as ApiError).status).toBe(404);
  });
  it("names the question for answer errors", () => {
    const e = p360DbError({ message: "missing_answer", details: "Pain today" }) as ApiError;
    expect(e.code).toBe("invalid_request");
    expect(e.details).toEqual({ question: "Pain today" });
  });
  it("keeps unexpected errors internal", () => {
    const e = p360DbError({ message: "duplicate key value violates unique constraint" });
    expect(e).not.toBeInstanceOf(ApiError);
  });
});

describe("inviteEmail", () => {
  it("escapes the name and link, and writes Spanish when asked", () => {
    const en = inviteEmail({ lang: "en", firstName: "<b>Ann</b>", link: "https://x.test/a?token=1&b=2", expiresAt: "2026-12-02T10:00:00Z" });
    expect(en.subject).toMatch(/study portal/);
    expect(en.html).toContain("&lt;b&gt;Ann&lt;/b&gt;");
    expect(en.html).toContain("token=1&amp;b=2");
    expect(en.html).toContain("December 2, 2026");
    const es = inviteEmail({ lang: "es", firstName: "", link: "https://x.test", expiresAt: "2026-12-02T10:00:00Z" });
    expect(es.subject).toMatch(/Configure/);
    expect(es.html).toContain("Hola:");
  });
});
