import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { AUDIT_ENTITIES, listAudit } from "@/lib/server/services/audit";
import { Fields } from "@/lib/server/validate";

/** L1 [v1.3] */
export const GET = authed(async ({ req }) => {
  const q = Fields.query(req);
  const filter = {
    entity: q.oneOf("entity", AUDIT_ENTITIES),
    entityId: q.id("entityId"),
    from: q.date("from"),
    to: q.date("to"),
  };
  return ok(await listAudit(filter, q.page()));
});
