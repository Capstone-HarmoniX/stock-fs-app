"use client";

import { useState } from "react";
import { FormDrawer } from "@/components/app/form-drawer";
import { Input } from "@/components/base/input/input";
import { NumberField } from "@/components/base/number-field/number-field";
import { toast } from "@/components/base/toast/toast";
import { toResult } from "@/lib/api/client";
import {
  createProduct,
  stockAdjust,
  stockIn,
  stockOut,
  updateProduct,
  type ApiProductDetail,
} from "@/lib/api/products";
import { formatDus } from "@/lib/format";

const RUPIAH = { style: "currency", currency: "IDR", maximumFractionDigits: 0 } as const;
const num = (v: number) => (Number.isFinite(v) ? v : NaN);

export function ProductDrawer({
  isOpen,
  onOpenChange,
  product,
  onSaved,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
  product?: ApiProductDetail;
  onSaved?: () => void;
}) {
  // A fresh form on every open, without remounting on close (keeps the exit animation).
  const [opens, setOpens] = useState(0);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setOpens((n) => n + 1);
  }
  return <FormDrawerShell key={`${product?.productId ?? "new"}-${opens}`} isOpen={isOpen} onOpenChange={onOpenChange} product={product} onSaved={onSaved} />;
}

function FormDrawerShell({
  isOpen,
  onOpenChange,
  product,
  onSaved,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
  product?: ApiProductDetail;
  onSaved?: () => void;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [category, setCategory] = useState(product?.category ?? "");
  const [pricePerDus, setPrice] = useState<number>(product?.pricePerDusRp ?? NaN);
  const [minStockDus, setMin] = useState(product?.minStockDus ?? 10);
  const [initial, setInitial] = useState<number>(0);

  return (
    <FormDrawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={product ? "Ubah produk" : "Produk baru"}
      description={product ? undefined : "Stok awal dicatat sebagai pergerakan stok pertama."}
      submitLabel={product ? "Simpan" : "Tambah produk"}
      onSubmit={() =>
        toResult(async () => {
          if (product) {
            await updateProduct(product.productId, { name, category: category.trim() || "Lainnya", pricePerDusRp: pricePerDus, minStockDus });
          } else {
            await createProduct({ name, category: category.trim() || "Lainnya", pricePerDusRp: pricePerDus, minStockDus, initialStockDus: initial });
          }
          toast.success(product ? "Produk diperbarui" : "Produk ditambahkan", { description: name });
          onSaved?.();
        })
      }
    >
      <Input label="Nama produk" placeholder="mis. Teh Gelas Melati 180 ml" value={name} onChange={setName} isRequired autoFocus={!product} />
      <Input label="Kategori" placeholder="Teh" value={category} onChange={setCategory} />
      <NumberField label="Harga per dus" value={pricePerDus} onChange={(v) => setPrice(num(v))} minValue={0} step={500} formatOptions={RUPIAH} hideSteppers isRequired />
      <NumberField label="Stok minimum (dus)" value={minStockDus} onChange={(v) => setMin(num(v))} minValue={0} />
      {!product ? (
        <NumberField label="Stok awal (dus)" value={initial} onChange={(v) => setInitial(num(v))} minValue={0} hint="Isi 0 jika belum ada stok." />
      ) : null}
    </FormDrawer>
  );
}

export function StockInDrawer({
  isOpen,
  onOpenChange,
  productId,
  productName,
  currentStock,
  onSaved,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
  productId: string;
  productName: string;
  currentStock: number;
  onSaved?: () => void;
}) {
  const [qty, setQty] = useState<number>(NaN);
  const [note, setNote] = useState("");

  return (
    <FormDrawer
      isOpen={isOpen}
      onOpenChange={(o) => { if (!o) { setQty(NaN); setNote(""); } onOpenChange(o); }}
      title="Barang masuk"
      description={`${productName} · stok sekarang ${formatDus(currentStock)}`}
      submitLabel="Catat barang masuk"
      onSubmit={() =>
        toResult(async () => {
          const r = await stockIn(productId, qty, note.trim() || undefined);
          toast.success(`Stok bertambah ${formatDus(qty)}`, { description: `${productName}: ${formatDus(r.stockDus)}` });
          onSaved?.();
        })
      }
    >
      <NumberField label="Jumlah (dus)" value={qty} onChange={(v) => setQty(num(v))} minValue={0} isRequired autoFocus />
      <Input label="Catatan" placeholder="mis. kiriman supplier" value={note} onChange={setNote} />
    </FormDrawer>
  );
}

export function StockOutDrawer({
  isOpen,
  onOpenChange,
  productId,
  productName,
  currentStock,
  onSaved,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
  productId: string;
  productName: string;
  currentStock: number;
  onSaved?: () => void;
}) {
  const [qty, setQty] = useState<number>(NaN);
  const [note, setNote] = useState("");

  return (
    <FormDrawer
      isOpen={isOpen}
      onOpenChange={(o) => { if (!o) { setQty(NaN); setNote(""); } onOpenChange(o); }}
      title="Barang keluar"
      description={`${productName} · stok sekarang ${formatDus(currentStock)}`}
      submitLabel="Catat barang keluar"
      onSubmit={() =>
        toResult(async () => {
          const r = await stockOut(productId, qty, note.trim() || undefined);
          toast.success(`Stok berkurang ${formatDus(qty)}`, { description: `${productName}: ${formatDus(r.stockDus)}` });
          onSaved?.();
        })
      }
    >
      <NumberField label="Jumlah (dus)" value={qty} onChange={(v) => setQty(num(v))} minValue={0} isRequired autoFocus />
      <Input label="Catatan" placeholder="mis. rusak / hilang" value={note} onChange={setNote} />
    </FormDrawer>
  );
}

export function AdjustDrawer({
  isOpen,
  onOpenChange,
  productId,
  productName,
  currentStock,
  onSaved,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
  productId: string;
  productName: string;
  currentStock: number;
  onSaved?: () => void;
}) {
  const [counted, setCounted] = useState<number>(currentStock);
  const [note, setNote] = useState("");
  const diff = Number.isFinite(counted) ? counted - currentStock : 0;

  return (
    <FormDrawer
      isOpen={isOpen}
      onOpenChange={(o) => { if (o) setCounted(currentStock); onOpenChange(o); }}
      title="Hitung ulang stok"
      description="Masukkan jumlah fisik di gudang. Selisihnya dicatat."
      submitLabel="Simpan hasil hitung"
      onSubmit={() =>
        toResult(async () => {
          await stockAdjust(productId, counted, note.trim() || undefined);
          toast.success("Stok disesuaikan", { description: `${productName}: ${formatDus(counted)} (${diff > 0 ? "+" : ""}${diff})` });
          onSaved?.();
        })
      }
    >
      <div className="flex items-center justify-between rounded-xl bg-background-secondary-default px-3 py-2.5">
        <span className="text-body-regular text-text-secondary">Stok tercatat</span>
        <span className="text-body-semibold text-text-primary">{formatDus(currentStock)}</span>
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
