"use client";

import { useMemo, useState } from "react";
import { RiAddLine, RiPhoneLine, RiStore2Line, RiWallet3Line } from "@remixicon/react";
import { useShell } from "@/components/app/app-shell";
import { DataTable } from "@/components/app/data-table";
import { Card, EmptyState, PageHeader, SectionTitle } from "@/components/app/ui";
import { Button } from "@/components/base/buttons/button";
import { PayDrawer } from "@/components/screens/payment-dialogs";
import { orderColumns, orderMobileRow, useOrderRows } from "@/components/screens/orders-screen";
import { formatRupiah } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";

export function StoreScreen({ id }: { id: string }) {
  const { state, recordStorePayment } = useStore();
  const { store, outstanding } = useLookups();
  const { openNewOrder } = useShell();
  const [paying, setPaying] = useState(false);
  const s = store(id);
  const orders = useMemo(() => state.orders.filter((o) => o.storeId === id), [state.orders, id]);
  const rows = useOrderRows(orders);

  if (!s) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Pelanggan" back="/pelanggan" />
        <EmptyState icon={RiStore2Line} title="Pelanggan tidak ditemukan" />
      </div>
    );
  }

  const owed = outstanding.get(id) ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={s.name} subtitle={s.area || undefined} back="/pelanggan" />

      <Card className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-body-2-regular text-text-secondary">Sisa bon</span>
            <span className="text-title-1-semibold text-text-primary tabular-nums">{formatRupiah(owed)}</span>
          </div>
          {s.phone ? (
            <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`} dir="ltr" className="flex items-center gap-1.5 rounded-full bg-background-secondary-default px-3 py-1.5 text-body-2-medium text-text-primary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring">
              <RiPhoneLine className="size-4" aria-hidden />
              {s.phone}
            </a>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button variant="secondary" leadingIcon={RiAddLine} onClick={() => openNewOrder(id)} className="h-11">Pesanan baru</Button>
          <Button leadingIcon={RiWallet3Line} onClick={() => setPaying(true)} disabled={owed === 0} className="h-11">Terima bayaran</Button>
        </div>
      </Card>

      <div className="flex flex-col">
        <SectionTitle>Riwayat pesanan</SectionTitle>
        <DataTable
          label={`Pesanan ${s.name}`}
          rows={rows}
          columns={orderColumns}
          rowKey={(r) => r.order.id}
          rowHref={(r) => `/pesanan/${r.order.id}`}
          mobile={orderMobileRow}
          defaultSort={[{ id: "date", desc: true }]}
          pageSize={10}
          empty={<EmptyState icon={RiStore2Line} title="Belum ada pesanan dari toko ini" />}
        />
      </div>

      <PayDrawer
        isOpen={paying}
        onOpenChange={setPaying}
        title="Terima bayaran bon"
        description="Dibayarkan ke nota bon terlama lebih dulu."
        remaining={owed}
        onPay={(amount) => recordStorePayment(id, amount)}
      />
    </div>
  );
}
