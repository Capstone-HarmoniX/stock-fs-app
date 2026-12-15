/* Finds the products and stores a chat question names. Users type partial
   names ("teh melati", "Toko Madura"), so matching works on words. */

interface Named {
  name: string;
}

interface StoreRef extends Named {
  code: string;
}

const WORD = /[\p{L}\p{N}]+/gu;
const MAX_QUESTION = 500;
/** More matches than this means the word is too common to point at a store. */
const MAX_STORES_PER_NAME = 10;

/** Words that appear in store names but do not identify one. */
const STORE_TITLES = new Set(["toko", "warung", "agen", "grosir", "pak", "bapak", "bu", "ibu", "cak", "haji"]);
const COMMON = new Set(["baru", "lama", "besar", "kecil", "produk", "barang", "stok"]);
/** "Selain teh melati, apa yang menipis?" is about the other products. */
const ABOUT_OTHERS = /\b(selain|lain|lainnya|semua)\b/i;

const words = (text: string) => text.toLowerCase().match(WORD) ?? [];

/**
 * Products the question names: it has two words of the name, or one word no
 * other product has. A product that only matches part of what a better match
 * has ("teh gelas" next to "teh gelas melati") is left out.
 */
export function namedProducts<T extends Named>(question: string, products: T[]): T[] {
  if (ABOUT_OTHERS.test(question)) return [];
  const asked = new Set(words(question).filter((w) => w.length >= 3 && !COMMON.has(w)));
  const matches = products
    .map((product) => ({ product, hit: new Set(words(product.name).filter((w) => asked.has(w))) }))
    .filter((m) => m.hit.size > 0);
  const uses = new Map<string, number>();
  for (const m of matches) for (const w of m.hit) uses.set(w, (uses.get(w) ?? 0) + 1);
  return matches
    .filter((m) => m.hit.size >= 2 || [...m.hit].some((w) => uses.get(w) === 1))
    .filter((m) => !matches.some((other) => other.hit.size > m.hit.size && [...m.hit].every((w) => other.hit.has(w))))
    .map((m) => m.product);
}

/**
 * Replace store names in the question with their codes, so the AI service can
 * match them to `customerRef` and never sees a name. An ambiguous name
 * ("Toko Madura") becomes every store it fits.
 */
export function maskStores(question: string, stores: StoreRef[], products: Named[]): { question: string; codes: string[] } {
  const productWords = new Set(products.flatMap((p) => words(p.name)));
  const list = stores.map((s) => ({ code: s.code, words: new Set(words(s.name)) }));
  const storeWords = new Set(list.flatMap((s) => [...s.words]));
  const identifies = (w: string) => w.length >= 3 && /\p{L}/u.test(w) && !STORE_TITLES.has(w) && !COMMON.has(w) && !productWords.has(w);

  // Runs of neighbouring words that all appear in store names.
  const runs: { start: number; end: number; words: Set<string> }[] = [];
  for (const m of question.matchAll(WORD)) {
    const word = m[0].toLowerCase();
    if (!storeWords.has(word)) continue;
    const last = runs.at(-1);
    if (last && /^[\s.'’-]*$/.test(question.slice(last.end, m.index))) {
      last.end = m.index + m[0].length;
      last.words.add(word);
    } else {
      runs.push({ start: m.index, end: m.index + m[0].length, words: new Set([word]) });
    }
  }

  const findStores = (run: Set<string>) => {
    const full = list.filter((s) => [...s.words].every((w) => run.has(w)) && [...s.words].some((w) => !STORE_TITLES.has(w)));
    const longest = Math.max(0, ...full.map((s) => s.words.size));
    if (full.length) return full.filter((s) => s.words.size === longest);
    const scored = list.map((s) => ({ s, score: [...run].filter((w) => identifies(w) && s.words.has(w)).length }));
    const best = Math.max(0, ...scored.map((x) => x.score));
    return best ? scored.filter((x) => x.score === best).map((x) => x.s) : [];
  };

  const codes = new Set<string>();
  let out = "";
  let from = 0;
  for (const run of runs) {
    const found = findStores(run.words);
    if (!found.length || found.length > MAX_STORES_PER_NAME) continue;
    for (const s of found) codes.add(s.code);
    out += question.slice(from, run.start) + found.map((s) => s.code).join(", ");
    from = run.end;
  }
  return { question: (out + question.slice(from)).slice(0, MAX_QUESTION), codes: [...codes] };
}
