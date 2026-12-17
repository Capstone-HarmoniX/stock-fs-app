import assert from "node:assert/strict";
import { describe, it } from "node:test";
import ExcelJS from "exceljs";
import { generateTemplate } from "@/lib/server/services/import";

/* Unit tests for template generation (no database required). */

describe("Import templates", () => {
  it("generates valid XLSX and CSV templates for products, orders, and stores", async () => {
    for (const entity of ["products", "orders", "stores"] as const) {
      const xlsx = await generateTemplate(entity, "xlsx", "2026-12-17");
      assert.match(xlsx.fileName, /\.xlsx$/);
      assert.ok(xlsx.body.byteLength > 0);

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(xlsx.body) as unknown as ArrayBuffer);
      assert.ok(wb.worksheets.length >= 2, `${entity} workbook should include data + Panduan sheet`);
      assert.ok(wb.worksheets[0].rowCount >= 2, `${entity} template should include header + example rows`);

      const csv = await generateTemplate(entity, "csv", "2026-12-17");
      assert.match(csv.fileName, /\.csv$/);
      const text = new TextDecoder().decode(csv.body);
      assert.ok(text.split(/\r?\n/).filter(Boolean).length >= 2);
    }
  });
});
