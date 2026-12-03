"use client";

import { useEffect, useState } from "react";
import { RiSearchLine, RiWallet3Line } from "@remixicon/react";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { Card, EmptyState, PageHeader } from "@/components/app/ui";
import { Chip } from "@/components/base/badges/chip";
import { SearchField } from "@/components/base/search-field/search-field";
import { Spinner } from "@/components/base/spinner/spinner";
import { receivablesByStore, type ReceivableRow } from "@/lib/api/stores";
import { useApi } from "@/lib/api/use-api";
import { formatNumber, formatRupiah } from "@/lib/format";

function AgeChip({ days }: { days: number }) {
  return <Chip color={days > 14 ? "rose" : days > 7 ? "orange" : "neutral"} variant="caption">{days} hari</Chip>;
}

const col = columnHelper<ReceivableRow>();
const columns = col.columns([
  col.accessor("customerName", {
    id: "store",
    header: "Toko",
    cell: (c) => (
      <span className="flex flex-col">
        <span className="text-body-medium text-text-primary">{c.getValue()}</span>
        <span className="text-body-2-regular text-text-tertiary">{c.row.original.area}</span>
      </span>
    ),
  }),
  col.accessor("openBonCount", { header: "Nota bon", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor("oldestBonDays", { header: "Bon terlama", cell: (c) => <AgeChip days={c.getValue()} /> }),
  col.accessor("outstandingRp", { header: "Sisa bon", cell: (c) => <span className="text-body-semibold">{formatRupiah(c.getValue())}</span>, meta: { align: "end" } }),
]);

export function BonScreen() {
  const [query, setQuery] = useState("");
  // Debounce the search box so it hits ?search= without a fetch per keystroke.
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const { data, loading, error, refresh } = useApi(
    (signal) => receivablesByStore(debounced || undefined, signal),
    [debounced],
  );

  const rows = data?.items ?? [];
  const total = data?.totalBonRp ?? 0;
  const totalStores = data?.total ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Bon" subtitle={`${totalStores} toko belum lunas`} />

      <Card className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-body-2-regular text-text-secondary">Total bon belum lunas</span>
          <span className="text-title-1-semibold text-text-primary tabular-nums">{formatRupiah(total)}</span>
        </div>
        <span className="flex size-12 items-center justify-center rounded-2xl bg-status-rose-background">
          <RiWallet3Line className="size-6 text-status-rose-text" aria-hidden />
        </span>
      </Card>

      <SearchField aria-label="Cari toko" placeholder="Cari nama toko" value={query} onChange={setQuery} clearLabel="Hapus" icon={RiSearchLine} className="sm:max-w-xs" />

      {error ? (
        <EmptyState icon={RiWallet3Line} title="Gagal memuat bon" description={error} action={<button type="button" onClick={refresh} className="text-body-medium text-accent-600">Coba lagi</button>} />
      ) : loading && !data ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : (
        <DataTable
          label="Bon per toko"
          rows={rows}
          columns={columns}
          rowKey={(r) => r.storeId}
          rowHref={(r) => `/toko/${r.storeId}`}
          defaultSort={[{ id: "outstandingRp", desc: true }]}
          mobile={(r) => ({
            title: r.customerName,
            subtitle: `${r.openBonCount} nota · terlama ${r.oldestBonDays} hari`,
            trailing: (
              <>
                <span className="text-body-semibold text-text-primary tabular-nums">{formatRupiah(r.outstandingRp)}</span>
                <AgeChip days={r.oldestBonDays} />
              </>
            ),
          })}
          empty={<EmptyState icon={RiWallet3Line} title={debounced ? "Tidak ada yang cocok" : "Semua bon sudah lunas"} />}
        />
      )}
    </div>
  );
}
