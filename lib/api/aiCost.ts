// Estimated AI cost from token counts (Trinity in the app and the homepage chat). INTERNAL to the Trial360 team:
// never send these figures to a client page or API response (owner decision 2026-12-03,
// docs/trinity-ai/04-agentic-plan.md "Hide costs from clients"). Rows keep the token counts so they can be re-priced.

export type Usage = { input_tokens: number; output_tokens: number; cache_read_tokens: number; cache_write_tokens: number };

// List prices per million tokens (estimate).
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  // Prompts up to 100K tokens; longer prompts cost 5x, so this under-counts those.
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

/** Model ids from the API may carry a date suffix; price by the longest known prefix. */
function priceFor(model: string) {
  const key = Object.keys(PRICES).filter((k) => model.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  return PRICES[key ?? "claude-opus-5-5"];
}

export function estimateCost(model: string, u: Usage) {
  const p = priceFor(model);
  return Math.round(((u.input_tokens * p.input + u.output_tokens * p.output + u.cache_read_tokens * p.cacheRead + u.cache_write_tokens * p.cacheWrite) / 1e6) * 1e6) / 1e6;
}

/** The SDK's usage object in our shape. */
export const usageOf = (u: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } | null | undefined): Usage => ({
  input_tokens: u?.input_tokens ?? 0, output_tokens: u?.output_tokens ?? 0,
  cache_read_tokens: u?.cache_read_input_tokens ?? 0, cache_write_tokens: u?.cache_creation_input_tokens ?? 0,
});
