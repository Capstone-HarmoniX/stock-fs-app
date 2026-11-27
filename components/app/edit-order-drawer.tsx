"use client";

import { useMemo, useState } from "react";
import type { Key } from "react-aria-components";
import { RiErrorWarningLine, RiSearchLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { NumberField } from "@/components/base/number-field/number-field";
import { SearchField } from "@/components/base/search-field/search-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { toast } from "@/components/base/toast/toast";
import { formatDate, formatDus, formatRupiah, nextDeliveryDays } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import { useIsDesktop } from "@/lib/use-media";
import type { Order } from "@/lib/types";

export function EditOrderDrawer({ order, isOpen, onOpenChange }: { order: Order; isOpen: boolean; onOpenChange: (open: boolean) => void }) {
  const desktop = useIsDesktop();
  return (
    <Drawer isOpen={isOpen} onOpenChange={onOpenChange} placement={desktop ? "end" : "bottom"} size="md" className="max-h-[92dvh]">
      {({ close }) => <EditOrderForm key={`${order.id}-${isOpen}`} order={order} onDone={close} />}
    </Drawer>
  );
}

function EditOrderForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const { state, updateOrder } = useStore();
  const { stock, reserved, store } = useLookups();

  // The current delivery date may be in the past or outside the upcoming delivery days.
  const days = useMemo(() => [...new Set([order.deliveryDate, ...nextDeliveryDays(new Date(), 3)])].sort(), [order.deliveryDate]);

  const [day, setDay] = useState(order.deliveryDate);
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(order.items.map((i) => [i.productId, i.qtyDus])));
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  const lines = state.products.filter((p) => (qty[p.id] ?? 0) > 0);
  const totalDus = lines.reduce((s, p) => s + qty[p.id], 0);
  const totalRp = lines.reduce((s, p) => {
    const existing = order.items.find((i) => i.productId === p.id);
    return s + qty[p.id] * (existing?.pricePerDus ?? p.pricePerDus);
  }, 0);
  const shown = state.products.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(query.trim().toLowerCase()));

  function save() {
    const r = updateOrder(order.id, {
      deliveryDate: day,
      items: lines.map((p) => ({ productId: p.id, qtyDus: qty[p.id] })),
    });
    if (!r.ok) return setError(r.error);
    toast.success("Pesanan diperbarui", { description: `${formatDus(totalDus)} · kirim ${formatDate(day)}` });
    onDone();
  }

  return (
    <>
      <DrawerHeader title="Ubah pesanan" description={store(order.storeId)?.name} closeLabel="Tutup" />
      <DrawerBody>
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-body-medium text-text-primary">Tanggal kirim</span>
            <SegmentedControl
              aria-label="Tanggal kirim"
              selectedKeys={new Set<Key>([day])}
              onSelectionChange={(keys) => { const k = [...keys][0]; if (k) setDay(String(k)); }}
              className="w-full"
            >
              {days.map((d) => (
                <SegmentedControlItem key={d} id={d} className="flex-1">
                  {formatDate(d, { weekday: "short", day: "numeric" })}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-body-medium text-text-primary">Produk</span>
            {state.products.length > 6 ? (
              <SearchField aria-label="Cari produk" placeholder="Cari produk" value={query} onChange={setQuery} clearLabel="Hapus" size="small" icon={RiSearchLine} />
            ) : null}
            <ul className="flex flex-col divide-y divide-separator-border">
              {shown.map((p) => {
                const inOrder = order.items.find((i) => i.productId === p.id)?.qtyDus ?? 0;
                // This order's own reservation stays usable while editing it.
                const available = (stock.get(p.id) ?? 0) - (reserved.get(p.id) ?? 0) + inOrder;
                const n = qty[p.id] ?? 0;
                const over = n > available;
                return (
                  <li key={p.id} className="flex items-center gap-3 py-2.5">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-body-medium text-text-primary">{p.name}</span>
                      <span className={over ? "text-body-2-medium text-text-error-primary" : "text-body-2-regular text-text-secondary"}>
                        {over ? `Melebihi stok tersedia (${available} dus)` : `Tersedia ${formatDus(Math.max(0, available))} · ${formatRupiah(p.pricePerDus)}`}
                      </span>
                    </div>
                    <NumberField
                      aria-label={`Jumlah dus ${p.name}`}
                      minValue={0}
                      step={1}
                      value={n}
                      onChange={(v) => { setQty((q) => ({ ...q, [p.id]: Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0 })); setError(null); }}
                      className="w-32 shrink-0"
                      size="small"
                    />
                  </li>
                );
              })}
            </ul>
          </div>

          {error ? (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-background-tertiary-error px-3 py-2 text-body-2-medium text-text-error-primary">
              <RiErrorWarningLine className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}
        </div>
      </DrawerBody>
      <DrawerFooter className="flex-col items-stretch gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-1 items-baseline justify-between gap-2 sm:flex-col sm:items-start sm:gap-0">
          <span className="text-body-2-regular text-text-secondary">{formatDus(totalDus)}</span>
          <span className="text-headline-semibold text-text-primary tabular-nums">{formatRupiah(totalRp)}</span>
        </div>
        <Button onClick={save} disabled={lines.length === 0} className="h-11">
          Simpan perubahan
        </Button>
      </DrawerFooter>
    </>
  );
}
