import { z } from "zod";
import { requireFeature } from "@/lib/api/ai";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { idParam, loadStudy } from "@/lib/api/db";
import { ApiError, handle, parseBody } from "@/lib/api/http";
import { loadChat, requireBudget, sendMessage, type ChatEvent } from "@/lib/api/trinity";

// A question can take several look-ups before the answer is complete.
export const maxDuration = 300;

type P = { params: Promise<{ studyId: string; chatId: string }> };
const schema = z.object({ text: z.string().trim().min(1, "Type a question").max(4000) });

// The server asks the model, which looks facts up with read-only tools (as the user), and stores both turns with
// the model, the cited sources and the usage. With "Accept: text/event-stream" the answer streams as it is written:
// events "status" (a look-up started), "delta" (answer text), then "done" (the stored chat) or "error".
export const POST = handle(async (req: Request, { params }: P) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  const { studyId, chatId } = await params;
  const study = await loadStudy(ctx, studyId);
  const { text } = await parseBody(req, schema);
  const id = idParam(chatId);

  if (!(req.headers.get("accept") ?? "").includes("text/event-stream")) {
    return Response.json(await sendMessage(ctx, study, id, text));
  }

  // Checked before the stream opens, so these still answer with their proper status codes.
  await requireFeature(ctx, study.org_id, "trinity");
  await requireBudget(ctx, study.org_id);
  await loadChat(ctx, study, id);

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        const chat = await sendMessage(ctx, study, id, text, (e: ChatEvent) => send(e.type, { text: e.text }));
        send("done", chat);
      } catch (err) {
        if (!(err instanceof ApiError)) console.error("Trinity answer failed:", err);
        send("error", { message: err instanceof ApiError ? err.message : "Trinity could not finish the answer. Try again." });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } });
});
