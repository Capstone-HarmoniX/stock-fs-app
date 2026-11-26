import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { chatHistory } from "@/lib/server/services/ai";
import { Fields } from "@/lib/server/validate";

/** 3.15 Riwayat Chat (only the signed-in user's sessions). */
export const GET = authed(async ({ req, user }) => {
  const q = Fields.query(req);
  return ok(await chatHistory(user.userId, q.id("sessionId", { label: "Sesi chat" }), q.page()));
});
