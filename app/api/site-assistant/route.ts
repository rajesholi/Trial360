import { createHash } from "node:crypto";
import { estimateCost, usageOf } from "@/lib/api/aiCost";
import { ApiError, handle, invalidRequest, parseBody } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { runSiteAssistant, siteChatSchema, type SiteChat } from "@/lib/siteAssistant";

// Public chat on the homepage (Trinity, sales and product questions). No sign-in.
// Each question and answer is saved for platform admins (site_chat_conversations / site_chat_messages; admin portal →
// Website Chats). No IP addresses are stored: visitor_id is a one-way hash of the network address. Limits use the shared
// rate_take() counter with that same anonymous id, plus one site-wide daily cap so the AI bill can't run away.
const PER_VISITOR = { bucket: "site_chat", max: 20, windowSeconds: 3600 };
const SITE_WIDE = { bucket: "site_chat_all", max: 1500, windowSeconds: 86400 };
const SITE_WIDE_ID = "00000000-0000-4000-8000-5174ec4a7000";
/** A conversation id older than this starts a new conversation (a tab left open overnight). */
const CONVERSATION_HOURS = 12;
/** Most text from earlier turns sent to the model with a new question. */
const HISTORY_CHARS = 12000;

function anonymousId(ip: string): string {
  const h = createHash("sha256").update(`site-assistant:${ip}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Returns seconds to wait, 0 when allowed. Fails open (logged) if the counter can't be reached. */
async function take(id: string, l: { bucket: string; max: number; windowSeconds: number }): Promise<number> {
  const { data, error } = await serviceClient().rpc("rate_take", { p_user: id, p_bucket: l.bucket, p_max: l.max, p_window_seconds: l.windowSeconds, p_org: null });
  if (error) { console.error(`Site chat limit check failed (${l.bucket}); allowing:`, error.message); return 0; }
  return Number(data ?? 0);
}

/** The visitor's open conversation, or a new one. Only this visitor's own recent conversation can be continued. */
async function conversationFor(visitorId: string, requested: string | undefined, page: string): Promise<string | null> {
  const svc = serviceClient();
  if (requested) {
    const since = new Date(Date.now() - CONVERSATION_HOURS * 3_600_000).toISOString();
    const { data } = await svc.from("site_chat_conversations").select("id")
      .eq("id", requested).eq("visitor_id", visitorId).is("deleted_at", null).gte("created_at", since).maybeSingle();
    if (data) return data.id as string;
  }
  const { data, error } = await svc.from("site_chat_conversations").insert([{ visitor_id: visitorId, page }]).select("id").single();
  if (error) { console.error("Site chat: conversation not saved:", error.message); return null; }
  return data.id as string;
}

export const POST = handle(async (req: Request) => {
  const chat = await parseBody(req, siteChatSchema).catch(() => { throw invalidRequest("Type a question of up to 1,500 characters."); });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const visitorId = anonymousId(ip);
  if (await take(visitorId, PER_VISITOR) > 0) {
    throw new ApiError("rate_limited", "You've asked a lot of questions in the last hour. Book a demo and the team can answer the rest.");
  }
  if (await take(SITE_WIDE_ID, SITE_WIDE) > 0) {
    throw new ApiError("rate_limited", "Trinity is resting for today. Book a demo or talk to sales and the team will answer you.");
  }

  const question = chat.messages[chat.messages.length - 1].content;
  const conversationId = await conversationFor(visitorId, chat.conversation_id, chat.page ?? "/");
  let answer: Awaited<ReturnType<typeof runSiteAssistant>>;
  try {
    // Only the visitor's new question is taken from the browser. Earlier turns come from the saved conversation, so a
    // visitor can't plant fake "Trinity" replies to steer the model (OWASP LLM01; Trinity AI review item A4).
    answer = await runSiteAssistant({ messages: await historyFor(conversationId, question) });
  } catch (err) {
    // Provider error text stays in the server log (OWASP A10). The unanswered question is still saved for follow-up.
    const status = typeof err === "object" && err && "status" in err ? ` ${String((err as { status: unknown }).status)}` : "";
    console.error(`Site chat failed:${status}`, err instanceof Error ? `${err.name}: ${err.message.slice(0, 300)}` : "unknown");
    if (conversationId) await save(conversationId, [{ role: "user", content: question }]);
    return Response.json({ error: { code: "unavailable", message: "Trinity couldn't answer just now. Try again in a moment, or book a demo." }, conversation_id: conversationId }, { status: 503 });
  }
  // Tokens and estimated cost are kept on the answer for the Trial360 team (admin console, AI costs); the visitor
  // gets only the reply.
  const usage = answer.usage ? usageOf(answer.usage) : null;
  const cost = usage ? { ...usage, cost_usd: estimateCost(answer.model, usage) } : {};
  if (conversationId) await save(conversationId, [{ role: "user", content: question }, { role: "assistant", content: answer.text, model: answer.model, ...cost }]);
  return Response.json({ reply: answer.text, conversation_id: conversationId }, { headers: { "Cache-Control": "no-store" } });
});

/** The conversation the model sees: the saved turns (newest 19) plus the new question, rebuilt on the server.
 *  Back-to-back turns of the same role (a question whose answer failed) are joined; the oldest turns are dropped to stay
 *  within the size limit, and the history always starts with the visitor. */
async function historyFor(conversationId: string | null, question: string): Promise<SiteChat["messages"]> {
  const saved: SiteChat["messages"] = [];
  if (conversationId) {
    const { data, error } = await serviceClient().from("site_chat_messages").select("role, content")
      .eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(19);
    if (error) console.error("Site chat: history not loaded:", error.message);
    for (const m of (data ?? []).reverse()) saved.push({ role: m.role as "user" | "assistant", content: m.content as string });
  }
  const turns: SiteChat["messages"] = [];
  for (const m of [...saved, { role: "user" as const, content: question }]) {
    const last = turns[turns.length - 1];
    if (last && last.role === m.role) last.content = `${last.content}\n\n${m.content}`;
    else turns.push({ ...m });
  }
  let total = turns.reduce((n, m) => n + m.content.length, 0);
  while (turns.length > 1 && (total > HISTORY_CHARS || turns[0].role !== "user")) total -= turns.shift()!.content.length;
  return turns;
}

/** Saves in order (question first). A failed save is logged; the visitor still gets the answer. */
type SavedRow = {
  role: "user" | "assistant"; content: string; model?: string;
  input_tokens?: number; output_tokens?: number; cache_read_tokens?: number; cache_write_tokens?: number; cost_usd?: number;
};
async function save(conversationId: string, rows: SavedRow[]) {
  for (const r of rows) {
    const { error } = await serviceClient().from("site_chat_messages").insert([{ conversation_id: conversationId, ...r, model: r.model ?? null }]);
    if (error) { console.error("Site chat: message not saved:", error.message); return; }
  }
}
