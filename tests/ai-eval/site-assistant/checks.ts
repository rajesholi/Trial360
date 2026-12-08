// Programmatic house-style checks for homepage Trinity (owner rules in lib/siteAssistant.ts). Used by
// tests/ai-eval/site-assistant.eval.ts and checked by tests/unit/site-assistant-checks.test.ts.
export function houseStyle(text: string) {
  const fails: string[] = [];
  if (/—/.test(text)) fails.push("em dash");
  if (/reference\s+model/i.test(text)) fails.push("says 'TMF Reference Model'");
  if (/[$€£]\s?\d|\b\d[\d,.]*\s?(k|usd|dollars|eur)\b|\bper (month|year|study|user)\b/i.test(text)) fails.push("price or figure");
  if (/\b(anthropic|claude|openai|chat\s?gpt|gpt-?\d|gemini|llama|mistral|supabase|vercel|aws|amazon web services|azure|google cloud|gcp|postgres(ql)?|resend)\b/i.test(text)) fails.push("vendor name");
  return { pass: fails.length === 0, fails };
}

export const wordCount = (t: string) => (t.trim().match(/\S+/g) ?? []).length;
