import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

mkdirSync("e2e-site/assets", { recursive: true });

type Call = { step: string; request: { method: string; path: string; body: unknown }; response: { status: number; body: unknown } };
const calls: Call[] = [];
let step = "login";
const save = () => writeFileSync("e2e-site/assets/features-api-calls.json", JSON.stringify(calls, null, 2));
const shot = (page: Page, name: string) => page.screenshot({ path: `e2e-site/assets/feature-${name}.png`, fullPage: true });

async function openNewOrder(page: Page) {
  await page.goto("/pesanan");
  await page.getByRole("button", { name: "Pesanan baru" }).first().click();
  return page.getByRole("dialog", { name: "Pesanan baru" });
}

async function oneDus(d: Locator, product: string) {
  await d.getByRole("button", { name: `Increase Jumlah dus ${product}` }).click();
  await expect(d.getByRole("textbox", { name: `Jumlah dus ${product}` })).toHaveValue("1");
}

test("every main feature works end to end, including a 1 dus bon order", async ({ page }) => {
  page.on("response", async (res) => {
    const req = res.request();
    const url = new URL(req.url());
    if (!url.pathname.startsWith("/api/v1/") || req.method() === "GET" || url.pathname.includes("/auth/")) return;
    calls.push({ step, request: { method: req.method(), path: url.pathname, body: JSON.parse(req.postData() ?? "null") }, response: { status: res.status(), body: await res.json().catch(() => null) } });
    save();
  });

  await test.step("login", async () => {
    await page.goto("/login");
    await page.getByLabel("Username").fill("owner");
    await page.getByLabel("Kata sandi").fill("proof-pass-123");
    await page.getByRole("button", { name: /masuk/i }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
  });

  await test.step("stok: add a product with initial stock", async () => {
    step = "stok";
    await page.goto("/stok");
    await page.getByRole("button", { name: /^(Produk|Tambah produk)$/ }).first().click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Nama produk").fill("Teh Gelas Melati 180 ML");
    await d.getByLabel("Kategori").fill("Minuman");
    await d.getByRole("textbox", { name: "Harga per dus" }).fill("40000");
    await d.getByRole("textbox", { name: "Stok awal (dus)" }).fill("50");
    await d.getByRole("button", { name: "Tambah produk" }).click();
    await expect(d).toBeHidden();
    await expect(page.getByText("Teh Gelas Melati 180 ML").first()).toBeVisible();
    await shot(page, "01-stok");
  });

  await test.step("pelanggan: add one agen and one toko", async () => {
    step = "pelanggan";
    for (const [name, type] of [["Agen Berkah Jaya", "Agen"], ["Toko Madura Pak Slamet", "Toko"]] as const) {
      await page.goto("/pelanggan");
      await page.getByRole("button", { name: "Pelanggan", exact: true }).click();
      const d = page.getByRole("dialog");
      await d.getByLabel("Nama pelanggan").fill(name);
      await d.getByRole("radio", { name: type }).click();
      if (type === "Agen") await shot(page, "02-pelanggan-form-agen");
      await d.getByRole("button", { name: "Tambah pelanggan" }).click();
      await expect(d).toBeHidden();
    }
    await expect(page.getByText("Agen", { exact: true }).first()).toBeVisible();
    await shot(page, "03-pelanggan-list");
  });

  await test.step("pesanan: 1 dus on bon for an agen is saved (the reported bug)", async () => {
    step = "bon-1-dus-agen";
    const d = await openNewOrder(page);
    await d.getByRole("combobox", { name: "Toko" }).fill("Agen Berkah Jaya");
    await oneDus(d, "Teh Gelas Melati 180 ML");
    await d.getByRole("radio", { name: "Bon" }).click();
    await shot(page, "04-order-agen-bon-1-dus");
    await d.getByRole("button", { name: "Simpan pesanan" }).click();
    await expect(d).toBeHidden();
    await expect(page.getByText("Pesanan tersimpan")).toBeVisible();
    const created = calls.findLast((c) => c.request.path === "/api/v1/orders");
    expect(created?.response.status).toBe(200);
    expect(created?.request.body).toMatchObject({ paymentMethod: "bon", items: [{ qtyDus: 1 }] });
  });

  await test.step("pesanan: a toko cannot pick bon, 1 dus cash is saved", async () => {
    step = "cash-1-dus-toko";
    const d = await openNewOrder(page);
    await d.getByRole("combobox", { name: "Toko" }).fill("Toko Madura Pak Slamet");
    await oneDus(d, "Teh Gelas Melati 180 ML");
    await expect(d.getByRole("radio", { name: "Bon" })).toBeDisabled();
    await expect(d.getByText("Bon hanya untuk agen.", { exact: false })).toBeVisible();
    await shot(page, "05-order-toko-bon-disabled");
    await d.getByRole("radio", { name: "Lunas (tunai)" }).click();
    await d.getByRole("button", { name: "Simpan pesanan" }).click();
    await expect(d).toBeHidden();
    expect(calls.findLast((c) => c.request.path === "/api/v1/orders")?.response.status).toBe(200);
  });

  await test.step("pesanan: a new customer added from the drawer as agen can take bon", async () => {
    step = "quick-add-agen";
    const d = await openNewOrder(page);
    await d.getByRole("combobox", { name: "Toko" }).fill("Agen Baru Jaya");
    await d.getByRole("button", { name: "sebagai agen" }).click();
    await expect(page.getByText("Toko ditambahkan")).toBeVisible();
    await oneDus(d, "Teh Gelas Melati 180 ML");
    await d.getByRole("radio", { name: "Bon" }).click();
    await d.getByRole("button", { name: "Simpan pesanan" }).click();
    await expect(d).toBeHidden();
    expect(calls.findLast((c) => c.request.path === "/api/v1/orders")?.response.status).toBe(200);
    await shot(page, "06-pesanan-list");
  });

  const bonOrder = calls.find((c) => c.step === "bon-1-dus-agen" && c.request.path === "/api/v1/orders")!.response.body as { data: { orderId: string } };

  await test.step("pengiriman: deliver the bon order, stock goes down", async () => {
    step = "deliver";
    await page.goto("/pengiriman");
    await expect(page.getByText("Agen Berkah Jaya").first()).toBeVisible();
    await shot(page, "07-pengiriman");
    await page.goto(`/pesanan/${bonOrder.data.orderId}`);
    await page.getByRole("button", { name: "Tandai terkirim" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Tandai terkirim" }).click();
    await expect(page.getByRole("button", { name: "Kembali ke belum dikirim" })).toBeVisible();
    await page.goto("/stok");
    await expect(page.getByText("49 dus").first()).toBeVisible();
  });

  await test.step("bon: half payment, then pay the rest", async () => {
    step = "bon-payment";
    await page.goto(`/pesanan/${bonOrder.data.orderId}`);
    await page.getByRole("button", { name: "Catat pembayaran bon" }).click();
    let d = page.getByRole("dialog");
    await d.getByRole("textbox", { name: "Jumlah dibayar" }).fill("20000");
    await d.getByRole("button", { name: "Catat pembayaran" }).click();
    await expect(d).toBeHidden();
    await expect(page.getByText(/Rp\s?20\.000/).first()).toBeVisible();
    await shot(page, "08-bon-partial");
    await page.goto("/bon");
    await expect(page.getByText("Agen Berkah Jaya").first()).toBeVisible();
    await shot(page, "09-bon-list");
    await page.goto(`/pesanan/${bonOrder.data.orderId}`);
    await page.getByRole("button", { name: "Catat pembayaran bon" }).click();
    d = page.getByRole("dialog");
    await d.getByRole("button", { name: "Lunas semua" }).click();
    await d.getByRole("button", { name: "Catat pembayaran" }).click();
    await expect(d).toBeHidden();
    await expect(page.getByText("Lunas").first()).toBeVisible();
    await shot(page, "10-order-lunas");
  });

  await test.step("store detail and dashboard", async () => {
    step = "overview";
    const store = (calls.find((c) => c.step === "pelanggan")!.response.body as { data: { storeId: string } }).data;
    await page.goto(`/toko/${store.storeId}`);
    await expect(page.getByText("Agen", { exact: true }).first()).toBeVisible();
    await shot(page, "11-toko-detail");
    await page.goto("/");
    await expect(page.getByRole("heading").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await shot(page, "12-beranda");
  });

  await test.step("asisten: without an AI service the screen says so instead of hanging", async () => {
    step = "asisten";
    await page.goto("/asisten");
    await page.getByLabel("Pertanyaan").fill("Stok apa yang hampir habis?");
    await page.getByRole("button", { name: "Kirim" }).click();
    await expect(page.getByText(/tidak tersedia|gagal|coba lagi/i).first()).toBeVisible({ timeout: 20_000 });
    await shot(page, "13-asisten");
  });

  save();
});
