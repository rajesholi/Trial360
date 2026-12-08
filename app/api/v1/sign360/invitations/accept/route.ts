import { z } from "zod";
import { handle, parseBody } from "@/lib/api/http";
import { acceptInvitation } from "@/lib/api/sign360";

const schema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(8, "Use at least 8 characters").max(72),
}).strict();

// Public (Part 37a, D183): an external signer opens their single-use link and chooses a password. The token is 256 bits,
// stored only as its SHA-256, single use and valid for 7 days.
export const POST = handle(async (req: Request) => {
  const { token, password } = await parseBody(req, schema);
  return Response.json(await acceptInvitation(token, password));
});
