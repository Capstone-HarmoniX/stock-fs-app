/* OpenAPI 3.1 description of /api/v1, rendered by Scalar at /docs.
   Source of truth for behaviour: docs/API_CONTRACT.md. tests/api/openapi.test.mts
   fails if a route handler exists without a matching path here (or the reverse). */

type Schema = Record<string, unknown>;

const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const nullable = (s: Schema): Schema => ({ ...s, type: [s.type as string, "null"] });
const str = (description?: string, extra: Schema = {}): Schema => ({ type: "string", ...(description ? { description } : {}), ...extra });
const int = (description?: string, extra: Schema = {}): Schema => ({ type: "integer", ...(description ? { description } : {}), ...extra });
const bool = (description?: string): Schema => ({ type: "boolean", ...(description ? { description } : {}) });
const uuid = (description?: string): Schema => str(description, { format: "uuid" });
const date = (description?: string): Schema => str(description, { format: "date", example: "2026-11-18" });
const dateTime = (description?: string): Schema => str(description, { format: "date-time", example: "2026-11-18T09:00:00+07:00" });
const rp = (description?: string): Schema => int(description ? `${description} (rupiah)` : "Rupiah", { example: 300000 });
const arr = (items: Schema): Schema => ({ type: "array", items });
const enm = (values: string[], description?: string): Schema => str(description, { enum: values });
const obj = (properties: Record<string, Schema>, required: string[] = Object.keys(properties)): Schema => ({
  type: "object",
  properties,
  required,
});

/* ------------------------------------------------------------- envelopes */

const envelope = (data: Schema, message = "Data berhasil diambil."): Schema =>
  obj({
    responseMessage: str("Pesan untuk ditampilkan ke pengguna", { example: message }),
    responseCode: str("00 = berhasil", { example: "00" }),
    data,
  });

const paged = (item: Schema, extra: Record<string, Schema> = {}): Schema =>
  obj({ ...extra, items: arr(item), page: int(undefined, { example: 1 }), limit: int(undefined, { example: 20 }), total: int(undefined, { example: 42 }) });

const ERRORS: Record<string, { http: number; message: string }> = {
  "11": { http: 400, message: "[nama_field] tidak boleh kosong." },
  "12": { http: 400, message: "Format [nama_field] tidak valid." },
  "13": { http: 404, message: "Data tidak ditemukan." },
  "14": { http: 409, message: "Stok tidak mencukupi untuk Teh Gelas 200 ml (tersedia 5 dus, diminta 10 dus)." },
  "15": { http: 400, message: "Metode pembayaran tidak valid. Gunakan cash atau bon." },
  "16": { http: 409, message: "Pesanan sudah lunas." },
  "17": { http: 401, message: "Username atau password salah." },
  "18": { http: 401, message: "Token tidak valid atau kedaluwarsa, silakan login ulang." },
  "19": { http: 503, message: "Layanan AI tidak tersedia, coba lagi nanti." },
  "19q": { http: 429, message: "Layanan AI sedang dibatasi, coba lagi nanti." },
  "20": { http: 409, message: "Pesanan sudah dikirim." },
  "21": { http: 409, message: "Data dengan nama ini sudah ada." },
  "22": { http: 409, message: "Pesanan sudah dibatalkan." },
  "23": { http: 400, message: "Hasil hitung sama dengan stok tercatat, tidak ada yang diubah." },
  "24": { http: 400, message: "Jumlah bayar melebihi sisa bon." },
  "25": { http: 409, message: "Data punya riwayat, tidak bisa dihapus (arsipkan saja)." },
  "26": { http: 403, message: "Hanya owner yang boleh melakukan ini." },
  "27": { http: 503, message: "Penyimpanan file tidak tersedia, coba lagi nanti." },
  "99": { http: 500, message: "Kesalahan internal server." },
};

const STATUS_TEXT: Record<number, string> = {
  400: "Request tidak valid",
  401: "Belum login / token tidak valid",
  403: "Tidak punya akses (hanya owner)",
  404: "Data tidak ditemukan",
  409: "Bertentangan dengan kondisi data",
  415: "Content-Type bukan application/json",
  429: "Kuota layanan AI habis",
  500: "Kesalahan internal server",
  503: "Layanan AI atau penyimpanan file tidak tersedia",
};

/** Success + error responses. Codes sharing an HTTP status become named examples. */
function responses(data: Schema, message: string, codes: string[], opts: { json?: boolean } = {}) {
  const out: Record<string, unknown> = {
    200: { description: message, content: { "application/json": { schema: envelope(data, message) } } },
  };
  const byStatus = new Map<number, string[]>();
  for (const c of [...codes, "99"]) {
    const e = ERRORS[c];
    byStatus.set(e.http, [...(byStatus.get(e.http) ?? []), c]);
  }
  if (opts.json) byStatus.set(415, ["415"]);
  for (const [status, list] of byStatus) {
    const examples = Object.fromEntries(
      list.map((c) => {
        const code = c === "415" ? "12" : c.replace("q", "");
        const message = c === "415" ? "Content-Type tidak didukung. Gunakan application/json." : ERRORS[c].message;
        return [`code ${c === "19q" ? "19 (kuota)" : c === "415" ? "12 (415)" : c}`, { value: { responseMessage: message, responseCode: code, data: null } }];
      }),
    );
    out[status] = { description: STATUS_TEXT[status], content: { "application/json": { schema: ref("Error"), examples } } };
  }
  return out;
}

const AUTH = [{ bearerAuth: [] }];
const NO_AUTH: unknown[] = [];

/* --------------------------------------------------------------- params */

const q = (name: string, schema: Schema, description: string) => ({ name, in: "query", required: false, schema, description });
const path = (name: string, description: string) => ({ name, in: "path", required: true, schema: uuid(), description });
const PAGE = [q("page", int(undefined, { minimum: 1, default: 1 }), "Nomor halaman"), q("limit", int(undefined, { minimum: 1, maximum: 100, default: 20 }), "Jumlah data per halaman (maks. 100)")];

const RANGE = [
  { ...q("startDate", date(), "Tanggal mulai (inklusif)"), required: true },
  { ...q("endDate", date(), "Tanggal akhir (inklusif)"), required: true },
];
const STORE_FILTER = q("storeType", enm(["semua", "agen", "toko"]), "Default semua");
const CHART_LIMIT = q("limit", int(undefined, { minimum: 1, maximum: 100, default: 5 }), "Jumlah produk");
const FORECAST_NOTE =
  "Prediksi berasal dari layanan AI (`/predict/stock/weekly`) untuk minggu kalender berikutnya. Jika layanan AI gagal, prediksi bernilai null dan data stok tetap dikirim.";
const pct = (description: string): Schema => ({ type: ["number", "null"], description });
const chart = (data: Schema, extra: Record<string, Schema> = {}): Schema => obj({ data, ...extra, meta: { type: "object" } });

const body = (schema: Schema, example: unknown, required = true) => ({
  required,
  content: { "application/json": { schema, example } },
});

/* -------------------------------------------------------------- schemas */

