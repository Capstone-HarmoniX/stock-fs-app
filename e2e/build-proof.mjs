/* node e2e/build-proof.mjs — inline the captured API calls into e2e-site/index.html so it opens without a server. */
import { readFileSync, writeFileSync } from "node:fs";

const dir = "e2e-site";
const read = (f) => JSON.parse(readFileSync(`${dir}/assets/${f}`, "utf8"));
const data = { login: read("api-calls.json"), reversal: read("reversal-api-calls.json"), features: read("features-api-calls.json") };
const json = JSON.stringify(data).replaceAll("<", "\\u003c");
const html = readFileSync(`${dir}/index.html`, "utf8").replace(
  /<script id="proof-data" type="application\/json">[\s\S]*?<\/script>/,
  `<script id="proof-data" type="application/json">${json}</script>`,
);
writeFileSync(`${dir}/index.html`, html);
console.log(`inlined ${data.login.length} login + ${data.reversal.length} reversal + ${data.features.length} feature calls`);
