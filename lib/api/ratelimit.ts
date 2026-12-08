// OWASP A06 (docs/trust/owasp-self-assessment.md, action 5): per-user rate limits on the TMF360 routes that spend
// money or storage — AI calls, export/archive packages and intake uploads. Counts live in rate_events (service role
// only) and are taken atomically by rate_take(). TMF360 only: Site360/ISF routes keep their own controls (Rule 2).
import { ApiError } from "./http";
import { serviceClient } from "./service";

export type RateBucket = "ai" | "trinity" | "export" | "upload";

/** Limits per user. Generous enough for real work (a 500-file drop, a busy QC day); they stop runaway scripts and abuse. */
export const RATE_LIMITS: Record<RateBucket, { max: number; windowSeconds: number; what: string }> = {
  ai: { max: 300, windowSeconds: 3600, what: "AI requests" },
  trinity: { max: 60, windowSeconds: 3600, what: "Trinity questions" },
  export: { max: 20, windowSeconds: 3600, what: "export packages" },
  upload: { max: 2000, windowSeconds: 3600, what: "uploads" },
};

export function rateLimitMessage(bucket: RateBucket, retryAfterSeconds: number): string {
  const l = RATE_LIMITS[bucket];
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  const per = l.windowSeconds === 3600 ? "an hour" : `${Math.round(l.windowSeconds / 60)} minutes`;
  return `Too many ${l.what}: the limit is ${l.max} in ${per}. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

/**
 * Records one call for the user and throws 429 (rate_limited) when they are over the limit.
 * Fails open if the counter itself can't be reached: the limit is defence in depth, and GxP work must not stop
 * because of it. The failure is logged.
 */
export async function enforceRateLimit(userId: string, bucket: RateBucket, orgId: string | null = null): Promise<void> {
  const l = RATE_LIMITS[bucket];
  const { data, error } = await serviceClient().rpc("rate_take", {
    p_user: userId, p_bucket: bucket, p_max: l.max, p_window_seconds: l.windowSeconds, p_org: orgId,
  });
  if (error) {
    console.error(`Rate limit check failed (${bucket}); allowing the call:`, error.message);
    return;
  }
  const wait = Number(data ?? 0);
  if (wait > 0) throw new ApiError("rate_limited", rateLimitMessage(bucket, wait), { retry_after_seconds: wait });
}