const schemas: Record<string, Schema> = {
  Error: obj({ responseMessage: str(), responseCode: str("Kode respons, lihat tabel di deskripsi"), data: { type: "null" } }),
  UserRef: nullable(obj({ userId: uuid(), name: str() })),
  User: obj({ userId: uuid(), username: str(undefined, { example: "owner" }), name: str(), role: enm(["owner", "staff"]) }),
  Session: obj({
    token: str("Access token. Kirim sebagai `Authorization: Bearer {token}`"),
    expiresIn: int("Masa berlaku token (detik)", { example: 3600 }),
    refreshToken: str("Untuk POST /auth/refresh"),
    user: ref("User"),
  }),
  Category: obj({ categoryId: uuid(), name: str(undefined, { example: "Teh" }), productCount: int() }),
  CategoryRef: obj({ categoryId: uuid(), name: str() }),
  Product: obj({
    productId: uuid(),
    name: str("Nama produk, termasuk ukuran", { example: "Air Mineral Gelas 240 ml" }),
    category: str("Nama kategori", { example: "Air Mineral" }),
    unit: enm(["dus"], "Selalu dus"),
    stockDus: int("Stok saat ini"),
    minStockDus: int("Batas stok minimum"),
    pricePerDusRp: rp("Harga jual per dus"),
    lowStock: bool("true jika stockDus < minStockDus"),
    categoryId: uuid("[v1.3]"),
    reservedDus: int("[v1.3] Dus di pesanan yang belum dikirim"),
    availableDus: int("[v1.3] stockDus − reservedDus (bisa negatif)"),
    stockStatus: enm(["aman", "menipis", "habis"], "[v1.3] aman ≥ minimum, menipis < minimum, habis = 0"),
    archived: bool("[v1.4] true = diarsipkan (disembunyikan dari daftar aktif dan pilihan pesanan)"),
  }),
  ProductDetail: {
    allOf: [ref("Product"), obj({ createdAt: dateTime(), updatedAt: dateTime(), createdBy: ref("UserRef"), updatedBy: ref("UserRef") })],
  },
  ProductCreated: obj({ productId: uuid(), stockDus: int("Stok awal tersimpan") }),
  StockResult: obj({ productId: uuid(), stockDus: int("Stok setelah perubahan"), movementId: uuid() }),
  AdjustResult: obj({ productId: uuid(), stockDus: int(), movementId: uuid(), diffDus: int("Selisih yang dicatat (+/−)") }),
  StockMovement: obj({
    movementId: uuid(),
    productId: uuid(),
    type: enm(["in", "out"]),
    qtyDus: int("Selalu positif"),
    referenceId: nullable(uuid("orderId jika dari pengiriman")),
    createdAt: dateTime(),
    source: enm(["initial", "in", "out", "delivery", "adjust"], "[v1.3] Asal pergerakan"),
    productName: str("[v1.3]"),
    customerName: nullable(str("[v1.3] Nama toko untuk pengiriman")),
    note: nullable(str("[v1.3]")),
    createdBy: ref("UserRef"),
  }),
  Store: obj({
    storeId: uuid(),
    code: str("Kode anonim untuk layanan AI", { example: "TOKO-001" }),
    name: str(undefined, { example: "Toko Madura Sejahtera" }),
    area: str(),
    phone: nullable(str("Angka saja", { example: "081200001101" })),
    notes: nullable(str()),
    type: enm(["toko", "agen"], "[v1.5] toko = hanya bayar lunas (cash); agen = boleh cash atau bon (tempo)"),
    outstandingRp: rp("Total bon belum lunas"),
    openBonCount: int("Jumlah bon belum lunas"),
    oldestBonDays: int("Umur bon tertua (hari)"),
    archived: bool("[v1.4] true = diarsipkan (disembunyikan dari daftar aktif dan pilihan toko pesanan)"),
  }),
  StoreDetail: { allOf: [ref("Store"), obj({ createdAt: dateTime() })] },
  OrderItem: obj({
    productId: uuid(),
    productName: str(),
    qtyDus: int(),
    pricePerDusRp: rp("[v1.3] Harga saat pesanan dibuat"),
    subtotalRp: rp("[v1.3]"),
  }),
  Order: obj({
    orderId: uuid(),
    customerName: str(),
    orderDate: date(),
    status: enm(["dipesan", "dikirim", "dibatalkan"], "dibatalkan = [v1.3]"),
    paymentStatus: enm(["lunas", "bon"]),
    totalRp: rp(),
    items: arr(ref("OrderItem")),
    storeId: uuid("[v1.3]"),
    scheduledDeliveryDate: nullable(date("[v1.3] Rencana kirim")),
    deliveredDate: nullable(date("[v1.3] Tanggal kirim sebenarnya")),
    paymentMethod: enm(["cash", "bon"], "[v1.3]"),
    paidRp: rp("[v1.3] Sudah dibayar"),
    remainingRp: rp("[v1.3] Sisa bon"),
    totalDus: int("[v1.3]"),
    createdAt: dateTime("[v1.3]"),
  }),
  OrderDetail: {
    allOf: [
      ref("Order"),
      obj({
        payments: arr(obj({ paymentId: uuid(), amountRp: rp(), paidDate: date(), createdBy: ref("UserRef"), reversedAt: nullable(str(undefined, { format: "date-time" })), reversedBy: ref("UserRef"), reverseReason: nullable(str()) })),
        deliveredAt: nullable(dateTime()),
        cancelledAt: nullable(dateTime()),
        createdBy: ref("UserRef"),
        deliveredBy: ref("UserRef"),
        cancelledBy: ref("UserRef"),
      }),
    ],
  },
  OrderCreated: obj({
    orderId: uuid(),
    status: enm(["dipesan"]),
    paymentMethod: enm(["cash", "bon"]),
    paymentStatus: enm(["lunas", "bon"], "cash → lunas, bon → bon"),
    totalRp: rp(),
    storeId: uuid("[v1.3]"),
    customerName: str("[v1.3]"),
  }),
  DeliverResult: obj({ orderId: uuid(), status: enm(["dikirim"]), stockAfter: arr(obj({ productId: uuid(), stockDus: int() })) }),
  Shortage: obj({ productId: uuid(), productName: str(), needDus: int(), haveDus: int() }),
  PayFullResult: obj({ orderId: uuid(), paymentStatus: enm(["lunas"]), totalBonRp: rp("Total seluruh bon belum lunas setelah perubahan") }),
  PayPartResult: obj({ orderId: uuid(), paymentStatus: enm(["lunas", "bon"]), paidRp: rp(), remainingRp: rp(), totalBonRp: rp() }),
  StorePayResult: obj({
    storeId: uuid(),
    outstandingRp: rp("Sisa bon toko setelah pembayaran"),
    orders: arr(obj({ orderId: uuid(), paidRp: rp(), remainingRp: rp(), paymentStatus: enm(["lunas", "bon"]) })),
  }),
  Receivable: obj({
    orderId: uuid(),
    customerName: str(),
    amountRp: rp("Nilai bon pesanan"),
    orderDate: date(),
    storeId: uuid("[v1.3]"),
    paidRp: rp("[v1.3]"),
    remainingRp: rp("[v1.3]"),
    ageDays: int("[v1.3]"),
    status: enm(["dipesan", "dikirim"], "[v1.3]"),
  }),
  StoreReceivable: obj({ storeId: uuid(), customerName: str(), area: str(), outstandingRp: rp(), openBonCount: int(), oldestBonDays: int() }),
  Dashboard: obj({
    totalOrders: int("Pesanan pada periode (tanpa yang dibatalkan)"),
    totalSoldDus: int("Dus terkirim pada periode"),
    totalBonRp: rp("Total bon belum lunas"),
    lowStockCount: int(),
    salesByProduct: arr(obj({ productId: uuid(), productName: str(), soldDus: int() })),
    stockByProduct: arr(obj({ productId: uuid(), productName: str(), stockDus: int(), minStockDus: int() })),
    salesTrend: arr(obj({ date: date(), soldDus: int(), salesRp: rp("[v1.3]") })),
    from: date("[v1.3] Periode yang dipakai"),
    to: date("[v1.3]"),
    totalStockDus: int("[v1.3]"),
    productCount: int("[v1.3]"),
    salesRp: rp("[v1.3] Penjualan pada periode"),
    salesLast7DaysRp: rp("[v1.3]"),
    salesPrev7DaysRp: rp("[v1.3]"),
    weeklySalesRp: arr(obj({ weekStart: date(), totalRp: rp(), current: bool() })),
    pendingDeliveries: int("[v1.3] Pesanan dipesan"),
    overdueDeliveries: int("[v1.3] Dipesan & lewat rencana kirim"),
    nextDelivery: nullable(obj({ date: date(), orders: arr(ref("Order")) })),
    bonStoreCount: int("[v1.3] Toko yang masih bon"),
    lowStock: arr(ref("Product")),
  }),
  Predictions: obj({
    generatedAt: dateTime(),
    horizonDays: int(),
    modelName: nullable(str(undefined, { example: "stock_forecast" })),
    modelVersion: nullable(str(undefined, { example: "0.1.0" })),
    predictions: arr(
      obj({
        productId: uuid(),
        productName: str(),
        currentStockDus: int(),
        predictedDemandDus: int(),
        recommendedRestockDus: int(),
        stockStatus: enm(["aman", "menipis", "kritis"]),
      }),
    ),
    insufficientHistory: arr(obj({ productId: uuid(), productName: str(), entries: int("Hari penjualan yang tersedia (perlu ≥ 14)") })),
  }),
  ChatAnswer: obj({
    sessionId: uuid(),
    answer: str("Kode toko sudah diganti nama toko"),
    intent: enm(["stok", "penjualan", "pembayaran", "lainnya"]),
    answerType: enm(["data", "no_data", "out_of_scope"]),
    createdAt: dateTime(),
  }),
  ChatMessage: obj({
    sessionId: uuid(),
    question: str(),
    answer: str(),
    answerType: enm(["data", "no_data", "out_of_scope"]),
    intent: enm(["stok", "penjualan", "pembayaran", "lainnya"]),
    createdAt: dateTime(),
  }),
  ChatSession: obj({
    sessionId: uuid(),
    title: str("Pertanyaan pertama di sesi ini"),
    messageCount: int(),
    createdAt: dateTime(),
    lastMessageAt: dateTime(),
  }),
  AuditEntry: obj({
    auditId: uuid(),
    entity: enm(["category", "product", "store"]),
    entityId: uuid(),
    action: enm(["create", "update"]),
    changes: {
      type: "object",
      description: "Hanya field yang berubah",
      additionalProperties: obj({ from: {}, to: {} }),
      example: { pricePerDusRp: { from: 21000, to: 22000 } },
    },
    changedBy: ref("UserRef"),
    changedAt: dateTime(),
  }),
  SeedResult: obj({ products: int(), stores: int(), orders: int() }),
};

