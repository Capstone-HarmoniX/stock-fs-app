"use client";

import { useState } from "react";
import { FormDrawer } from "@/components/app/form-drawer";
import { Input } from "@/components/base/input/input";
import { NumberField } from "@/components/base/number-field/number-field";
import { toast } from "@/components/base/toast/toast";
import { formatDus } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import type { Product } from "@/lib/types";

const RUPIAH = { style: "currency", currency: "IDR", maximumFractionDigits: 0 } as const;
const num = (v: number) => (Number.isFinite(v) ? v : NaN);

export function ProductDrawer({ isOpen, onOpenChange, product }: { isOpen: boolean; onOpenChange: (o: boolean) => void; product?: Product }) {
  // A fresh form on every open, without remounting on close (keeps the exit animation).
  const [opens, setOpens] = useState(0);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setOpens((n) => n + 1);
  }
  return <FormDrawerShell key={`${product?.id ?? "new"}-${opens}`} isOpen={isOpen} onOpenChange={onOpenChange} product={product} />;
}

function FormDrawerShell({ isOpen, onOpenChange, product }: { isOpen: boolean; onOpenChange: (o: boolean) => void; product?: Product }) {
  const { addProduct, updateProduct } = useStore();
  const [name, setName] = useState(product?.name ?? "");
  const [size, setSize] = useState(product?.size ?? "");
  const [category, setCategory] = useState(product?.category ?? "");
  const [unitsPerDus, setUnits] = useState(product?.unitsPerDus ?? 24);
  const [pricePerDus, setPrice] = useState<number>(product?.pricePerDus ?? NaN);
  const [minStockDus, setMin] = useState(product?.minStockDus ?? 10);
  const [initial, setInitial] = useState<number>(0);

  return (
    <FormDrawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={product ? "Ubah produk" : "Produk baru"}
      description={product ? undefined : "Stok awal dicatat sebagai pergerakan stok pertama."}
      submitLabel={product ? "Simpan" : "Tambah produk"}
      onSubmit={() => {
        const input = { name, size: size.trim(), category: category.trim() || "Lainnya", unitsPerDus, pricePerDus, minStockDus };
        const r = product ? updateProduct(product.id, input) : addProduct(input, initial);
        if (r.ok) toast.success(product ? "Produk diperbarui" : "Produk ditambahkan", { description: name });
        return r;
      }}
    >
      <Input label="Nama produk" placeholder="mis. Teh Gelas Melati" value={name} onChange={setName} isRequired autoFocus={!product} />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Ukuran" placeholder="180 ml" value={size} onChange={setSize} />
        <Input label="Kategori" placeholder="Teh" value={category} onChange={setCategory} />
      </div>
      <NumberField label="Harga per dus" value={pricePerDus} onChange={(v) => setPrice(num(v))} minValue={0} step={500} formatOptions={RUPIAH} hideSteppers isRequired />
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="Isi per dus (gelas)" value={unitsPerDus} onChange={(v) => setUnits(num(v))} minValue={1} />
        <NumberField label="Stok minimum (dus)" value={minStockDus} onChange={(v) => setMin(num(v))} minValue={0} />
      </div>
      {!product ? (
        <NumberField label="Stok awal (dus)" value={initial} onChange={(v) => setInitial(num(v))} minValue={0} hint="Isi 0 jika belum ada stok." />
      ) : null}
    </FormDrawer>
  );
}

export function StockInDrawer({ isOpen, onOpenChange, productId }: { isOpen: boolean; onOpenChange: (o: boolean) => void; productId: string }) {
  const { addStockIn } = useStore();
  const { product, stock } = useLookups();
  const p = product(productId);
  const [qty, setQty] = useState<number>(NaN);
  const [note, setNote] = useState("");
  const current = stock.get(productId) ?? 0;

  return (
    <FormDrawer
      isOpen={isOpen}
      onOpenChange={(o) => { if (!o) { setQty(NaN); setNote(""); } onOpenChange(o); }}
      title="Barang masuk"
      description={p ? `${p.name} · stok sekarang ${formatDus(current)}` : undefined}
      submitLabel="Catat barang masuk"
      onSubmit={() => {
        const r = addStockIn(productId, qty, note);
        if (r.ok) toast.success(`Stok bertambah ${formatDus(qty)}`, { description: `${p?.name}: ${formatDus(current + qty)}` });
        return r;
      }}
    >
      <NumberField label="Jumlah (dus)" value={qty} onChange={(v) => setQty(num(v))} minValue={0} isRequired autoFocus />
      <Input label="Catatan" placeholder="mis. kiriman supplier" value={note} onChange={setNote} />
    </FormDrawer>
  );
}

export function AdjustDrawer({ isOpen, onOpenChange, productId }: { isOpen: boolean; onOpenChange: (o: boolean) => void; productId: string }) {
  const { adjustStock } = useStore();
  const { product, stock } = useLookups();
  const p = product(productId);
  const current = stock.get(productId) ?? 0;
  const [counted, setCounted] = useState<number>(current);
  const [note, setNote] = useState("");
  const diff = Number.isFinite(counted) ? counted - current : 0;

  return (
    <FormDrawer
      isOpen={isOpen}
      onOpenChange={(o) => { if (o) setCounted(current); onOpenChange(o); }}
      title="Hitung ulang stok"
      description="Masukkan jumlah fisik di gudang. Selisihnya dicatat."
      submitLabel="Simpan hasil hitung"
      onSubmit={() => {
        const r = adjustStock(productId, counted, note);
        if (r.ok) toast.success("Stok disesuaikan", { description: `${p?.name}: ${formatDus(counted)} (${diff > 0 ? "+" : ""}${diff})` });
        return r;
      }}
    >
      <div className="flex items-center justify-between rounded-xl bg-background-secondary-default px-3 py-2.5">
        <span className="text-body-regular text-text-secondary">Stok tercatat</span>
        <span className="text-body-semibold text-text-primary">{formatDus(current)}</span>
      </div>
      <NumberField label="Hasil hitung (dus)" value={counted} onChange={(v) => setCounted(num(v))} minValue={0} isRequired />
      {diff !== 0 ? (
        <p className={diff < 0 ? "text-body-2-medium text-text-error-primary" : "text-body-2-medium text-text-secondary"}>
          Selisih {diff > 0 ? "+" : ""}{diff} dus
        </p>
      ) : null}
      <Input label="Catatan" placeholder="mis. hitung Jumat malam" value={note} onChange={setNote} />
    </FormDrawer>
  );
}
