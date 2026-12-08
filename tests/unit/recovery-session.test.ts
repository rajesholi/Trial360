import { describe, expect, it } from "vitest";
import { isRecoverySession } from "@/lib/api/auth";

// A token whose payload carries the given amr; the signature is irrelevant here (verified elsewhere).
const token = (amr: unknown) => `h.${Buffer.from(JSON.stringify({ amr })).toString("base64url")}.s`;
const NOW = Date.parse("2026-11-19T02:00:00.000Z");
const sentAt = "2026-11-19T01:56:13.627Z";              // reset link sent
const sentSec = Math.floor(Date.parse(sentAt) / 1000);   // Supabase amr timestamps are whole seconds

describe("isRecoverySession", () => {
  it("accepts a reset-link session (otp, started when the link was used)", () => {
    expect(isRecoverySession(token([{ method: "otp", timestamp: sentSec }]), { recovery_sent_at: sentAt }, NOW)).toBe(true);
  });
  it("accepts a session marked recovery", () => {
    expect(isRecoverySession(token([{ method: "recovery", timestamp: sentSec }]), {}, NOW)).toBe(true);
  });
  it("rejects an ordinary password sign-in even with a recent reset link", () => {
    expect(isRecoverySession(token([{ method: "password", timestamp: sentSec + 5 }]), { recovery_sent_at: sentAt }, NOW)).toBe(false);
  });
  it("rejects an otp session with no reset link sent", () => {
    expect(isRecoverySession(token([{ method: "otp", timestamp: sentSec }]), {}, NOW)).toBe(false);
  });
  it("rejects an otp session that started before the reset link was sent", () => {
    expect(isRecoverySession(token([{ method: "otp", timestamp: sentSec - 60 }]), { recovery_sent_at: sentAt }, NOW)).toBe(false);
  });
  it("rejects when the reset link is over an hour old", () => {
    expect(isRecoverySession(token([{ method: "otp", timestamp: sentSec }]), { recovery_sent_at: sentAt }, NOW + 3_700_000)).toBe(false);
  });
  it("rejects a malformed token", () => {
    expect(isRecoverySession("not-a-token", { recovery_sent_at: sentAt }, NOW)).toBe(false);
  });
});
