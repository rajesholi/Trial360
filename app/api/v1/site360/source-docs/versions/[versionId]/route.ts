import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { checkSourceRecord, loadVersion } from "@/lib/api/sourceDocs";
import { parseContent } from "@/lib/site360/sourceDocs";

type Params = { params: Promise<{ versionId: string }> };

// Part 68a: save the whole draft. The content is checked here (shape, limits, keys); the database checks the role,
// that it is still a draft and the row_version the editor loaded, and writes the audit entry. Problems that only block
// approval (an empty visit, unchecked AI items) are returned, not refused.
const schema = z.object({
  content: z.unknown(),
  row_version: z.number().int().min(1),
  protocol_label: z.string().trim().max(120).default(""),
  protocol_record_id: z.string().uuid().nullable().default(null),
  crf_record_id: z.string().uuid().nullable().default(null),
}).strict();

export const PUT = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).versionId);
  const body = await parseBody(req, schema);
  let parsed;
  try { parsed = parseContent(body.content); } catch (e) { throw invalidRequest((e as Error).message); }
  const v = await loadVersion(ctx, id);
  await checkSourceRecord(ctx, body.protocol_record_id, v.site_id, v.study_id, "protocol");
  await checkSourceRecord(ctx, body.crf_record_id, v.site_id, v.study_id, "crf");
  const { data, error } = await ctx.db.rpc("site360_vp_save_draft", {
    p_version: id, p_content: parsed.content, p_row_version: body.row_version, p_protocol_label: body.protocol_label,
    p_protocol_record: body.protocol_record_id, p_crf_record: body.crf_record_id,
  });
  if (error) throw site360DbError(error);
  return Response.json({ version: data, problems: parseContent(parsed.content, true).problems });
});
