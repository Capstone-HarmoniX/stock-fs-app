import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { maskStores, namedProducts } from "@/lib/server/services/chat-mentions";

const products = [
  "Teh Gelas Melati 180 ml",
  "Teh Gelas Apel 180 ml",
  "Minuman Jeruk 150 ml",
  "Minuman Leci 150 ml",
  "Kopi Susu Gelas 160 ml",
].map((name) => ({ name }));
const named = (q: string) => namedProducts(q, products).map((p) => p.name);

describe("chat: products named in a question", () => {
  it("finds the one product that is named", () => {
    assert.deepEqual(named("Stok Teh Gelas Melati tinggal berapa?"), ["Teh Gelas Melati 180 ml"]);
    assert.deepEqual(named("stok leci?"), ["Minuman Leci 150 ml"]);
  });
  it("finds several, and every variant of a shared name", () => {
    assert.deepEqual(named("Stok teh gelas melati dan kopi susu?"), ["Teh Gelas Melati 180 ml", "Kopi Susu Gelas 160 ml"]);
    assert.deepEqual(named("Stok teh gelas?"), ["Teh Gelas Melati 180 ml", "Teh Gelas Apel 180 ml"]);
  });
  it("names nothing for a general question or one about the other products", () => {
    assert.deepEqual(named("Produk apa yang stoknya menipis?"), []);
    assert.deepEqual(named("Minuman apa yang menipis?"), [], "a word several products share is not a name");
    assert.deepEqual(named("Selain teh gelas melati, apa yang menipis?"), []);
  });
});

const stores = [
  { code: "TOKO-001", name: "Toko Madura Pak Slamet" },
  { code: "TOKO-002", name: "Toko Madura Bu Siti" },
  { code: "TOKO-003", name: "Agen Minuman Sumber Rejeki" },
  { code: "TOKO-004", name: "Toko Madura H. Rofi'i" },
  { code: "TOKO-005", name: "Warung Barokah" },
  { code: "TOKO-006", name: "Toko Melati" },
];
const mask = (q: string) => maskStores(q, stores, products);

describe("chat: store names become codes", () => {
  it("replaces a full or partial name", () => {
    assert.deepEqual(mask("Bon Toko Madura Pak Slamet berapa?"), { question: "Bon TOKO-001 berapa?", codes: ["TOKO-001"] });
    assert.equal(mask("bon barokah berapa?").question, "bon TOKO-005 berapa?");
    assert.equal(mask("Bon Sumber Rejeki berapa?").question, "Bon TOKO-003 berapa?");
    assert.equal(mask("Bon toko madura h. rofi'i?").question, "Bon TOKO-004?");
  });
  it("uses every store an ambiguous name fits", () => {
    assert.equal(mask("Bon Toko Madura berapa?").question, "Bon TOKO-001, TOKO-002, TOKO-004 berapa?");
  });
  it("replaces several names in one question", () => {
    assert.deepEqual(mask("Bon Bu Siti dan Warung Barokah?"), { question: "Bon TOKO-002 dan TOKO-005?", codes: ["TOKO-002", "TOKO-005"] });
  });
  it("leaves general words and product names alone", () => {
    for (const q of ["Toko mana yang masih bon?", "Agen minuman mana yang bon?", "Stok Teh Gelas Melati tinggal berapa?", "Bon pak haji?"]) {
      assert.deepEqual(mask(q), { question: q, codes: [] });
    }
    assert.equal(mask("Bon Toko Melati?").question, "Bon TOKO-006?", "a full store name still counts");
  });
  it("never grows the question past the AI service limit", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ code: `TOKO-${100 + i}`, name: `Toko Madura ${i}` }));
    assert.ok(maskStores(`Bon Toko Madura ${"a ".repeat(230)}?`, many, products).question.length <= 500);
  });
});
