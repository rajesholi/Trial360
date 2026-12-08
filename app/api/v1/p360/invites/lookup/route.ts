import { z } from "zod";
import { handle, parseBody } from "@/lib/api/http";
import { hashToken } from "@/lib/api/invitations";
import { maskEmail } from "@/lib/api/p360";
import { serviceClient } from "@/lib/api/service";

const schema = z.object({ token: z.string().min(20).max(200) });

// Public: what the activation page may show about an invite link. The email is masked; nothing else is revealed.
export const POST = handle(async (req: Request) => {
  const { token } = await parseBody(req, schema);
  const { data, error } = await serviceClient().rpc("p360_invite_lookup", { p_token_hash: hashToken(token) });
  if (error) throw new Error(`Invite lookup failed: ${error.message}`);
  const row = (Array.isArray(data) ? data[0] : data) as
    { state: string; first_name: string | null; email: string | null; language: string } | undefined;
  const state = row?.state ?? "unknown";
  return Response.json({
    state,
    language: row?.language === "es" ? "es" : "en",
    first_name: state === "valid" ? row?.first_name ?? "" : "",
    email: state === "valid" ? maskEmail(row?.email) : "",
  });
});
