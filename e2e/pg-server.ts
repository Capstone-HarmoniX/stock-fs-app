/* Throwaway real Postgres (embedded-postgres) for tests / the Playwright run. */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

const port = Number(process.env.E2E_PG_PORT ?? 54329);
const pg = new EmbeddedPostgres({
  databaseDir: mkdtempSync(join(tmpdir(), "byn-pg-")),
  user: "postgres",
  password: "postgres",
  port,
  persistent: false,
  onLog: () => {},
  onError: console.error,
});
const stop = async () => { await pg.stop(); process.exit(0); };
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

pg.initialise()
  .then(() => pg.start())
  .then(() => console.log(`pg ready on ${port}`))
  .catch((e) => { console.error(e); process.exit(1); });
