"use client";

import { useMemo, useState } from "react";
import { RiAddLine, RiBox3Line, RiSearchLine } from "@remixicon/react";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { EmptyState, PageHeader } from "@/components/app/ui";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { SearchField } from "@/components/base/search-field/search-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { ProductDrawer } from "@/components/screens/stock-drawers";
import { formatDus, formatNumber, formatRupiah } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import type { Product } from "@/lib/types";

interface StockRow {
  product: Product;
  stock: number;
  reserved: number;
  low: boolean;
}

const col = columnHelper<StockRow>();
const columns = col.columns([
  col.accessor((r) => r.product.name, {
    id: "name",
    header: "Produk",
    cell: (c) => (
      <span className="flex flex-col">
        <span className="text-body-medium text-text-primary">{c.row.original.product.name}</span>
        <span className="text-body-2-regular text-text-tertiary">{c.row.original.product.size}</span>
      </span>
    ),
  }),
  col.accessor((r) => r.product.category, { id: "category", header: "Kategori" }),
  col.accessor((r) => r.product.pricePerDus, { id: "price", header: "Harga/dus", cell: (c) => formatRupiah(c.getValue()), meta: { align: "end" } }),
  col.accessor("reserved", { header: "Dipesan", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor((r) => r.product.minStockDus, { id: "min", header: "Minimum", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor("stock", {
    header: "Stok (dus)",
    cell: (c) => <span className="text-body-semibold text-text-primary">{formatNumber(c.getValue())}</span>,
    meta: { align: "end" },
  }),
  col.accessor((r) => Number(r.low), {
    id: "status",
    header: "Status",
    cell: (c) => (c.row.original.low ? <Chip color="rose" variant="caption">Menipis</Chip> : <Chip color="lime" variant="caption">Aman</Chip>),
  }),
]);

export function StockScreen() {
  const { state } = useStore();
  const { stock, reserved } = useLookups();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "low">("all");
  const [adding, setAdding] = useState(false);

  const all = useMemo<StockRow[]>(
    () =>
      state.products.map((p) => {
        const s = stock.get(p.id) ?? 0;
        return { product: p, stock: s, reserved: reserved.get(p.id) ?? 0, low: s < p.minStockDus };
      }),
    [state.products, stock, reserved],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all
      .filter((r) => (filter === "low" ? r.low : true))
      .filter((r) => !q || `${r.product.name} ${r.product.size} ${r.product.category}`.toLowerCase().includes(q));
  }, [all, filter, query]);

  const lowCount = all.filter((r) => r.low).length;
  const total = all.reduce((s, r) => s + r.stock, 0);
  const noProducts = state.products.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Stok"
        subtitle={`${formatNumber(state.products.length)} produk · ${formatDus(total)}`}
        actions={<Button size="small" variant="secondary" leadingIcon={RiAddLine} onClick={() => setAdding(true)}>Produk</Button>}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchField aria-label="Cari produk" placeholder="Cari produk" value={query} onChange={setQuery} clearLabel="Hapus" icon={RiSearchLine} className="sm:max-w-xs" />
        <SegmentedControl
          aria-label="Saring stok"
          selectedKeys={new Set([filter])}
          onSelectionChange={(k) => { const v = [...k][0]; if (v) setFilter(v as "all" | "low"); }}
        >
          <SegmentedControlItem id="all">Semua</SegmentedControlItem>
          <SegmentedControlItem id="low">Menipis ({lowCount})</SegmentedControlItem>
        </SegmentedControl>
      </div>

      <DataTable
        label="Daftar stok"
        rows={rows}
        columns={columns}
        rowKey={(r) => r.product.id}
        rowHref={(r) => `/stok/${r.product.id}`}
        defaultSort={[{ id: "status", desc: true }]}
        mobile={(r) => ({
          title: <>{r.product.name} <span className="text-text-tertiary">{r.product.size}</span></>,
          subtitle: `${r.product.category} · ${formatRupiah(r.product.pricePerDus)}/dus${r.reserved ? ` · dipesan ${r.reserved}` : ""}`,
          trailing: (
            <>
              <span className="text-headline-semibold text-text-primary tabular-nums">{formatNumber(r.stock)}</span>
              {r.low ? <Chip color="rose" variant="caption">Menipis</Chip> : <span className="text-caption-1-regular text-text-tertiary">dus</span>}
            </>
          ),
        })}
        empty={
          <EmptyState
            icon={RiBox3Line}
            title={noProducts ? "Belum ada produk" : "Tidak ada yang cocok"}
            description={noProducts ? "Tambahkan produk dan stok awal dalam satuan dus." : undefined}
            action={noProducts ? <Button leadingIcon={RiAddLine} onClick={() => setAdding(true)}>Tambah produk</Button> : undefined}
          />
        }
      />

      <ProductDrawer isOpen={adding} onOpenChange={setAdding} />
    </div>
  );
}
