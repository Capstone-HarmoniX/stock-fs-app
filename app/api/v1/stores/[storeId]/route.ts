import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { deleteStore, getStore, STORE_TYPES, updateStore } from "@/lib/server/services/stores";
import { Fields, pathId } from "@/lib/server/validate";

type P = { storeId: string };

/** T2 [v1.3] */
export const GET = authed<P>(async ({ ctx, params }) => ok(await getStore(ctx, pathId(params.storeId, "Toko"))));

/** T4 [v1.3] / T5 [v1.4] / T8 [v1.5] Only the fields sent are changed; send null to clear phone / notes. */
export const PATCH = authed<P>(async ({ req, ctx, params }) => {
  const id = pathId(params.storeId, "Toko");
  const f = Fields.body(await readJson(req));
  const patch = {
    name: f.has("name") ? f.str("name", { required: true, max: 100 }) : undefined,
    area: f.has("area") ? (f.str("area", { max: 100 }) ?? "") : undefined,
    phone: f.has("phone") ? (f.str("phone", { max: 30 }) ?? null) : undefined,
    notes: f.has("notes") ? (f.str("notes", { max: 500 }) ?? null) : undefined,
    archived: f.has("archived") ? f.bool("archived", { required: true }) : undefined,
    type: f.has("type") ? f.oneOf("type", STORE_TYPES, { required: true }) : undefined,
  };
  return ok(await updateStore(ctx, id, patch), "Toko berhasil diperbarui.");
});

/** T7 [v1.4] Only a store with no orders and no payments (25 otherwise). */
export const DELETE = authed<P>(async ({ ctx, params }) =>
  ok(await deleteStore(ctx, pathId(params.storeId, "Toko")), "Toko berhasil dihapus."),
);
