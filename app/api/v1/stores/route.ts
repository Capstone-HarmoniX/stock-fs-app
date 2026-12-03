import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { createStore, listStores, STORE_TYPES } from "@/lib/server/services/stores";
import { Fields } from "@/lib/server/validate";

/** T1 [v1.3] */
export const GET = authed(async ({ req, ctx }) => {
  const q = Fields.query(req);
  const filter = { search: q.str("search", { max: 100 }), hasBon: q.bool("hasBon"), archived: q.bool("archived"), type: q.oneOf("type", STORE_TYPES) };
  return ok(await listStores(ctx, filter, q.page()));
});

/** T3 [v1.3] */
export const POST = authed(async ({ req, ctx }) => {
  const f = Fields.body(await readJson(req));
  const input = {
    name: f.str("name", { required: true, max: 100 }),
    area: f.str("area", { max: 100 }),
    phone: f.str("phone", { max: 30 }),
    notes: f.str("notes", { max: 500 }),
    type: f.oneOf("type", STORE_TYPES),
  };
  return ok(await createStore(ctx, input), "Toko berhasil ditambahkan.");
});
