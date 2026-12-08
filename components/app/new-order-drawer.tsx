"use client";

import { useMemo, useState } from "react";
import type { Key } from "react-aria-components";
import { RiAddLine, RiErrorWarningLine, RiSearchLine, RiStore2Line } from "@remixicon/react";
import { ProductRowsSkeleton } from "@/components/app/ui";
import { Button } from "@/components/base/buttons/button";
import { ComboBox, ComboBoxItem } from "@/components/base/combobox/combobox";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { NumberField } from "@/components/base/number-field/number-field";
import { SearchField } from "@/components/base/search-field/search-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { toast } from "@/components/base/toast/toast";
import { ApiError } from "@/lib/api/client";
import { createOrder, type PaymentMethod } from "@/lib/api/orders";
import { listProducts } from "@/lib/api/products";
import { createStore, listStores, type StoreType } from "@/lib/api/stores";
import { useApi } from "@/lib/api/use-api";
import { formatDate, formatDus, formatRupiah, nextDeliveryDays } from "@/lib/format";
import { useIsDesktop } from "@/lib/use-media";

export function NewOrderDrawer({
  isOpen,
  onOpenChange,
  defaultStoreId,
  onSaved,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  defaultStoreId?: string;
  /** Called after an order is created, so lists can refetch. */
  onSaved?: () => void;
}) {
  const desktop = useIsDesktop();
  return (
    <Drawer isOpen={isOpen} onOpenChange={onOpenChange} placement={desktop ? "end" : "bottom"} size="md" className="max-h-[92dvh]">
      {({ close }) => <NewOrderForm key={defaultStoreId ?? "new"} defaultStoreId={defaultStoreId} onDone={close} onSaved={onSaved} />}
    </Drawer>
  );
}

