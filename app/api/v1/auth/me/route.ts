import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";

/** R2 [v1.3] Current user. */
export const GET = authed(async ({ user }) => ok(user));
