import { refresh } from "@/lib/server/auth";
import { ok, readJson } from "@/lib/server/http";
import { open } from "@/lib/server/route";
import { Fields } from "@/lib/server/validate";

/** R1 [v1.3] Renew the access token. */
export const POST = open(async (req) => {
  const f = Fields.body(await readJson(req));
  return ok(await refresh(f.str("refreshToken", { required: true })), "Token berhasil diperbarui.");
});
