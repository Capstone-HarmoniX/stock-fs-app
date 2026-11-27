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
import { stockStatus, type StockStatus } from "@/lib/domain";
import { formatDus, formatNumber, formatRupiah } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import type { Product } from "@/lib/types";

interface StockRow {
  product: Product;
  stock: number;
  reserved: number;
  status: StockStatus;
}

function StatusChip({ status }: { status: StockStatus }) {
  if (status === "habis") return <Chip color="rose" variant="caption">Habis</Chip>;
  if (status === "menipis") return <Chip color="orange" variant="caption">Menipis</Chip>;
  return <Chip color="lime" variant="caption">Aman</Chip>;
}

const col = columnHelper<StockRow>();
const columns = col.columns([
  col.accessor((r) => r.product.name, {
    id: "name",
    header: "Produk",
    cell: (c) => <span className="text-body-medium text-text-primary">{c.row.original.product.name}</span>,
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
  col.accessor((r) => r.status, {
    id: "status",
    header: "Status",
    cell: (c) => <StatusChip status={c.getValue()} />,
  }),
]);

export function StockScreen() {
  const { state } = useStore();
  const { stock, reserved } = useLookups();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "menipis" | "habis" | "arsip">("all");
  const [adding, setAdding] = useState(false);

  const all = useMemo<StockRow[]>(
    () =>
      state.products.map((p) => {
        const s = stock.get(p.id) ?? 0;
        return { product: p, stock: s, reserved: reserved.get(p.id) ?? 0, status: stockStatus(s, p.minStockDus) };
      }),
    [state.products, stock, reserved],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all
      .filter((r) => (filter === "arsip" ? !!r.product.archived : !r.product.archived))
      .filter((r) => (filter === "menipis" || filter === "habis" ? r.status === filter : true))
      .filter((r) => !q || `${r.product.name} ${r.product.category}`.toLowerCase().includes(q));
  }, [all, filter, query]);

  const active = all.filter((r) => !r.product.archived);
  const lowCount = active.filter((r) => r.status === "menipis").length;
  const emptyCount = active.filter((r) => r.status === "habis").length;
  const archivedCount = all.length - active.length;
  const total = active.reduce((s, r) => s + r.stock, 0);
  const noProducts = state.products.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Stok"
        subtitle={`${formatNumber(active.length)} produk · ${formatDus(total)}`}
        actions={<Button size="small" variant="secondary" leadingIcon={RiAddLine} onClick={() => setAdding(true)}>Produk</Button>}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchField aria-label="Cari produk" placeholder="Cari produk" value={query} onChange={setQuery} clearLabel="Hapus" icon={RiSearchLine} className="sm:max-w-xs" />
        <SegmentedControl
          aria-label="Saring stok"
          selectedKeys={new Set([filter])}
          onSelectionChange={(k) => { const v = [...k][0]; if (v) setFilter(v as "all" | "menipis" | "habis" | "arsip"); }}
        >
          <SegmentedControlItem id="all">Semua</SegmentedControlItem>
          <SegmentedControlItem id="menipis">Menipis ({lowCount})</SegmentedControlItem>
          <SegmentedControlItem id="habis">Habis ({emptyCount})</SegmentedControlItem>
          <SegmentedControlItem id="arsip">Arsip ({archivedCount})</SegmentedControlItem>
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
          title: r.product.name,
          subtitle: `${r.product.category} · ${formatRupiah(r.product.pricePerDus)}/dus${r.reserved ? ` · dipesan ${r.reserved}` : ""}`,
          trailing: (
            <>
              <span className="text-headline-semibold text-text-primary tabular-nums">{formatNumber(r.stock)}</span>
              <StatusChip status={r.status} />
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