function NewOrderForm({ defaultStoreId, onDone, onSaved }: { defaultStoreId?: string; onDone: () => void; onSaved?: () => void }) {
  const { data: productsData } = useApi((signal) => listProducts({ archived: false }, signal), []);
  const { data: storesData, refresh: refreshStores } = useApi((signal) => listStores({ archived: false }, signal), []);
  const products = productsData?.items ?? [];
  const stores = storesData?.items ?? [];

  const days = useMemo(() => nextDeliveryDays(new Date(), 3), []);

  const [storeId, setStoreId] = useState<Key | null>(defaultStoreId ?? null);
  const [storeQuery, setStoreQuery] = useState(defaultStoreId ? stores.find((s) => s.storeId === defaultStoreId)?.name ?? "" : "");
  const [day, setDay] = useState(days[0]);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function pickStore(k: Key | null) {
    setStoreId(k);
    // Keep the field text and the selection the same thing.
    if (k != null) setStoreQuery(stores.find((s) => s.storeId === k)?.name ?? "");
    setError(null);
  }

  function typeStore(text: string) {
    setStoreQuery(text);
    const exact = stores.find((s) => s.name.toLowerCase() === text.trim().toLowerCase());
    if (exact) setStoreId(exact.storeId);
    else if (storeId != null) setStoreId(null);
  }

  const store = stores.find((s) => s.storeId === storeId);
  const bonAllowed = store?.type === "agen";
  const payMethod = method === "bon" && !bonAllowed ? null : method;
  const lines = products.filter((p) => (qty[p.productId] ?? 0) > 0);
  const totalDus = lines.reduce((s, p) => s + qty[p.productId], 0);
  const totalRp = lines.reduce((s, p) => s + qty[p.productId] * p.pricePerDusRp, 0);
  const shown = products.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(query.trim().toLowerCase()));
  const typedNewStore = storeQuery.trim() && !stores.some((s) => s.name.toLowerCase() === storeQuery.trim().toLowerCase());

  async function addTypedStore(type: StoreType) {
    try {
      const created = await createStore({ name: storeQuery.trim(), area: "", type });
      refreshStores();
      pickStore(created.storeId);
      toast.success("Toko ditambahkan", { description: created.name });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal menambah toko.");
    }
  }

  async function save() {
    if (pending) return;
    setPending(true);
    try {
      await createOrder({
        storeId: String(storeId ?? ""),
        scheduledDeliveryDate: day,
        paymentMethod: payMethod ?? (undefined as unknown as PaymentMethod),
        items: lines.map((p) => ({ productId: p.productId, qtyDus: qty[p.productId] })),
      });
      toast.success("Pesanan tersimpan", { description: `${store?.name} · ${formatDus(totalDus)} · kirim ${formatDate(day)}` });
      onSaved?.();
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal menyimpan pesanan.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <DrawerHeader title="Pesanan baru" description="Stok baru berkurang saat pesanan dikirim." closeLabel="Tutup" />
      <DrawerBody>
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <ComboBox
              label="Toko"
              placeholder="Cari nama toko"
              leadingIcon={RiStore2Line}
              defaultItems={stores}
              selectedKey={storeId}
              onSelectionChange={pickStore}
              inputValue={storeQuery}
              onInputChange={typeStore}
              allowsCustomValue
              allowsEmptyCollection={false}
              menuTrigger="focus"
            >
              {(s) => (
                <ComboBoxItem id={s.storeId} textValue={s.name}>
                  <span className="truncate">{s.name}</span>
                </ComboBoxItem>
              )}
            </ComboBox>
            {typedNewStore && !storeId ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="small" leadingIcon={RiAddLine} onClick={() => addTypedStore("toko")}>
                  Tambah “{storeQuery.trim()}” sebagai toko
                </Button>
                <Button variant="secondary" size="small" leadingIcon={RiAddLine} onClick={() => addTypedStore("agen")}>
                  sebagai agen
                </Button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-body-medium text-text-primary">Tanggal kirim</span>
            <SegmentedControl
              aria-label="Tanggal kirim"
              selectedKeys={new Set([day])}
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
              <ProductRowsSkeleton />
            ) : (
              <ul className="flex flex-col divide-y divide-separator-border">
                {shown.map((p) => {
                  const available = p.availableDus;
                  const n = qty[p.productId] ?? 0;
                  const over = n > available;
                  return (
                    <li key={p.productId} className="flex items-center gap-3 py-2.5">
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-body-medium text-text-primary">{p.name}</span>
                        <span className={over ? "text-body-2-medium text-text-error-primary" : "text-body-2-regular text-text-secondary"}>
                          {over ? `Melebihi stok tersedia (${available} dus)` : `Tersedia ${formatDus(Math.max(0, available))} · ${formatRupiah(p.pricePerDusRp)}`}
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

          <div className="flex flex-col gap-2">
            <span className="text-body-medium text-text-primary">Pembayaran</span>
            <SegmentedControl
              aria-label="Metode pembayaran"
              selectedKeys={payMethod ? new Set<Key>([payMethod]) : new Set<Key>()}
              onSelectionChange={(keys) => { const k = [...keys][0]; if (k) { setMethod(k as PaymentMethod); setError(null); } }}
              className="w-full border border-border-button-default"
            >
              <SegmentedControlItem id="cash" className="flex-1">Lunas (tunai)</SegmentedControlItem>
              <SegmentedControlItem id="bon" isDisabled={!bonAllowed} className="flex-1">Bon</SegmentedControlItem>
            </SegmentedControl>
            {store && !bonAllowed ? (
              <span className="text-body-2-regular text-text-secondary">Bon hanya untuk agen. {store.name} adalah toko, jadi bayar lunas.</span>
            ) : null}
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
        <Button onClick={save} disabled={lines.length === 0 || !storeId || !payMethod || pending} className="h-11">
          {pending ? "Menyimpan…" : "Simpan pesanan"}
        </Button>
      </DrawerFooter>
    </>
  );
}
