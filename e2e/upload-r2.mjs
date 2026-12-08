/* Upload Playwright files from e2e-site/ to an R2 folder.
   One-time login: npx wrangler login
   Bucket name: R2_BUCKET, otherwise stock-fs-e2e. */
import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { extname, join } from "node:path";

const bucket = process.env.R2_BUCKET ?? "stock-fs-e2e";
const roots = ["e2e-site/assets", "e2e-site/playwright"];
const types = {
  ".png": "image/png",
  ".webm": "video/webm",
  ".json": "application/json",
  ".zip": "application/zip",
};

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === ".last-run.json") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

function wrangler(args) {
  const result = spawnSync("npx", ["wrangler", ...args], { stdio: "inherit" });
  return result.status ?? 1;
}

const files = roots.flatMap((dir) => walk(dir));
const who = spawnSync("npx", ["wrangler", "whoami"], { encoding: "utf8" });
const whoText = `${who.stdout ?? ""}\n${who.stderr ?? ""}`;
process.stdout.write(who.stdout ?? "");
process.stderr.write(who.stderr ?? "");
if ((who.status ?? 1) !== 0 || /not authenticated/i.test(whoText)) {
  console.error("Wrangler is not logged in. Run `npx wrangler login`, then `node e2e/upload-r2.mjs`.");
  process.exit(1);
}
if (wrangler(["r2", "bucket", "create", bucket]) !== 0) {
  console.log(`bucket create returned non-zero (it may already exist): ${bucket}`);
}

for (const file of files) {
  const key = file.split("\\").join("/");
  const type = types[extname(file)] ?? "application/octet-stream";
  const status = wrangler(["r2", "object", "put", `${bucket}/${key}`, `--file=${file}`, `--content-type=${type}`, "--remote"]);
  if (status !== 0) {
    console.error(`upload failed: ${key}`);
    process.exit(status);
  }
}

console.log(`uploaded ${files.length} objects to r2://${bucket}/e2e-site/`);
