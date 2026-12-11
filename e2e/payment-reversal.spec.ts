import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

mkdirSync("e2e-site/assets", { recursive: true });

type Envelope<T = Record<string, unknown>> = { responseCode: string; responseMessage: string; data: T };

const calls: unknown[] = [];
const save = () => writeFileSync("e2e-site/assets/reversal-api-calls.json", JSON.stringify(calls, null, 2));

async function api<T>(page: Page, token: string, method: "POST" | "PATCH", path: string, body: unknown): Promise<T> {
  const res = await page.request.fetch(`/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}` }, data: body });
  const json = (await res.json()) as Envelope<T>;
  calls.push({ step: "setup", request: { method, path: `/api/v1${path}`, body }, response: { status: res.status(), body: json } });
  save();
  if (json.responseCode !== "00") throw new Error(`${method} ${path}: ${json.responseCode} ${json.responseMessage}`);
  return json.data;
}

test("owner reverses a wrong 'Lunas' and the order goes back to bon", async ({ page }) => {
  await page.route(/\/api\/v1\/orders\/[^/]+(\/payments\/reverse)?$/, async (route) => {
    const req = route.request();
    const res = await route.fetch();
    const text = await res.text();
    const path = new URL(req.url()).pathname;
    calls.push({ step: "browser", request: { method: req.method(), path, body: JSON.parse(req.postData() ?? "null") }, response: { status: res.status(), body: JSON.parse(text) } });
    save();
    await route.fulfill({ response: res, body: text });
  });

  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Kata sandi").fill("proof-pass-123");
  await page.getByRole("button", { name: /masuk/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });

  const token = await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      const v = JSON.parse(localStorage.getItem(k) ?? "null");
      if (v?.token) return v.token as string;
    }
    return "";
  });
  expect(token).not.toBe("");

  const product = await api<{ productId: string }>(page, token, "POST", "/products", { name: "Air Mineral 600 ML", category: "Minuman", initialStockDus: 50, pricePerDusRp: 40000 });
  const store = await api<{ storeId: string }>(page, token, "POST", "/stores", { name: "Agen Sumber Rejeki", area: "Pasar Baru", type: "agen" });
  const order = await api<{ orderId: string }>(page, token, "POST", "/orders", {
    storeId: store.storeId,
    orderDate: "2026-12-04",
    paymentMethod: "bon",
    items: [{ productId: product.productId, qtyDus: 2 }],
  });
  await api(page, token, "POST", `/orders/${order.orderId}/payments`, { amountRp: 30000 });
  await api(page, token, "PATCH", `/orders/${order.orderId}/payment`, { paymentStatus: "lunas" });

  await page.goto(`/pesanan/${order.orderId}`);
  await expect(page.getByText("Lunas").first()).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: "e2e-site/assets/reversal-1-lunas.png", fullPage: true });

  await page.getByRole("button", { name: "Batalkan lunas" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batalkan pembayaran" }).click();
  await expect(dialog.getByRole("alert")).toContainText("minimal 3 karakter");
  await dialog.getByLabel("Alasan").fill("Salah input, belum dibayar");
  await page.screenshot({ path: "e2e-site/assets/reversal-2-dialog.png", fullPage: true });
  await dialog.getByRole("button", { name: "Batalkan pembayaran" }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole("button", { name: "Catat pembayaran bon" })).toBeVisible();
  await expect(page.getByText(/dibatalkan/i).first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Catat pembayaran bon" })).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: "e2e-site/assets/reversal-3-back-to-bon.png", fullPage: true });

  const reverses = calls.filter((c) => (c as { request: { path: string } }).request.path.endsWith("/payments/reverse"));
  expect(reverses).toHaveLength(1);
});
