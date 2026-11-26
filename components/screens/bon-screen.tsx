"use client";

import { useMemo, useState } from "react";
import { RiSearchLine, RiWallet3Line } from "@remixicon/react";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { Card, EmptyState, PageHeader } from "@/components/app/ui";
import { Chip } from "@/components/base/badges/chip";
import { SearchField } from "@/components/base/search-field/search-field";
import { remaining } from "@/lib/domain";
import { daysBetween, formatNumber, formatRupiah } from "@/lib/format";
import { useStore } from "@/lib/store";
import type { Store } from "@/lib/types";

interface BonRow {
  store: Store;
  outstanding: number;
  openBons: number;
  oldestDays: number;
}

function AgeChip({ days }: { days: number }) {
  return <Chip color={days > 14 ? "rose" : days > 7 ? "orange" : "neutral"} variant="caption">{days} hari</Chip>;
}

const col = columnHelper<BonRow>();
const columns = col.columns([
  col.accessor((r) => r.store.name, {
    id: "store",
    header: "Toko",
    cell: (c) => (
      <span className="flex flex-col">
        <span className="text-body-medium text-text-primary">{c.getValue()}</span>
        <span className="text-body-2-regular text-text-tertiary">{c.row.original.store.area}</span>
      </span>
    ),
  }),
  col.accessor("openBons", { header: "Nota bon", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor("oldestDays", { header: "Bon terlama", cell: (c) => <AgeChip days={c.getValue()} /> }),
  col.accessor("outstanding", { header: "Sisa bon", cell: (c) => <span className="text-body-semibold">{formatRupiah(c.getValue())}</span>, meta: { align: "end" } }),
]);

export function BonScreen() {
  const { state } = useStore();
  const [query, setQuery] = useState("");

  const all = useMemo<BonRow[]>(() => {
    const byStore = new Map<string, BonRow>();
    for (const p of state.payments) {
      const r = remaining(p);
      if (r === 0) continue;
      const store = state.stores.find((s) => s.id === p.storeId);
      if (!store) continue;
      const row = byStore.get(store.id) ?? { store, outstanding: 0, openBons: 0, oldestDays: 0 };
      row.outstanding += r;
      row.openBons += 1;
      row.oldestDays = Math.max(row.oldestDays, daysBetween(p.createdAt));
      byStore.set(store.id, row);
    }
    return [...byStore.values()];
  }, [state.payments, state.stores]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((r) => !q || r.store.name.toLowerCase().includes(q));
  }, [all, query]);

  const total = all.reduce((s, r) => s + r.outstanding, 0);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Bon" subtitle={`${all.length} toko belum lunas`} />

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

      <DataTable
        label="Bon per toko"
        rows={rows}
        columns={columns}
        rowKey={(r) => r.store.id}
        rowHref={(r) => `/toko/${r.store.id}`}
        defaultSort={[{ id: "outstanding", desc: true }]}
        mobile={(r) => ({
          title: r.store.name,
          subtitle: `${r.openBons} nota · terlama ${r.oldestDays} hari`,
          trailing: (
            <>
              <span className="text-body-semibold text-text-primary tabular-nums">{formatRupiah(r.outstanding)}</span>
              <AgeChip days={r.oldestDays} />
            </>
          ),
        })}
        empty={<EmptyState icon={RiWallet3Line} title={query ? "Tidak ada yang cocok" : "Semua bon sudah lunas"} />}
      />
    </div>
  );
}
