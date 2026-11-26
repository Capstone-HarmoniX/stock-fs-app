import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { askAssistant } from "@/lib/server/services/ai";
import { Fields } from "@/lib/server/validate";

/** 3.14 Tanya AI Business Assistant (via AI service 4.3). */
export const POST = authed(async ({ req, ctx, user }) => {
  const f = Fields.body(await readJson(req));
  const sessionId = f.id("sessionId", { label: "Sesi chat" });
  const question = f.str("question", { required: true, max: 500 });
  return ok(await askAssistant(ctx, user.userId, question, sessionId), "Jawaban berhasil dibuat.");
});
