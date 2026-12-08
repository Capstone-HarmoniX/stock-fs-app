import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

mkdirSync("e2e-site/assets", { recursive: true });

test("login redirects to the dashboard and the session survives", async ({ page }) => {
  // Record every auth API call: request payload + response (tokens shortened).
  const calls: unknown[] = [];
  // route.fetch() gives us the body before the page can navigate away.
  await page.route("**/api/v1/auth/**", async (route) => {
    const req = route.request();
    const res = await route.fetch();
    const text = await res.text();
    const short = (k: string, v: unknown) => (typeof v === "string" && /token/i.test(k) ? `${v.slice(0, 24)}…(${v.length} chars)` : v);
    const auth = req.headers()["authorization"];
    calls.push({
      request: { method: req.method(), path: new URL(req.url()).pathname, authorization: auth ? `${auth.slice(0, 31)}…` : undefined, body: req.postData() ? JSON.parse(req.postData()!) : null },
      response: { status: res.status(), body: JSON.parse(JSON.stringify(JSON.parse(text), short)) },
    });
    writeFileSync("e2e-site/assets/api-calls.json", JSON.stringify(calls, null, 2));
    await route.fulfill({ response: res, body: text });
  });

  await page.goto("/");
  await expect(page).toHaveURL(/\/login/); // logged out -> proxy sends us to /login

  await page.getByLabel("Username").fill("owner");
  await page.getByLabel("Kata sandi").fill("proof-pass-123");
  await page.getByRole("button", { name: /masuk/i }).click();

  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
  await page.waitForTimeout(4000); // give the session guard time to bounce us back if /auth/me failed
  await expect(page).not.toHaveURL(/\/login/);
  await page.screenshot({ path: "e2e-site/assets/proof-dashboard.png", fullPage: true });

  await page.goto("/pesanan"); // another dashboard page
  await page.waitForTimeout(3000);
  await expect(page).toHaveURL(/\/pesanan/);
  await page.reload();
  await page.waitForTimeout(3000);
  await expect(page).toHaveURL(/\/pesanan/);
  await page.screenshot({ path: "e2e-site/assets/proof-pesanan-after-reload.png", fullPage: true });
});
