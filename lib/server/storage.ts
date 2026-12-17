import { AwsClient } from "aws4fetch";
import { ApiError, CODES } from "./http";
import { logger } from "./logger";

/* Private Cloudflare R2 bucket for uploaded spreadsheets (S3 API). */

const log = logger.child({ module: "storage" });

export const UPLOAD_URL_TTL_SECONDS = 5 * 60;

const unavailable = () => new ApiError(CODES.STORAGE_UNAVAILABLE, "Penyimpanan file tidak tersedia, coba lagi nanti.");

function bucket() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_IMPORT_BUCKET, R2_ENDPOINT } = process.env;
  const endpoint = R2_ENDPOINT || (R2_ACCOUNT_ID && `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`);
  if (!endpoint || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_IMPORT_BUCKET) {
    log.error("R2 is not configured");
    throw unavailable();
  }
  return {
    client: new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, service: "s3", region: "auto", retries: 2 }),
    url: (key: string) => new URL(`${endpoint.replace(/\/+$/, "")}/${R2_IMPORT_BUCKET}/${key}`),
  };
}

/** Link the browser can PUT one file to, without our keys. */
export async function presignUpload(key: string): Promise<string> {
  const { client, url } = bucket();
  const target = url(key);
  target.searchParams.set("X-Amz-Expires", String(UPLOAD_URL_TTL_SECONDS));
  const signed = await client.sign(target, { method: "PUT", aws: { signQuery: true } });
  return signed.url;
}

/** The stored file, or null when it was never uploaded (or has expired). */
export async function readUpload(key: string, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const { client, url } = bucket();
  let res: Response;
  try {
    res = await client.fetch(url(key), { signal: AbortSignal.timeout(20_000), cache: "no-store" });
    if (res.status === 404) return null;
    if (res.ok && Number(res.headers.get("content-length") ?? 0) <= maxBytes) return new Uint8Array(await res.arrayBuffer());
  } catch (err) {
    log.error({ err }, "R2 request failed");
    throw unavailable();
  }
  await res.body?.cancel();
  if (res.ok) throw new ApiError(CODES.FORMAT, `Ukuran file maksimal ${maxBytes / 1024 / 1024} MB.`);
  log.error({ status: res.status }, "R2 returned an error");
  throw unavailable();
}
