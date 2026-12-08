import { handle } from "@/lib/api/http";
import { createOrganisation, getSetup } from "@/lib/api/setup";

// TMF360 organisation setup, once per account made with a TMF360 sign-up link (lib/api/setup.ts).
export const GET = handle((req: Request) => getSetup(req, "tmf360"));
export const POST = handle((req: Request) => createOrganisation(req));
