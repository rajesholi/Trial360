import { handle } from "@/lib/api/http";
import { createSiteWorkspace, getSetup } from "@/lib/api/setup";

// Site360 site setup (site organisation + first study), once per account made with a Site360 sign-up link.
export const GET = handle((req: Request) => getSetup(req, "site360"));
export const POST = handle((req: Request) => createSiteWorkspace(req));
