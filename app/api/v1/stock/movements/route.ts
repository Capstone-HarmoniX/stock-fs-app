import { badFormat, ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { listMovements, MOVEMENT_SOURCES } from "@/lib/server/services/catalog";
import { Fields } from "@/lib/server/validate";

/** 3.6 Riwayat Pergerakan Stok */
export const GET = authed(async ({ req }) => {
  const q = Fields.query(req);
  const filter = {
    productId: q.id("productId", { label: "Produk" }),
    from: q.date("from"),
    to: q.date("to"),
    source: q.list("source", MOVEMENT_SOURCES),
  };
  if (filter.from && filter.to && filter.from > filter.to) throw badFormat("from");
  return ok(await listMovements(filter, q.page()));
});
