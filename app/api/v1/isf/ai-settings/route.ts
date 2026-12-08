import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { inBackground } from "@/lib/api/background";
import { handle, parseBody } from "@/lib/api/http";
import { backfillIsfText } from "@/lib/api/isfText";
import { isfDbError, uuid } from "../_lib/isf";

const reason = z.string().trim().min(3, "Give a reason of at least 3 characters").max(2000);
const schema = z.union([
  z.object({ site_id: uuid, filing_suggestions: z.boolean(), reason }).strict(),
  // Part 67: Ask Trinity (read-only questions over the ISF).
  z.object({ site_id: uuid, ask_trinity: z.boolean(), reason }).strict(),
  // Part 68c: AI first draft of Site360 source documents from the protocol in the ISF.
  z.object({ site_id: uuid, source_documents: z.boolean(), reason }).strict(),
]);

// Switch one of the site's ISF AI features on or off (PI / ISF owner; audited).
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, schema);
  if ("source_documents" in b) {
    const { error } = await ctx.db.rpc("isf_set_source_docs_ai", { p_site_id: b.site_id, p_enabled: b.source_documents, p_reason: b.reason });
    if (error) throw isfDbError(error);
    return Response.json({ source_documents: b.source_documents });
  }
  if ("ask_trinity" in b) {
    const { error } = await ctx.db.rpc("isf_set_ask_trinity", { p_site_id: b.site_id, p_enabled: b.ask_trinity, p_reason: b.reason });
    if (error) throw isfDbError(error);
    // Read the page text of the site's records now, so the first questions find them.
    if (b.ask_trinity) await inBackground(async () => { await backfillIsfText(300, b.site_id).catch(() => 0); });
    return Response.json({ ask_trinity: b.ask_trinity });
  }
  const { error } = await ctx.db.rpc("isf_set_ai_setting", { p_site_id: b.site_id, p_enabled: b.filing_suggestions, p_reason: b.reason });
  if (error) throw isfDbError(error);
  return Response.json({ filing_suggestions: b.filing_suggestions });
});
