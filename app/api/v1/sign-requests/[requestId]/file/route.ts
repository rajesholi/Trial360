import { requireSigner } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, invalidRequest } from "@/lib/api/http";
import { loadRequest } from "@/lib/api/sign360";
import { serviceClient } from "@/lib/api/service";

// Part 36a: a short-lived link to the PDF to review (source) or the signed copy (final). A signer opening the source
// of an open request is recorded as "viewed" in the event log.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ requestId: string }> }) => {
  const ctx = await requireSigner(req);
  const { request: r, signers } = await loadRequest(ctx, idParam((await params).requestId));
  const version = new URL(req.url).searchParams.get("version") === "final" ? "final" : "source";
  const path = version === "final" ? r.final_path : r.source_path;
  if (!path) throw invalidRequest("The signed copy is made when every signer has signed");
  const svc = serviceClient();
  const { data, error } = await svc.storage.from("Documents").createSignedUrl(path, 120);
  if (error || !data) throw new Error(`Could not open the file: ${error?.message}`);
  const me = signers.find((s) => s.user_id === ctx.user.id);
  if (version === "source" && me && me.status === "pending" && r.status === "in_progress") {
    const { error: eErr } = await svc.from("sign_events").insert([{ request_id: r.id, event: "viewed", actor_id: ctx.user.id, actor_email: ctx.user.email,
      detail: "Opened the document for review" }]);
    if (eErr) throw new Error(`Could not record the view: ${eErr.message}`);
  }
  return Response.json({ url: data.signedUrl, version });
});
