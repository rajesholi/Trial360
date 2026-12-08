import { handle } from "@/lib/api/http";
import { signUpWithLink } from "@/lib/api/signupLinks";

// Public: turns a valid Site360 sign-up link into an account, then the browser signs in and goes to /site360/setup.
export const POST = handle((req: Request) => signUpWithLink(req, "site360"));
