import { describe, expect, it } from "vitest";
import { RATE_LIMITS, rateLimitMessage } from "../../lib/api/ratelimit";

describe("rate limit messages", () => {
  it("says what was limited, the limit and when to retry", () => {
    expect(rateLimitMessage("export", 125)).toBe(`Too many export packages: the limit is ${RATE_LIMITS.export.max} in an hour. Try again in 3 minutes.`);
  });

  it("never says 0 minutes", () => {
    expect(rateLimitMessage("ai", 5)).toMatch(/Try again in 1 minute\.$/);
  });

  it("every bucket has a positive limit and window", () => {
    for (const l of Object.values(RATE_LIMITS)) {
      expect(l.max).toBeGreaterThan(0);
      expect(l.windowSeconds).toBeGreaterThan(0);
    }
  });
});
