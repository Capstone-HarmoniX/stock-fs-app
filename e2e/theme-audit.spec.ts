import { appendFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { lowContrast } from "./contrast";

const theme = process.env.THEME === "light" ? "light" : "dark";
const dir = `e2e-site/${theme}`;

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`${theme} mode screens ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const tag = viewport.width < 600 ? "m" : "d";
    const shot = async (name: string) => {
      await page.screenshot({ path: `${dir}/${tag}-${name}.png`, fullPage: tag === "d" });
      const low = await lowContrast(page);
      for (const l of low) appendFileSync(`${dir}/contrast.jsonl`, JSON.stringify({ page: `${tag}-${name}`, ...l }) + "\n");
      if (theme === "dark") expect(low, `low-contrast text on ${name}`).toEqual([]);
    };
    await page.addInitScript((t) => localStorage.setItem("boardui:theme", t), theme);
    await page.goto("/login");
    await shot("00-login");
    await page.getByLabel("Username").fill("owner");
    await page.getByLabel("Kata sandi").fill("proof-pass-123");
    await page.getByRole("button", { name: /masuk/i }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
    const token = await page.evaluate(() => { for (const k of Object.keys(localStorage)) { const v = JSON.parse(localStorage.getItem(k) ?? "null"); if (v?.token) return v.token as string; } return ""; });
    const call = async (path: string, data: unknown) => (await (await page.request.post(`/api/v1${path}`, { headers: { authorization: `Bearer ${token}` }, data })).json()).data;
    let order = "";
    if (tag === "d") {
      const p1 = await call("/products", { name: "Teh Botol 350 ML", category: "Teh", initialStockDus: 3, pricePerDusRp: 52000, minStockDus: 5 });
      const p2 = await call("/products", { name: "Kopi Sachet", category: "Kopi", initialStockDus: 40, pricePerDusRp: 30000 });
      await call("/products", { name: "Susu Kotak", category: "Susu", initialStockDus: 0, pricePerDusRp: 60000, minStockDus: 2 });
      const agen = await call("/stores", { name: "Agen Dark Jaya", area: "Pasar", type: "agen", phone: "081200001111" });
      const toko = await call("/stores", { name: "Toko Malam", area: "Jl. Mawar" });
      const o = await call("/orders", { storeId: agen.storeId, paymentMethod: "bon", items: [{ productId: p1.productId, qtyDus: 1 }, { productId: p2.productId, qtyDus: 2 }] });
      await call(`/orders/${o.orderId}/payments`, { amountRp: 50000 });
      await call("/orders", { storeId: toko.storeId, paymentMethod: "cash", items: [{ productId: p2.productId, qtyDus: 1 }] });
      order = o.orderId;
      const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
      for (const [back, qty] of [[33, 4], [26, 7], [19, 3], [12, 9], [5, 5], [0, 6]]) {
        const past = await call("/orders", { storeId: toko.storeId, orderDate: day(back), paymentMethod: "cash", items: [{ productId: p2.productId, qtyDus: qty }] });
        await call(`/orders/${past.orderId}/deliver`, { deliveryDate: day(back) });
      }
    }
    const pages: [string, string][] = [["01-beranda", "/"], ["02-stok", "/stok"], ["03-pesanan", "/pesanan"], ["04-pelanggan", "/pelanggan"], ["05-pengiriman", "/pengiriman"], ["06-bon", "/bon"], ["07-asisten", "/asisten"]];
    for (const [name, url] of pages) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      await shot(name);
      if (name === "01-beranda" && tag === "d") {
        const ratios = await page.locator(".recharts-bar-rectangle path").evaluateAll((bars) => {
          const ctx = document.createElement("canvas").getContext("2d")!;
          const rgb = (c: string) => { ctx.fillStyle = "#000"; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
          const lum = (c: number[]) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          let n: Element | null = bars[0];
          while (n && getComputedStyle(n).backgroundColor === "rgba(0, 0, 0, 0)") n = n.parentElement;
          const bg = lum(rgb(n ? getComputedStyle(n).backgroundColor : "#fff"));
          return bars.map((b) => { const l = lum(rgb(getComputedStyle(b).fill)); const [hi, lo] = [Math.max(l, bg), Math.min(l, bg)]; return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100; });
        });
        appendFileSync(`${dir}/chart-bars.txt`, `${JSON.stringify(ratios)}\n`);
        expect(ratios.length).toBeGreaterThan(0);
        if (theme === "dark") for (const r of ratios) expect(r).toBeGreaterThanOrEqual(3);
      }
    }
    if (tag === "m") {
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto("/");
        await page.waitForLoadState("networkidle");
        const spill = await page.locator("main section").evaluateAll((cards) =>
          cards.flatMap((card) => {
            const box = card.getBoundingClientRect();
            return [...card.querySelectorAll("*")]
              .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.bottom > box.bottom + 1 || r.right > box.right + 1); })
              .map((el) => `${(el.textContent ?? "").trim().slice(0, 30)} in ${(card.textContent ?? "").trim().slice(0, 30)}`);
          }),
        );
        expect(spill, `content spilling out of cards at ${width}px`).toEqual([]);
      }
      await page.screenshot({ path: `${dir}/m-01b-beranda-320.png` });
      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(page.getByRole("navigation", { name: "Menu utama" }).getByRole("link", { name: "Asisten" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Asisten" })).toBeHidden();
      await page.getByRole("button", { name: "Pintasan" }).click();
      await shot("07b-shortcuts-open");
      await page.getByRole("button", { name: "Asisten" }).click();
      const sheet = page.getByRole("dialog", { name: "Asisten" });
      await expect(sheet).toBeVisible();
      await sheet.getByLabel("Pertanyaan").fill("Stok apa yang hampir habis?");
      await sheet.getByRole("button", { name: "Kirim" }).click();
      await expect(sheet.getByText(/tidak tersedia|coba lagi/i).first()).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(400);
      await shot("08-chat-sheet");
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await page.getByRole("button", { name: "Pintasan" }).click();
      await page.getByRole("button", { name: "Asisten" }).click();
      await expect(page.getByRole("dialog", { name: "Asisten" }).getByText("Stok apa yang hampir habis?")).toBeVisible();
      await page.keyboard.press("Escape");
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      const dock = page.getByRole("button", { name: "Pintasan" }).locator("..");
      await expect(dock).toHaveCSS("opacity", "1");
      await page.mouse.wheel(0, 600);
      await expect(dock).toHaveCSS("opacity", "0");
      await page.mouse.wheel(0, -300);
      await expect(dock).toHaveCSS("opacity", "1");
    }
    if (tag === "d") {
      await page.goto(`/pesanan/${order}`);
      await page.waitForLoadState("networkidle");
      await shot("08-order-detail");
      await page.getByRole("button", { name: "Catat pembayaran bon" }).click();
      await page.waitForTimeout(500);
      await shot("09-pay-drawer");
      await page.keyboard.press("Escape");
      await page.goto("/pesanan");
      await page.getByRole("button", { name: "Pesanan baru" }).first().click();
      const d = page.getByRole("dialog");
      await d.getByRole("combobox", { name: "Toko" }).fill("Toko Malam");
      await d.getByRole("button", { name: "Increase Jumlah dus Kopi Sachet" }).click();
      await d.getByRole("button", { name: "Increase Jumlah dus Teh Botol 350 ML" }).click();
      for (let i = 0; i < 4; i++) await d.getByRole("button", { name: "Increase Jumlah dus Teh Botol 350 ML" }).click();
      await page.waitForTimeout(300);
      await shot("10-new-order");
      await page.keyboard.press("Escape");
      await page.goto("/pelanggan");
      await page.getByRole("button", { name: "Pelanggan", exact: true }).click();
      await page.waitForTimeout(400);
      await shot("11-customer-form");
      await page.keyboard.press("Escape");
      await page.goto("/stok");
      await page.getByText("Teh Botol 350 ML").first().click();
      await page.waitForLoadState("networkidle");
      await shot("12-product-detail");
    }
  });
}

test(`${theme} loading skeletons`, async ({ page }) => {
  await page.addInitScript((t) => localStorage.setItem("boardui:theme", t), theme);
  await page.goto("/login");
  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Kata sandi").fill("proof-pass-123");
  await page.getByRole("button", { name: /masuk/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
  const held: (() => void)[] = [];
  await page.route(/\/api\/v1\/(?!auth\/)/, (route) => (route.request().method() === "GET" ? new Promise<void>((done) => held.push(done)).then(() => route.continue()) : route.continue()));
  for (const [name, url] of [["beranda", "/"], ["stok", "/stok"], ["pesanan", "/pesanan"], ["pelanggan", "/pelanggan"], ["bon", "/bon"], ["pengiriman", "/pengiriman"], ["order-detail", "/pesanan/00000000-0000-4000-8000-000000000000"]]) {
    await page.goto(url);
    await expect(page.locator("[aria-busy='true']").first()).toBeVisible();
    await page.screenshot({ path: `${dir}/skeleton-${name}.png`, fullPage: true });
  }
  await page.goto("/pesanan");
  await page.getByRole("button", { name: "Pesanan baru" }).first().click();
  await expect(page.getByRole("dialog").locator("[aria-label='Memuat produk']")).toBeVisible();
  await page.screenshot({ path: `${dir}/skeleton-new-order.png` });
  const visibleSpinners = await page.locator(".animate-spin").evaluateAll((els) =>
    els.filter((e) => { for (let n: Element | null = e; n; n = n.parentElement) if (Number(getComputedStyle(n).opacity) === 0) return false; return true; }).length,
  );
  expect(visibleSpinners).toBe(0);
  for (const done of held.splice(0)) done();
});
