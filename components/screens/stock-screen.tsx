"use client";

import { useMemo, useState } from "react";
import { RiAddLine, RiBox3Line, RiSearchLine, RiUpload2Line } from "@remixicon/react";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { ImportDrawer } from "@/components/app/import-drawer";
import { useSession } from "@/components/app/session-guard";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/app/ui";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { SearchField } from "@/components/base/search-field/search-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { ProductDrawer } from "@/components/screens/stock-drawers";
import { listProducts, type ApiProduct, type StockStatus } from "@/lib/api/products";
import { useApi } from "@/lib/api/use-api";
import { formatDus, formatNumber, formatRupiah } from "@/lib/format";

function StatusChip({ status }: { status: StockStatus }) {
  if (status === "habis") return <Chip color="rose" variant="caption">Habis</Chip>;
  if (status === "menipis") return <Chip color="orange" variant="caption">Menipis</Chip>;
  return <Chip color="lime" variant="caption">Aman</Chip>;
}

const col = columnHelper<ApiProduct>();
const columns = col.columns([
  col.accessor("name", { id: "name", header: "Produk", cell: (c) => <span className="text-body-medium text-text-primary">{c.getValue()}</span> }),
  col.accessor("category", { id: "category", header: "Kategori" }),
  col.accessor("pricePerDusRp", { id: "price", header: "Harga/dus", cell: (c) => formatRupiah(c.getValue()), meta: { align: "end" } }),
  col.accessor("reservedDus", { id: "reserved", header: "Dipesan", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor("minStockDus", { id: "min", header: "Minimum", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor("stockDus", {
    id: "stock",
    header: "Stok (dus)",
    cell: (c) => <span className="text-body-semibold text-text-primary">{formatNumber(c.getValue())}</span>,
    meta: { align: "end" },
  }),
  col.accessor("stockStatus", { id: "status", header: "Status", cell: (c) => <StatusChip status={c.getValue()} /> }),
]);

export function StockScreen() {
  const isOwner = useSession().user.role === "owner";
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "menipis" | "habis" | "arsip">("all");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);

  // Fetch everything once (active + archived), then split client-side (INTEGRATION.md §9.2).
  const { data, loading, error, refresh } = useApi((signal) => listProducts({}, signal), []);
  const all = useMemo(() => data?.items ?? [], [data]);
  const active = useMemo(() => all.filter((p) => !p.archived), [all]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = filter === "arsip" ? all.filter((p) => p.archived) : active;
    return base
      .filter((p) => (filter === "menipis" || filter === "habis" ? p.stockStatus === filter : true))
      .filter((p) => !q || `${p.name} ${p.category}`.toLowerCase().includes(q));
  }, [all, active, filter, query]);

  const lowCount = active.filter((p) => p.stockStatus === "menipis").length;
  const emptyCount = active.filter((p) => p.stockStatus === "habis").length;
  const archivedCount = all.length - active.length;
  const total = active.reduce((s, p) => s + p.stockDus, 0);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Stok"
        subtitle={`${formatNumber(active.length)} produk · ${formatDus(total)}`}
        actions={
          <>
            {isOwner ? (
              <Button size="small" variant="secondary" leadingIcon={RiUpload2Line} onClick={() => setImporting(true)}>Unggah</Button>
            ) : null}
            <Button size="small" variant="secondary" leadingIcon={RiAddLine} onClick={() => setAdding(true)}>Produk</Button>
          </>
        }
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

      {error ? (
        <EmptyState icon={RiBox3Line} title="Gagal memuat stok" description={error} action={<Button onClick={refresh}>Coba lagi</Button>} />
      ) : loading && !data ? (
        <ListSkeleton />
      ) : (
        <DataTable
          label="Daftar stok"
          rows={rows}
          columns={columns}
          rowKey={(p) => p.productId}
          rowHref={(p) => `/stok/${p.productId}`}
          defaultSort={[{ id: "status", desc: true }]}
          mobile={(p) => ({
            title: p.name,
            subtitle: `${p.category} · ${formatRupiah(p.pricePerDusRp)}/dus${p.reservedDus ? ` · dipesan ${p.reservedDus}` : ""}`,
            trailing: (
              <>
                <span className="text-headline-semibold text-text-primary tabular-nums">{formatNumber(p.stockDus)}</span>
                <StatusChip status={p.stockStatus} />
              </>
            ),
          })}
          empty={
            <EmptyState
              icon={RiBox3Line}
              title={all.length === 0 ? "Belum ada produk" : filter === "arsip" ? "Tidak ada produk diarsipkan" : "Tidak ada yang cocok"}
              description={all.length === 0 ? "Tambahkan produk dan stok awal dalam satuan dus." : undefined}
              action={all.length === 0 ? <Button leadingIcon={RiAddLine} onClick={() => setAdding(true)}>Tambah produk</Button> : undefined}
            />
          }
        />
      )}

      <ProductDrawer isOpen={adding} onOpenChange={setAdding} onSaved={refresh} />
      <ImportDrawer entity="products" isOpen={importing} onOpenChange={setImporting} onImported={refresh} />
    </div>
  );
}
