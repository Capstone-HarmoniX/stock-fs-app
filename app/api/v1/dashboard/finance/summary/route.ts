import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { financeSummary } from "@/lib/server/services/dashboard-charts";

export const GET = authed(async ({ ctx }) => ok(await financeSummary(ctx)));
