import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { draftWithAi } from "@/lib/api/sourceDocsAi";

// Part 68c (docs/part68-plan.md): the AI reads the protocol (and the sample CRF when its text is available) from the
// study's ISF and makes a draft version of the source documents. Only when the site's switch is on; refused when a
// draft already exists. Every AI item must be checked by a person and the PI approves as usual.
export const maxDuration = 300;   // a whole protocol is read in one model call

const uuid = z.string().uuid();
const schema = z.object({
  study: uuid,
  protocol_record: uuid,
  crf_record: uuid.nullable().optional(),
  name: z.string().trim().max(200).nullable().optional(),
}).strict();

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  return Response.json(await draftWithAi(ctx, body), { status: 201 });
});
