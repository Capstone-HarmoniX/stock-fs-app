"use client";

import { useMemo, useState } from "react";
import type { Key } from "react-aria-components";
import { RiErrorWarningLine, RiSearchLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { NumberField } from "@/components/base/number-field/number-field";
import { SearchField } from "@/components/base/search-field/search-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Spinner } from "@/components/base/spinner/spinner";
import { toast } from "@/components/base/toast/toast";
import { ApiError } from "@/lib/api/client";
import { updateOrder, type ApiOrder } from "@/lib/api/orders";
import { listProducts, type ApiProduct } from "@/lib/api/products";
import { useApi } from "@/lib/api/use-api";
import { formatDate, formatDus, formatRupiah, nextDeliveryDays } from "@/lib/format";
import { useIsDesktop } from "@/lib/use-media";

export function EditOrderDrawer({
  order,
  isOpen,
  onOpenChange,
  onSaved,
}: {
  order: ApiOrder;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}) {
  const desktop = useIsDesktop();
  return (
    <Drawer isOpen={isOpen} onOpenChange={onOpenChange} placement={desktop ? "end" : "bottom"} size="md" className="max-h-[92dvh]">
      {({ close }) => <EditOrderForm key={`${order.orderId}-${isOpen}`} order={order} onDone={close} onSaved={onSaved} />}
    </Drawer>
  );
}

function EditOrderForm({ order, onDone, onSaved }: { order: ApiOrder; onDone: () => void; onSaved?: () => void }) {
  // Active products for new lines (INTEGRATION.md §9.2), while existing lines stay listed even if archived.
  const { data: productsData } = useApi((signal) => listProducts({ archived: false }, signal), []);
  const products = useMemo(() => productsData?.items ?? [], [productsData]);

  const initialDate = order.scheduledDeliveryDate ?? order.orderDate;
  const days = useMemo(() => [...new Set([initialDate, ...nextDeliveryDays(new Date(), 3)])].sort(), [initialDate]);

  const [day, setDay] = useState(initialDate);
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(order.items.map((i) => [i.productId, i.qtyDus])));
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const existingPrice = useMemo(() => new Map(order.items.map((i) => [i.productId, i.pricePerDusRp])), [order]);

  // Merge order lines with the product catalog: show every line already on the order
  // plus every active product, so archived lines stay editable (§9.2).
  const shown = useMemo(() => {
    const byId = new Map<string, ApiProduct>();
    for (const p of products) byId.set(p.productId, p);
    for (const i of order.items) {
      if (!byId.has(i.productId)) {
        byId.set(i.productId, {
          productId: i.productId,
          name: i.productName,
          category: "",
          categoryId: "",
          unit: "dus",
          stockDus: 0,
          reservedDus: 0,
          availableDus: 0,
          minStockDus: 0,
          pricePerDusRp: i.pricePerDusRp,
          lowStock: false,
          stockStatus: "aman",
          archived: false,
        });
      }
    }
    const q = query.trim().toLowerCase();
    return [...byId.values()].filter((p) => !q || p.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  }, [products, order.items, query]);

  const lines = shown.filter((p) => (qty[p.productId] ?? 0) > 0);
  const totalDus = lines.reduce((s, p) => s + qty[p.productId], 0);
  const totalRp = lines.reduce((s, p) => s + qty[p.productId] * (existingPrice.get(p.productId) ?? p.pricePerDusRp), 0);

  async function save() {
    if (pending) return;
    setPending(true);
    try {
      const updated = await updateOrder(order.orderId, {
        scheduledDeliveryDate: day,
        items: lines.map((p) => ({ productId: p.productId, qtyDus: qty[p.productId] })),
      });
      toast.success("Pesanan diperbarui", { description: `${formatDus(updated.totalDus)} · kirim ${formatDate(updated.scheduledDeliveryDate ?? day)}` });
      onSaved?.();
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal memperbarui pesanan.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <DrawerHeader title="Ubah pesanan" description={order.customerName} closeLabel="Tutup" />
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
            {shown.length > 6 ? (
              <SearchField aria-label="Cari produk" placeholder="Cari produk" value={query} onChange={setQuery} clearLabel="Hapus" size="small" icon={RiSearchLine} />
            ) : null}
            {!productsData ? (
              <div className="flex justify-center py-8"><Spinner /></div>
            ) : (
              <ul className="flex flex-col divide-y divide-separator-border">
                {shown.map((p) => {
                  const inOrder = order.items.find((i) => i.productId === p.productId)?.qtyDus ?? 0;
                  // This order's own reservation stays usable while editing it.
                  const available = p.availableDus + inOrder;
                  const n = qty[p.productId] ?? 0;
                  const over = n > available;
                  return (
                    <li key={p.productId} className="flex items-center gap-3 py-2.5">
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-body-medium text-text-primary">{p.name}</span>
                        <span className={over ? "text-body-2-medium text-text-error-primary" : "text-body-2-regular text-text-secondary"}>
                          {over ? `Melebihi stok tersedia (${available} dus)` : `Tersedia ${formatDus(Math.max(0, available))} · ${formatRupiah(existingPrice.get(p.productId) ?? p.pricePerDusRp)}`}
                        </span>
                      </div>
                      <NumberField
                        aria-label={`Jumlah dus ${p.name}`}
                        minValue={0}
                        step={1}
                        value={n}
                        onChange={(v) => { setQty((q) => ({ ...q, [p.productId]: Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0 })); setError(null); }}
                        className="w-32 shrink-0"
                        size="small"
                      />
                    </li>
                  );
                })}
              </ul>
            )}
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
        <Button onClick={save} disabled={lines.length === 0 || pending} className="h-11">
          {pending ? "Menyimpan…" : "Simpan perubahan"}
        </Button>
      </DrawerFooter>
    </>
  );
}