/* ---------------------------------------------------------------- paths */

const V13 = "**[v1.3]** Tambahan Full-Stack, menunggu persetujuan tim.\n\n";
const V14 = "**[v1.4]** Tambahan Full-Stack, menunggu persetujuan tim.\n\n";
const STORE_TYPE = enm(["toko", "agen"], "[v1.5] default toko");
const ARCHIVED_Q = q("archived", { type: "boolean" }, "[v1.4] false = hanya aktif, true = hanya arsip, kosong = semua");

const orderBody = obj(
  {
    customerName: str("Nama toko. Dicocokkan tanpa beda huruf besar/kecil; nama baru membuat toko baru. Boleh kosong jika `storeId` dikirim", { maxLength: 100 }),
    storeId: uuid("[v1.3] Dipakai menggantikan customerName jika dikirim"),
    orderDate: date("Default hari ini"),
    scheduledDeliveryDate: date("[v1.3] Rencana kirim, ≥ orderDate"),
    paymentMethod: enm(["cash", "bon"]),
    items: arr(obj({ productId: uuid(), qtyDus: int(undefined, { minimum: 1 }) })),
  },
  ["paymentMethod", "items"],
);

const paths: Record<string, Record<string, unknown>> = {
  "/auth/login": {
    post: {
      tags: ["Auth"],
      summary: "Login owner",
      description: "Mengembalikan access token (JWT milik aplikasi). Kirim sebagai `Authorization: Bearer {token}` di endpoint lain.",
      security: NO_AUTH,
      requestBody: body(obj({ username: str(undefined, { maxLength: 50 }), password: str(undefined, { maxLength: 100, format: "password" }) }), { username: "owner", password: "********" }),
      responses: responses(ref("Session"), "Login berhasil.", ["11", "17"], { json: true }),
    },
  },
  "/auth/refresh": {
    post: {
      tags: ["Auth"],
      summary: "Perbarui token [v1.3]",
      description: V13 + "Tukar refreshToken dengan token baru sebelum `expiresIn` habis.",
      security: NO_AUTH,
      requestBody: body(obj({ refreshToken: str() }), { refreshToken: "v1.Mr5..." }),
      responses: responses(ref("Session"), "Token berhasil diperbarui.", ["11", "18"], { json: true }),
    },
  },
  "/auth/me": {
    get: { tags: ["Auth"], summary: "User saat ini [v1.3]", description: V13, security: AUTH, responses: responses(ref("User"), "Data berhasil diambil.", ["18"]) },
  },
  "/categories": {
    get: { tags: ["Categories"], summary: "Daftar kategori [v1.3]", description: V13 + "Untuk dropdown form produk dan filter. Tidak berhalaman.", security: AUTH, responses: responses(obj({ items: arr(ref("Category")) }), "Data berhasil diambil.", ["18"]) },
    post: {
      tags: ["Categories"],
      summary: "Tambah kategori [v1.3]",
      description: V13,
      security: AUTH,
      requestBody: body(obj({ name: str(undefined, { maxLength: 50 }) }), { name: "Teh" }),
      responses: responses(ref("CategoryRef"), "Kategori berhasil ditambahkan.", ["11", "18", "21"], { json: true }),
    },
  },
  "/categories/{categoryId}": {
    patch: {
      tags: ["Categories"],
      summary: "Ganti nama kategori [v1.3]",
      description: V13,
      security: AUTH,
      parameters: [path("categoryId", "ID kategori")],
      requestBody: body(obj({ name: str(undefined, { maxLength: 50 }) }), { name: "Teh Kemasan" }),
      responses: responses(ref("CategoryRef"), "Kategori berhasil diperbarui.", ["11", "13", "18", "21"], { json: true }),
    },
  },
  "/products": {
    get: {
      tags: ["Products"],
      summary: "Daftar produk",
      description: "Produk beserta stok saat ini. Urut nama.",
      security: AUTH,
      parameters: [
        q("category", str(undefined, { maxLength: 50 }), "Filter nama kategori"),
        q("search", str(undefined, { maxLength: 100 }), "Cari nama produk / kategori"),
        ...PAGE,
        q("categoryId", uuid(), "[v1.3] Filter ID kategori"),
        q("lowStock", { type: "boolean" }, "[v1.3] true = hanya di bawah minimum"),
        ARCHIVED_Q,
      ],
      responses: responses(paged(ref("Product")), "Data berhasil diambil.", ["12", "18"]),
    },
    post: {
      tags: ["Products"],
      summary: "Tambah produk",
      description: "Menambah produk beserta stok awal. Kategori dicari berdasarkan nama; nama baru membuat kategori baru. Ukuran ditulis di nama produk.",
      security: AUTH,
      requestBody: body(
        obj(
          {
            name: str("Termasuk ukuran", { maxLength: 100 }),
            category: str(undefined, { maxLength: 50 }),
            initialStockDus: int(undefined, { minimum: 0 }),
            minStockDus: int("Default 0", { minimum: 0 }),
            pricePerDusRp: int(undefined, { minimum: 1 }),
          },
          ["name", "category", "initialStockDus", "pricePerDusRp"],
        ),
        { name: "Air Mineral Gelas 240 ml", category: "Air Mineral", initialStockDus: 50, minStockDus: 10, pricePerDusRp: 30000 },
      ),
      responses: responses(ref("ProductCreated"), "Produk berhasil ditambahkan.", ["11", "12", "18", "21"], { json: true }),
    },
  },
  "/products/{productId}": {
    get: { tags: ["Products"], summary: "Detail produk [v1.3]", description: V13, security: AUTH, parameters: [path("productId", "ID produk")], responses: responses(ref("ProductDetail"), "Data berhasil diambil.", ["13", "18"]) },
    patch: {
      tags: ["Products"],
      summary: "Ubah / arsipkan produk [v1.3, v1.4]",
      description: V13 + "Hanya field yang dikirim yang diubah. Stok diubah lewat /stock/*. Harga baru tidak mengubah pesanan lama.\n\n**[v1.4]** `archived: true` menyembunyikan produk dari daftar stok aktif dan pilihan pesanan; stok dan riwayat tetap utuh. `false` mengaktifkan lagi.",
      security: AUTH,
      parameters: [path("productId", "ID produk")],
      requestBody: body(
        obj(
          {
            name: str(undefined, { maxLength: 100 }),
            category: str(undefined, { maxLength: 50 }),
            pricePerDusRp: int(undefined, { minimum: 1 }),
            minStockDus: int(undefined, { minimum: 0 }),
            archived: bool("[v1.4]"),
          },
          [],
        ),
        { pricePerDusRp: 32000 },
      ),
      responses: responses(ref("ProductDetail"), "Produk berhasil diperbarui.", ["11", "12", "13", "18", "21"], { json: true }),
    },
    delete: {
      tags: ["Products"],
      summary: "Hapus produk [v1.4]",
      description: V14 + "Hapus permanen, hanya jika produk **belum pernah masuk pesanan**; riwayat stoknya ikut terhapus. Jika sudah punya riwayat pesanan → 25, arsipkan saja.",
      security: AUTH,
      parameters: [path("productId", "ID produk")],
      responses: responses(obj({ productId: uuid() }), "Produk berhasil dihapus.", ["13", "18", "25"]),
    },
  },
  "/stock/in": {
    post: {
      tags: ["Stock"],
      summary: "Catat barang masuk",
      security: AUTH,
      requestBody: body(obj({ productId: uuid(), qtyDus: int(undefined, { minimum: 1 }), note: str(undefined, { maxLength: 200 }) }, ["productId", "qtyDus"]), { productId: "991eac57-fbb4-49ab-beb6-68f5811d3eb6", qtyDus: 10, note: "Restock mingguan" }),
      responses: responses(ref("StockResult"), "Barang masuk berhasil dicatat.", ["11", "12", "13", "18"], { json: true }),
    },
  },
  "/stock/out": {
    post: {
      tags: ["Stock"],
      summary: "Catat barang keluar",
      description: "Barang keluar di luar pengiriman (rusak, hilang). Melebihi stok → 14, stok tidak berubah.",
      security: AUTH,
      requestBody: body(obj({ productId: uuid(), qtyDus: int(undefined, { minimum: 1 }), note: str(undefined, { maxLength: 200 }) }, ["productId", "qtyDus"]), { productId: "991eac57-fbb4-49ab-beb6-68f5811d3eb6", qtyDus: 5, note: "Barang rusak" }),
      responses: responses(ref("StockResult"), "Barang keluar berhasil dicatat.", ["11", "12", "13", "14", "18"], { json: true }),
    },
  },
  "/stock/adjust": {
    post: {
      tags: ["Stock"],
      summary: "Hitung ulang stok [v1.3]",
      description: V13 + "Kirim jumlah hasil hitung fisik; server mencatat selisihnya.",
      security: AUTH,
      requestBody: body(obj({ productId: uuid(), countedDus: int(undefined, { minimum: 0 }), note: str("Default: Hitung ulang stok", { maxLength: 200 }) }, ["productId", "countedDus"]), { productId: "991eac57-fbb4-49ab-beb6-68f5811d3eb6", countedDus: 27, note: "Hitung ulang Jumat" }),
      responses: responses(ref("AdjustResult"), "Stok berhasil disesuaikan.", ["11", "12", "13", "18", "23"], { json: true }),
    },
  },
  "/stock/movements": {
    get: {
      tags: ["Stock"],
      summary: "Riwayat pergerakan stok",
      description: "Terbaru lebih dulu.",
      security: AUTH,
      parameters: [
        q("productId", uuid(), "Filter produk"),
        q("from", str(undefined, { format: "date" }), "Tanggal awal (YYYY-MM-DD)"),
        q("to", str(undefined, { format: "date" }), "Tanggal akhir (YYYY-MM-DD)"),
        ...PAGE,
        q("source", str(undefined, { example: "in,adjust" }), "[v1.3] Daftar dipisah koma: initial, in, out, delivery, adjust"),
      ],
      responses: responses(paged(ref("StockMovement")), "Data berhasil diambil.", ["12", "18"]),
    },
  },
  "/stores": {
    get: {
      tags: ["Stores"],
      summary: "Daftar toko [v1.3]",
      description: V13,
      security: AUTH,
      parameters: [q("search", str(), "Nama / area / kode"), q("hasBon", { type: "boolean" }, "true = hanya toko yang masih bon"), ARCHIVED_Q, q("type", enm(["toko", "agen"]), "[v1.5] hanya tipe ini"), ...PAGE],
      responses: responses(paged(ref("Store")), "Data berhasil diambil.", ["12", "18"]),
    },
    post: {
      tags: ["Stores"],
      summary: "Tambah toko [v1.3]",
      description: V13 + "Nomor telepon disimpan angka saja (`0812-0000-1101` → `081200001101`, `62…` → `0…`, 8–15 digit).\n\n**[v1.5]** `type`: `toko` (default, hanya bayar lunas) atau `agen` (boleh bon/tempo). Nilai lain → 12.",
      security: AUTH,
      requestBody: body(obj({ name: str(undefined, { maxLength: 100 }), area: str(), phone: str(), notes: str(), type: STORE_TYPE }, ["name"]), { name: "Warung Barokah", area: "Gang Melati", phone: "0812-0000-1105", type: "toko" }),
      responses: responses(ref("StoreDetail"), "Toko berhasil ditambahkan.", ["11", "12", "18", "21"], { json: true }),
    },
  },
  "/stores/{storeId}": {
    get: { tags: ["Stores"], summary: "Detail toko [v1.3]", description: V13, security: AUTH, parameters: [path("storeId", "ID toko")], responses: responses(ref("StoreDetail"), "Data berhasil diambil.", ["13", "18"]) },
    patch: {
      tags: ["Stores"],
      summary: "Ubah / arsipkan toko [v1.3, v1.4, v1.5]",
      description: V13 + "Hanya field yang dikirim yang diubah; kirim `null` untuk mengosongkan phone / notes.\n\n**[v1.4]** `archived: true` menyembunyikan toko dari daftar aktif dan pilihan toko pesanan; bon dan riwayat tetap utuh.\n\n**[v1.5]** `type` mengubah tipe toko/agen. Agen → toko boleh walau masih ada bon: pesanan bon baru ditolak (15), bon lama tetap bisa dibayar.",
      security: AUTH,
      parameters: [path("storeId", "ID toko")],
      requestBody: body(obj({ name: str(), area: str(), phone: nullable(str()), notes: nullable(str()), archived: bool("[v1.4]"), type: enm(["toko", "agen"], "[v1.5]") }, []), { phone: null, area: "Pasar Baru" }),
      responses: responses(ref("StoreDetail"), "Toko berhasil diperbarui.", ["11", "12", "13", "18", "21"], { json: true }),
    },
    delete: {
      tags: ["Stores"],
      summary: "Hapus toko [v1.4]",
      description: V14 + "Hapus permanen, hanya jika toko **belum punya pesanan maupun pembayaran**. Jika punya riwayat → 25, arsipkan saja.",
      security: AUTH,
      parameters: [path("storeId", "ID toko")],
      responses: responses(obj({ storeId: uuid() }), "Toko berhasil dihapus.", ["13", "18", "25"]),
    },
  },
  "/stores/{storeId}/payments": {
    post: {
      tags: ["Payments & Bon"],
      summary: "Bayar bon toko [v1.3]",
      description: V13 + "Satu jumlah dibagi ke bon toko, dari pesanan terlama.",
      security: AUTH,
      parameters: [path("storeId", "ID toko")],
      requestBody: body(obj({ amountRp: int(undefined, { minimum: 1 }), paidDate: date("Default hari ini") }, ["amountRp"]), { amountRp: 100000 }),
      responses: responses(ref("StorePayResult"), "Pembayaran berhasil dicatat.", ["11", "12", "13", "16", "18", "24"], { json: true }),
    },
  },
  "/orders": {
    get: {
      tags: ["Orders"],
      summary: "Daftar pesanan",
      security: AUTH,
      parameters: [
        q("status", str(undefined, { example: "dipesan" }), "dipesan, dikirim, dibatalkan (boleh dipisah koma)"),
        q("paymentStatus", enm(["lunas", "bon"]), "Filter status bayar"),
        q("customerName", str(), "Cari nama toko"),
        q("from", str(undefined, { format: "date" }), "orderDate awal"),
        q("to", str(undefined, { format: "date" }), "orderDate akhir"),
        ...PAGE,
        q("storeId", uuid(), "[v1.3]"),
        q("scheduledFrom", str(undefined, { format: "date" }), "[v1.3] Rencana kirim awal"),
        q("scheduledTo", str(undefined, { format: "date" }), "[v1.3] Rencana kirim akhir"),
        q("sort", enm(["orderDate", "scheduledDeliveryDate"]), "[v1.3] orderDate (terbaru dulu, default) atau scheduledDeliveryDate (terdekat dulu)"),
      ],
      responses: responses(paged(ref("Order")), "Data berhasil diambil.", ["12", "13", "18"]),
    },
    post: {
      tags: ["Orders"],
      summary: "Catat pesanan",
      description: "Harga per dus diambil dari produk. Stok belum berkurang (berkurang saat pengiriman). `cash` langsung lunas, `bon` dicatat sebagai bon.\n\n**[v1.5]** Toko tipe `toko` hanya boleh `cash`; `bon` → 15. Nama pelanggan baru (lewat `customerName`) dibuat sebagai `toko`.",
      security: AUTH,
      requestBody: body(orderBody, {
        customerName: "Toko Madura Sejahtera",
        orderDate: "2026-11-16",
        scheduledDeliveryDate: "2026-11-18",
        paymentMethod: "cash",
        items: [{ productId: "991eac57-fbb4-49ab-beb6-68f5811d3eb6", qtyDus: 10 }],
      }),
      responses: responses(ref("OrderCreated"), "Pesanan berhasil dicatat.", ["11", "12", "13", "15", "18"], { json: true }),
    },
  },
  "/orders/{orderId}": {
    get: { tags: ["Orders"], summary: "Detail pesanan [v1.3]", description: V13, security: AUTH, parameters: [path("orderId", "ID pesanan")], responses: responses(ref("OrderDetail"), "Data berhasil diambil.", ["13", "18"]) },
    patch: {
      tags: ["Orders"],
      summary: "Ubah pesanan [v1.4]",
      description:
        V14 +
        "Hanya pesanan `dipesan`. Hanya field yang dikirim yang diubah; `items` mengganti seluruh daftar (≥ 1, tanpa produk ganda). Item yang sudah ada tetap memakai harga awalnya; item baru memakai harga produk saat ini.\n\nTagihan ikut total baru: pesanan cash tetap lunas; untuk bon, total baru tidak boleh lebih kecil dari yang sudah dibayar (24).",
      security: AUTH,
      parameters: [path("orderId", "ID pesanan")],
      requestBody: body(
        obj({ scheduledDeliveryDate: nullable(date("≥ orderDate; `null` untuk mengosongkan")), items: arr(obj({ productId: uuid(), qtyDus: int(undefined, { minimum: 1 }) })) }, []),
        { scheduledDeliveryDate: "2026-11-20", items: [{ productId: "991eac57-fbb4-49ab-beb6-68f5811d3eb6", qtyDus: 12 }] },
      ),
      responses: responses(ref("OrderDetail"), "Pesanan berhasil diperbarui.", ["11", "12", "13", "18", "20", "22", "24"], { json: true }),
    },
  },
  "/orders/{orderId}/revert-delivery": {
    post: {
      tags: ["Orders"],
      summary: "Urungkan pengiriman [v1.4]",
      description:
        V14 +
        "Hanya pesanan `dikirim`. Stok dikembalikan sebagai pergerakan `delivery` positif dengan catatan \"Pengiriman dibatalkan\" (riwayat tetap bisa ditelusuri), status kembali `dipesan`. Tagihan dibuat saat pesanan dicatat (3.7), jadi tidak diubah. Pesanan `dipesan` → 20, `dibatalkan` → 22.",
      security: AUTH,
      parameters: [path("orderId", "ID pesanan")],
      responses: responses(
        obj({ orderId: uuid(), status: enm(["dipesan"]), stockAfter: arr(obj({ productId: uuid(), stockDus: int() })) }),
        "Pengiriman berhasil diurungkan.",
        ["13", "18", "20", "22"],
      ),
    },
  },
  "/orders/{orderId}/reopen": {
    post: {
      tags: ["Orders"],
      summary: "Buka kembali pesanan batal [v1.4]",
      description: V14 + "Hanya pesanan `dibatalkan`. Status kembali `dipesan`, stok tidak berubah, tagihannya aktif lagi. Pesanan `dipesan` → 22, `dikirim` → 20.",
      security: AUTH,
      parameters: [path("orderId", "ID pesanan")],
      responses: responses(obj({ orderId: uuid(), status: enm(["dipesan"]) }), "Pesanan berhasil dibuka kembali.", ["13", "18", "20", "22"]),
    },
  },
  "/orders/{orderId}/deliver": {
    post: {
      tags: ["Orders"],
      summary: "Catat pengiriman",
      description: "Semua item harus cukup stoknya; jika satu saja kurang, seluruh pengiriman ditolak (14) dan stok tidak berubah.",
      security: AUTH,
      parameters: [path("orderId", "ID pesanan")],
      requestBody: body(obj({ deliveryDate: date("Tanggal kirim sebenarnya, default hari ini") }, []), { deliveryDate: "2026-11-18" }, false),
      responses: responses(ref("DeliverResult"), "Pengiriman berhasil dicatat.", ["12", "13", "14", "18", "20", "22"], { json: true }),
    },
  },
  "/orders/{orderId}/cancel": {
    post: {
      tags: ["Orders"],
      summary: "Batalkan pesanan [v1.3]",
      description: V13 + "Hanya pesanan `dipesan`. Tagihannya dibatalkan dan keluar dari daftar bon.",
      security: AUTH,
      parameters: [path("orderId", "ID pesanan")],
      responses: responses(obj({ orderId: uuid(), status: enm(["dibatalkan"]) }), "Pesanan berhasil dibatalkan.", ["13", "18", "20", "22"]),
    },
  },
  "/orders/{orderId}/shortages": {
    get: {
      tags: ["Orders"],
      summary: "Cek kekurangan stok [v1.3]",
      description: V13 + "Pengecekan sebelum dialog kirim. Daftar kosong = boleh dikirim.",
      security: AUTH,
      parameters: [path("orderId", "ID pesanan")],
      responses: responses(obj({ items: arr(ref("Shortage")) }), "Data berhasil diambil.", ["13", "18"]),
    },
  },
  "/orders/{orderId}/payment": {
    patch: {
      tags: ["Payments & Bon"],
      summary: "Ubah bon menjadi lunas",
      description: "Membayar seluruh sisa bon pesanan.",
      security: AUTH,
      parameters: [path("orderId", "ID pesanan")],
      requestBody: body(obj({ paymentStatus: enm(["lunas"]), paidDate: date("Default hari ini") }, ["paymentStatus"]), { paymentStatus: "lunas", paidDate: "2026-11-25" }),
      responses: responses(ref("PayFullResult"), "Pembayaran berhasil diperbarui.", ["11", "12", "13", "16", "18", "22"], { json: true }),
    },
  },
  "/orders/{orderId}/payments": {
    post: {
      tags: ["Payments & Bon"],
      summary: "Bayar sebagian bon [v1.3]",
      description: V13,
      security: AUTH,
      parameters: [path("orderId", "ID pesanan")],
      requestBody: body(obj({ amountRp: int(undefined, { minimum: 1 }), paidDate: date("Default hari ini") }, ["amountRp"]), { amountRp: 50000 }),
      responses: responses(ref("PayPartResult"), "Pembayaran berhasil dicatat.", ["11", "12", "13", "16", "18", "22", "24"], { json: true }),
    },
  },
  "/orders/{orderId}/payments/reverse": {
    post: {
      tags: ["Payments & Bon"],
      summary: "Batalkan pembayaran (owner) [v1.6]",
      description: "Hanya owner. Entri pembayaran tidak dihapus: ditandai dibatalkan (waktu, oleh siapa, alasan) dan tidak dihitung lagi sebagai terbayar, sehingga pesanan kembali menjadi bon. Tanpa `paymentId`, semua pembayaran aktif pesanan dibatalkan.",
      security: AUTH,
      parameters: [path("orderId", "ID pesanan")],
      requestBody: body(obj({ paymentId: uuid("Satu entri; kosong = semua"), reason: str("Alasan, maks 200 karakter") }, ["reason"]), { reason: "Salah input" }),
      responses: responses(
        obj({ orderId: uuid(), reversedCount: int(), paymentStatus: str(undefined, { enum: ["lunas", "bon"] }), paidRp: rp(), remainingRp: rp(), totalBonRp: rp() }),
        "Pembayaran dibatalkan.",
        ["11", "12", "13", "18", "22", "23", "26"],
        { json: true },
      ),
    },
  },
  "/receivables": {
    get: {
      tags: ["Payments & Bon"],
      summary: "Daftar bon belum lunas",
      description: "Satu baris per pesanan, terlama lebih dulu. Pesanan dibatalkan tidak ikut.",
      security: AUTH,
      parameters: [...PAGE, q("storeId", uuid(), "[v1.3] Filter toko")],
      responses: responses(paged(ref("Receivable"), { totalBonRp: rp("Total seluruh bon belum lunas") }), "Data berhasil diambil.", ["12", "13", "18"]),
    },
  },
  "/receivables/by-store": {
    get: {
      tags: ["Payments & Bon"],
      summary: "Bon per toko [v1.3]",
      description: V13 + "Untuk layar bon. Urut sisa bon terbesar.",
      security: AUTH,
      parameters: [q("search", str(), "Cari nama toko"), ...PAGE],
      responses: responses(paged(ref("StoreReceivable"), { totalBonRp: rp() }), "Data berhasil diambil.", ["12", "18"]),
    },
  },
  "/dashboard/summary": {
    get: {
      tags: ["Dashboard"],
      summary: "Ringkasan dashboard",
      description: "Field v1.2 ditambah field [v1.3] untuk home screen dan badge sidebar.",
      security: AUTH,
      parameters: [
        q("from", str(undefined, { format: "date" }), "Default 30 hari terakhir"),
        q("to", str(undefined, { format: "date" }), "Default hari ini"),
        q("category", str(), "Filter kategori produk"),
      ],
      responses: responses(ref("Dashboard"), "Data berhasil diambil.", ["12", "18"]),
    },
  },
  "/dashboard/stock/summary": {
    get: {
      tags: ["Dashboard"],
      summary: "Ringkasan permintaan & stok",
      description: `Permintaan = dus dipesan (tanpa yang dibatalkan) 7 hari terakhir. ${FORECAST_NOTE}`,
      security: AUTH,
      responses: responses(
        chart(
          obj({
            totalDemandWeeklyDus: int(),
            prevWeeklyDemandDus: int(),
            demandDeltaPct: pct("null jika minggu sebelumnya 0"),
            predictedDemandNextWeekDus: nullable(int()),
            predictedDeltaPct: pct("Dibanding totalDemandWeeklyDus"),
            totalWarehouseStockDus: int(),
            totalProductCount: int("Produk aktif"),
            productsNeedRestock: int("Produk aktif dengan stok di bawah minimum"),
          }),
        ),
        "Data berhasil diambil.",
        ["18"],
      ),
    },
  },
  "/dashboard/stock/product-ranking": {
    get: {
      tags: ["Dashboard"],
      summary: "Ranking penjualan produk",
      description: "Dus terkirim per produk aktif. `sort=asc` menyertakan produk yang tidak terjual.",
      security: AUTH,
      parameters: [...RANGE, q("sort", enm(["asc", "desc"]), "Default desc"), CHART_LIMIT],
      responses: responses(chart(arr(obj({ productId: uuid(), productName: str(), soldDus: int(), rank: int() }))), "Data berhasil diambil.", ["11", "12", "18"]),
    },
  },
  "/dashboard/stock/monthly-demand-heatmap": {
    get: {
      tags: ["Dashboard"],
      summary: "Permintaan per bulan",
      description: "`weeks` terisi jika `month` dikirim: minggu ke-1 = tanggal 1–7, dan seterusnya.",
      security: AUTH,
      parameters: [
        { ...q("year", int(undefined, { minimum: 2000, maximum: 2100 }), "Tahun"), required: true },
        q("month", int(undefined, { minimum: 1, maximum: 12 }), "Bulan untuk rincian mingguan"),
        q("productId", uuid(), "Kosong = semua produk"),
      ],
      responses: responses(
        chart(arr(obj({ month: int(), demandDus: int() })), {
          weeks: { type: ["array", "null"], items: obj({ week: str(), demandDus: int() }) },
        }),
        "Data berhasil diambil.",
        ["11", "12", "13", "18"],
      ),
    },
  },
  "/dashboard/stock/available-vs-prediction": {
    get: {
      tags: ["Dashboard"],
      summary: "Stok tersedia vs prediksi",
      description: FORECAST_NOTE,
      security: AUTH,
      parameters: [
        q("horizonWeeks", int(undefined, { minimum: 1, maximum: 2, default: 1 }), "Jumlah minggu"),
        q("sortBy", enm(["restock_priority", "predicted_demand"]), "Default restock_priority"),
        q("productId", uuid(), "Satu produk saja"),
        CHART_LIMIT,
      ],
      responses: responses(
        chart(
          arr(
            obj({
              productId: uuid(),
              productName: str(),
              availableStockDus: int(),
              predictedDemandDus: nullable(int()),
              minStockDus: int(),
              deficitDus: int("prediksi + stok minimum - stok"),
              horizonWeeks: int(),
              predictionStatus: enm(["available", "unavailable"]),
            }),
          ),
        ),
        "Data berhasil diambil.",
        ["12", "13", "18"],
      ),
    },
  },
  "/dashboard/finance/summary": {
    get: {
      tags: ["Dashboard"],
      summary: "Ringkasan penjualan & bon",
      description: "Penjualan = nilai pesanan terkirim 7 hari terakhir, dibanding 7 hari sebelumnya.",
      security: AUTH,
      responses: responses(
        chart(
          obj({
            salesThisWeekRp: rp(),
            salesPrevWeekRp: rp(),
            salesDeltaPct: pct("null jika minggu sebelumnya 0"),
            totalReceivablesRp: rp("Total bon belum lunas"),
            unpaidStoreCount: int(),
          }),
        ),
        "Data berhasil diambil.",
        ["18"],
      ),
    },
  },
  "/dashboard/finance/sales-trend": {
    get: {
      tags: ["Dashboard"],
      summary: "Tren penjualan bulanan",
      security: AUTH,
      parameters: [...RANGE, STORE_FILTER],
      responses: responses(chart(arr(obj({ month: str(undefined, { example: "2026-12" }), salesRp: rp() }))), "Data berhasil diambil.", ["11", "12", "18"]),
    },
  },
  "/dashboard/finance/payment-methods": {
    get: {
      tags: ["Dashboard"],
      summary: "Transaksi cash vs bon",
      description: "Berdasarkan tanggal pesan, tanpa pesanan yang dibatalkan. Periode kosong bernilai 0.",
      security: AUTH,
      parameters: [...RANGE, STORE_FILTER, q("groupBy", enm(["day", "week", "month"]), "Default month")],
      responses: responses(
        chart(arr(obj({ period: date("Hari pertama periode"), cashAmountRp: rp(), bonAmountRp: rp(), cashCount: int(), bonCount: int() }))),
        "Data berhasil diambil.",
        ["11", "12", "18"],
      ),
    },
  },
  "/dashboard/finance/receivables/aging": {
    get: {
      tags: ["Dashboard"],
      summary: "Umur bon belum lunas",
      description: "Umur dihitung dari tanggal pesan, sama dengan daftar bon. `topStores` terisi jika `bucketFilter` dikirim.",
      security: AUTH,
      parameters: [
        q("startDate", date(), "Tanggal pesan mulai"),
        q("endDate", date(), "Tanggal pesan akhir"),
        q("bucketFilter", enm(["0-7", "8-14", "15+"]), "Kelompok umur (hari)"),
      ],
      responses: responses(
        chart(arr(obj({ bucket: enm(["0-7", "8-14", "15+"]), receivableRp: rp(), paymentCount: int() })), {
          topStores: { type: ["array", "null"], items: obj({ storeId: uuid(), storeName: str(), bonCount: int(), receivableRp: rp() }) },
        }),
        "Data berhasil diambil.",
        ["12", "18"],
      ),
    },
  },
  "/predictions/stock": {
    get: {
      tags: ["AI"],
      summary: "Prediksi kebutuhan stok",
      description: "Backend mengambil riwayat penjualan dan memanggil layanan AI (timeout 15 detik). Produk dengan riwayat < 14 hari masuk `insufficientHistory`.",
      security: AUTH,
      parameters: [q("horizonDays", int(undefined, { minimum: 1, maximum: 30, default: 7 }), "Jumlah hari ke depan"), q("category", str(), "Filter kategori")],
      responses: responses(ref("Predictions"), "Prediksi berhasil dibuat.", ["12", "18", "19"]),
    },
  },
  "/chat": {
    post: {
      tags: ["AI"],
      summary: "Tanya AI Business Assistant",
      description: "Nama toko dikirim ke layanan AI sebagai kode (TOKO-001) lalu diganti kembali. Pertanyaan dan jawaban disimpan.",
      security: AUTH,
      requestBody: body(obj({ sessionId: uuid("Kosong = sesi baru"), question: str(undefined, { maxLength: 500 }) }, ["question"]), { question: "Toko mana yang masih bon?" }),
      responses: responses(ref("ChatAnswer"), "Jawaban berhasil dibuat.", ["11", "12", "13", "18", "19", "19q"], { json: true }),
    },
  },
  "/chat/history": {
    get: {
      tags: ["AI"],
      summary: "Riwayat chat",
      description: "Hanya sesi milik user yang login. Terlama lebih dulu.",
      security: AUTH,
      parameters: [q("sessionId", uuid(), "Filter sesi"), ...PAGE],
      responses: responses(paged(ref("ChatMessage")), "Data berhasil diambil.", ["12", "13", "18"]),
    },
  },
  "/chat/sessions": {
    get: {
      tags: ["AI"],
      summary: "Daftar sesi chat",
      description: "Hanya sesi milik user yang login. Sesi yang terakhir aktif lebih dulu; judulnya pertanyaan pertama.",
      security: AUTH,
      parameters: [...PAGE],
      responses: responses(paged(ref("ChatSession")), "Data berhasil diambil.", ["12", "18"]),
    },
  },
  "/audit-log": {
    get: {
      tags: ["Audit"],
      summary: "Riwayat perubahan [v1.3]",
      description: V13 + "Setiap tambah / ubah kategori, produk dan toko.",
      security: AUTH,
      parameters: [
        q("entity", enm(["category", "product", "store"]), "Jenis data"),
        q("entityId", uuid(), "ID data"),
        q("from", str(undefined, { format: "date" }), "Tanggal awal"),
        q("to", str(undefined, { format: "date" }), "Tanggal akhir"),
        ...PAGE,
      ],
      responses: responses(paged(ref("AuditEntry")), "Data berhasil diambil.", ["12", "13", "18"]),
    },
  },
  "/import/{entity}/template": {
    get: {
      tags: ["Import"],
      summary: "Unduh template impor (.xlsx / .csv)",
      description: "Khusus owner. Mengunduh file template impor untuk `products`, `orders`, atau `stores`.",
      security: AUTH,
      parameters: [
        path("entity", "Jenis data: products | orders | stores"),
        q("format", enm(["xlsx", "csv"]), "Format file template (default xlsx)"),
      ],
      responses: {
        "200": { description: "File template biner (.xlsx atau .csv)" },
        "400": { description: "Format tidak valid" },
        "401": { description: "Token tidak valid" },
        "403": { description: "Hanya owner" },
        "404": { description: "Entity tidak ditemukan" },
        "500": { description: "Kesalahan internal server" },
      },
    },
  },
  "/import/{entity}/uploads": {
    post: {
      tags: ["Import"],
      summary: "Minta tautan unggah file impor",
      description: "Khusus owner. Kirim file dengan `PUT` ke `uploadUrl` (Cloudflare R2, berlaku 5 menit), lalu panggil preview.",
      security: AUTH,
      parameters: [path("entity", "Jenis data: products | orders | stores")],
      requestBody: body(obj({ fileName: str(undefined, { maxLength: 255 }), sizeBytes: int() }, ["fileName", "sizeBytes"]), { fileName: "stok.xlsx", sizeBytes: 20480 }),
      responses: responses(obj({ importId: uuid(), uploadUrl: str(), expiresAt: str() }), "Tautan unggah berhasil dibuat.", ["11", "12", "13", "18", "26", "27"], { json: true }),
    },
  },
  "/import/{entity}/preview": {
    post: {
      tags: ["Import"],
      summary: "Pratinjau file impor",
      description: "Khusus owner. Membaca file dari R2 dan memeriksa tiap baris tanpa menyimpan data usaha.",
      security: AUTH,
      parameters: [path("entity", "Jenis data: products | orders | stores")],
      requestBody: body(obj({ importId: uuid() }, ["importId"]), { importId: "3f2b8c1e-5d4a-4c7b-9e21-0a6f5b7c8d90" }),
      responses: responses(obj({ importId: uuid(), totalRows: int(), validCount: int(), warningCount: int(), droppedCount: int(), rows: arr({ type: "object" }) }), "Pratinjau data berhasil diproses.", ["11", "12", "13", "18", "21", "26", "27"], { json: true }),
    },
  },
  "/import/{entity}/commit": {
    post: {
      tags: ["Import"],
      summary: "Simpan data impor",
      description: "Khusus owner. Membaca ulang file yang sudah dipratinjau, memeriksanya lagi, dan menyimpan baris bersih dalam satu transaksi. Hanya bisa sekali per unggahan.",
      security: AUTH,
      parameters: [path("entity", "Jenis data: products | orders | stores")],
      requestBody: body(obj({ importId: uuid() }, ["importId"]), { importId: "3f2b8c1e-5d4a-4c7b-9e21-0a6f5b7c8d90" }),
      responses: responses(obj({ insertedCount: int(), stockAddedCount: int(), totalAddedDus: int(), skippedCount: int(), message: str() }), "Impor berhasil disimpan.", ["11", "12", "13", "18", "21", "26", "27"], { json: true }),
    },
  },
  "/dev/seed": {
    post: {
      tags: ["Dev"],
      summary: "Muat data demo [v1.3, dev only]",
      description: V13 + "**Menghapus seluruh data usaha** lalu memuat 6 minggu data demo. 404 di production.",
      security: AUTH,
      responses: responses(ref("SeedResult"), "Data demo berhasil dimuat.", ["13", "18"]),
    },
  },
};

