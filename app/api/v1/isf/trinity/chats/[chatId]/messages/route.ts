import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { ApiError, handle, parseBody } from "@/lib/api/http";
import { askIsfTrinity, loadIsfScope, readyToAsk, type IsfChatEvent } from "@/lib/api/isfTrinity";
import { scopeFields } from "../../../_scope";

// A question can take several look-ups before the answer is complete.
export const maxDuration = 300;

type P = { params: Promise<{ chatId: string }> };
const schema = z.object({ ...scopeFields, text: z.string().trim().min(1, "Type a question").max(4000) }).strict();

// Ask one question. With "Accept: text/event-stream" the answer streams: events "status" (a look-up started),
// "delta" (answer text), "reset" (drop the text so far), then "done" (the stored chat) or "error".
export const POST = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, schema);
  const scope = await loadIsfScope(ctx, b.site_id, b.study_id);
  const id = idParam((await params).chatId);

  if (!(req.headers.get("accept") ?? "").includes("text/event-stream")) {
    return Response.json(await askIsfTrinity(ctx, scope, id, b.text));
  }
  // Checked before the stream opens, so these still answer with their proper status codes.
  await readyToAsk(ctx, scope, id);

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        const chat = await askIsfTrinity(ctx, scope, id, b.text, (e: IsfChatEvent) => send(e.type, { text: e.text }));
        send("done", chat);
      } catch (err) {
        if (!(err instanceof ApiError)) console.error("ISF Trinity answer failed:", err);
        send("error", { message: err instanceof ApiError ? err.message : "Trinity could not finish the answer. Try again." });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } });
});
