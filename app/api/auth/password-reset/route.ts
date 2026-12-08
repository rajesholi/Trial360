import { z } from "zod";
import { handle, parseBody } from "@/lib/api/http";
import { sendPasswordResetLink } from "@/lib/api/lockout";

// app: where the person signs in afterwards (Part 37a: Sign360 users who never use TMF360; Part 38: blog authors).
const schema = z.object({ email: z.string().trim().min(3).max(320), app: z.enum(["tmf360", "sign360", "blog"]).optional() }).strict();

// Part 32e (D145): "Forgot password". Public; always answers the same way so it does not reveal which addresses
// have accounts.
export const POST = handle(async (req: Request) => {
  const { email, app } = await parseBody(req, schema);
  await sendPasswordResetLink(email, new URL(req.url).origin, "user", app);
  return Response.json({ ok: true, message: "If an account exists for that address, a link to choose a new password is on its way." });
});
