import { z } from "zod";
import { requireSigner } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { password, reauthenticate } from "@/lib/api/qc";
import { finalize, loadRequest, notifyTurn } from "@/lib/api/sign360";

const schema = z.object({ password }).strict();

// Part 36a (D173, D174): signs with a password re-check. The database checks the order and consumes the single-use
// proof. The last signature makes the signed copy and files it to Document Intake (D175).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ requestId: string }> }) => {
  const ctx = await requireSigner(req);
  const id = idParam((await params).requestId);
  const before = await loadRequest(ctx, id);
  const me = before.signers.find((s) => s.user_id === ctx.user.id);
  if (!me) throw invalidRequest("You are not a signer of this request");
  if (!before.my_turn) {
    throw invalidRequest(me.status !== "pending" ? `You have already ${me.status} this request`
      : before.request.status !== "in_progress" ? `This request is ${before.request.status.replace("_", " ")}`
      : "It is not your turn yet: earlier signers must sign first");
  }
  const b = await parseBody(req, schema);
  const proof = await reauthenticate(ctx, b.password, "sign360_signature", null);
  const { data, error } = await ctx.db.rpc("sign360_sign", { p_request: id, p_reauth: proof });
  if (error) throw dbError(error);
  const result = data as { signed_at: string; signature_hash: string; remaining: number };

  let completed = false;
  let completionError: string | null = null;
  if (result.remaining === 0) {
    try {
      completed = (await finalize(id, new URL(req.url).origin)).completed;
    } catch (e) {
      // The signature stands; the signed copy can be made again (POST .../complete).
      console.error("Sign360 finalize failed:", e);
      completionError = "Your signature is recorded, but the signed copy could not be made yet. Try again from the request.";
    }
  } else if (!before.signers.some((s) => s.id !== me.id && s.status === "pending" && s.position === me.position)) {
    await notifyTurn(id, new URL(req.url).origin);
  }
  return Response.json({ ...result, completed, completion_error: completionError, request: await loadRequest(ctx, id) });
});
