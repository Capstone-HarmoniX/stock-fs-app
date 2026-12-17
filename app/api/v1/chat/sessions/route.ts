import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { chatSessionList } from "@/lib/server/services/ai";
import { Fields } from "@/lib/server/validate";

/** Daftar sesi chat milik user yang login, terbaru lebih dulu. */
export const GET = authed(async ({ req, user }) => {
  return ok(await chatSessionList(user.userId, Fields.query(req).page()));
});
