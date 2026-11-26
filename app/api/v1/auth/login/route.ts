import { login } from "@/lib/server/auth";
import { ok, readJson } from "@/lib/server/http";
import { open } from "@/lib/server/route";
import { Fields } from "@/lib/server/validate";

/** 3.1 Login Owner */
export const POST = open(async (req) => {
  const f = Fields.body(await readJson(req));
  const username = f.str("username", { required: true, max: 50 });
  const password = f.str("password", { required: true, max: 100 });
  return ok(await login(username, password), "Login berhasil.");
});
