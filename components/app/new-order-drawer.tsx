"use client";

import { useMemo, useState } from "react";
import type { Key } from "react-aria-components";
import { RiAddLine, RiErrorWarningLine, RiSearchLine, RiStore2Line } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { ComboBox, ComboBoxItem } from "@/components/base/combobox/combobox";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { NumberField } from "@/components/base/number-field/number-field";
import { SearchField } from "@/components/base/search-field/search-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { toast } from "@/components/base/toast/toast";
import { formatDate, formatDus, formatRupiah, nextDeliveryDays } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import { useIsDesktop } from "@/lib/use-media";

export function NewOrderDrawer({
  isOpen,
  onOpenChange,
  defaultStoreId,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  defaultStoreId?: string;
}) {
  const desktop = useIsDesktop();
  return (
    <Drawer isOpen={isOpen} onOpenChange={onOpenChange} placement={desktop ? "end" : "bottom"} size="md" className="max-h-[92dvh]">
      {({ close }) => <NewOrderForm key={defaultStoreId ?? "new"} defaultStoreId={defaultStoreId} onDone={close} />}
    </Drawer>
  );
}

function NewOrderForm({ defaultStoreId, onDone }: { defaultStoreId?: string; onDone: () => void }) {
  const { state, createOrder, addStore } = useStore();
  const { stock, reserved } = useLookups();
  const days = useMemo(() => nextDeliveryDays(new Date(), 3), []);

  const [storeId, setStoreId] = useState<Key | null>(defaultStoreId ?? null);
  const [storeQuery, setStoreQuery] = useState(defaultStoreId ? state.stores.find((s) => s.id === defaultStoreId)?.name ?? "" : "");

  function pickStore(k: Key | null) {
    setStoreId(k);
    // Keep the field text and the selection the same thing: picking from the
    // list shows that store's name, typing clears the selection.
    if (k != null) setStoreQuery(state.stores.find((s) => s.id === k)?.name ?? "");
    setError(null);
  }

  function typeStore(text: string) {
    setStoreQuery(text);
    const exact = state.stores.find((s) => s.name.toLowerCase() === text.trim().toLowerCase());
    if (exact) setStoreId(exact.id);
    else if (storeId != null) setStoreId(null);
  }
  const [day, setDay] = useState(days[0]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  const lines = state.products.filter((p) => (qty[p.id] ?? 0) > 0);
  const totalDus = lines.reduce((s, p) => s + qty[p.id], 0);
  const totalRp = lines.reduce((s, p) => s + qty[p.id] * p.pricePerDus, 0);
  const shown = state.products.filter((p) => !p.archived && `${p.name} ${p.category}`.toLowerCase().includes(query.trim().toLowerCase()));
  const typedNewStore = storeQuery.trim() && !state.stores.some((s) => s.name.toLowerCase() === storeQuery.trim().toLowerCase());

  function addTypedStore() {
    const r = addStore({ name: storeQuery.trim(), area: "" });
    if (!r.ok) return setError(r.error);
    pickStore(r.value.store.id);
    toast.success("Toko ditambahkan", { description: r.value.store.name });
  }

  function save() {
    const r = createOrder({
      storeId: String(storeId ?? ""),
      deliveryDate: day,
      items: lines.map((p) => ({ productId: p.id, qtyDus: qty[p.id] })),
    });
    if (!r.ok) return setError(r.error);
    const store = state.stores.find((s) => s.id === storeId);
    toast.success("Pesanan tersimpan", { description: `${store?.name} · ${formatDus(totalDus)} · kirim ${formatDate(day)}` });
    onDone();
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
              defaultItems={state.stores.filter((s) => !s.archived)}
              selectedKey={storeId}
              onSelectionChange={pickStore}
              inputValue={storeQuery}
              onInputChange={typeStore}
              allowsCustomValue
              emptyMessage="Toko belum ada"
              menuTrigger="focus"
            >
              {(s) => (
                <ComboBoxItem id={s.id} textValue={s.name}>
                  <span className="truncate">{s.name}</span>
                </ComboBoxItem>
              )}
            </ComboBox>
            {typedNewStore && !storeId ? (
              <Button variant="secondary" size="small" leadingIcon={RiAddLine} onClick={addTypedStore} className="self-start">
                Tambah toko “{storeQuery.trim()}”
              </Button>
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
            {state.products.length > 6 ? (
              <SearchField aria-label="Cari produk" placeholder="Cari produk" value={query} onChange={setQuery} clearLabel="Hapus" size="small" icon={RiSearchLine} />
            ) : null}
            <ul className="flex flex-col divide-y divide-separator-border">
              {shown.map((p) => {
                const available = (stock.get(p.id) ?? 0) - (reserved.get(p.id) ?? 0);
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
        <Button onClick={save} disabled={lines.length === 0 || !storeId} className="h-11">
          Simpan pesanan
        </Button>
      </DrawerFooter>
    </>
  );
}