const CODE_TABLE = Object.entries(ERRORS)
  .filter(([c]) => c !== "19q")
  .map(([c, e]) => `| ${c} | ${e.http} | ${e.message} |`)
  .join("\n");

export function openApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "BYN Jaya Perkasa Grosir — Backend API",
      version: "1.4.0-draft",
      description: [
        "Backend aplikasi stok & penjualan (Next.js + Postgres). Mengikuti kontrak tim **A26-CS018 v1.2**; endpoint bertanda **[v1.3]** / **[v1.4]** adalah tambahan Full-Stack yang menunggu persetujuan tim.",
        "",
        "### Konvensi",
        "- Semua respons: `{ responseMessage, responseCode, data }`; `data` = `null` jika gagal. Cek `responseCode`, tampilkan `responseMessage`.",
        "- Semua endpoint kecuali login & refresh butuh `Authorization: Bearer {token}`.",
        "- Tanggal `YYYY-MM-DD`, waktu ISO 8601 (+07:00, Asia/Jakarta). Jumlah dalam dus, uang dalam rupiah (integer).",
        "- Daftar: `page` (default 1), `limit` (default 20, maks 100) → `{ items, page, limit, total }`.",
        "",
        "### Kode respons",
        "| Kode | HTTP | Arti |",
        "|---|---|---|",
        "| 00 | 200 | Berhasil |",
        CODE_TABLE,
        "",
        "Kode 21–24 adalah usulan [v1.3], kode 25 usulan [v1.4].",
      ].join("\n"),
    },
    servers: [{ url: "/api/v1", description: "Server ini" }],
    tags: [
      { name: "Auth" },
      { name: "Categories" },
      { name: "Products" },
      { name: "Stock" },
      { name: "Stores" },
      { name: "Orders" },
      { name: "Payments & Bon" },
      { name: "Dashboard" },
      { name: "AI" },
      { name: "Audit" },
      { name: "Import" },
      { name: "Dev" },
    ],
    security: AUTH,
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Token dari POST /auth/login" },
      },
      schemas,
    },
  };
}
