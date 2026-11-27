"use client";

import { useMemo, useState } from "react";
import { RiAddLine, RiContactsBook2Line, RiSearchLine } from "@remixicon/react";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { EmptyState, PageHeader } from "@/components/app/ui";
import { FormDrawer } from "@/components/app/form-drawer";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { SearchField } from "@/components/base/search-field/search-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Textarea } from "@/components/base/textarea/textarea";
import { toast } from "@/components/base/toast/toast";
import { formatNumber, formatRupiah } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import type { Store } from "@/lib/types";

interface CustomerRow {
  store: Store;
  orders: number;
  outstanding: number;
}

const col = columnHelper<CustomerRow>();
const columns = col.columns([
  col.accessor((r) => r.store.name, {
    id: "name",
    header: "Nama pelanggan",
    cell: (c) => <span className="text-body-medium text-text-primary">{c.getValue()}</span>,
  }),
  col.accessor((r) => r.store.area, {
    id: "area",
    header: "Area",
    cell: (c) => <span className="text-text-secondary">{c.getValue() || "–"}</span>,
  }),
  col.accessor((r) => r.store.phone ?? "", {
    id: "phone",
    header: "Telepon",
    cell: (c) => <span dir="ltr" className="text-text-secondary">{c.getValue() || "–"}</span>,
  }),
  col.accessor("orders", {
    header: "Pesanan",
    cell: (c) => formatNumber(c.getValue()),
    meta: { align: "end" },
  }),
  col.accessor("outstanding", {
    header: "Sisa bon",
    cell: (c) => c.getValue() > 0
      ? <Chip color="rose" variant="caption">{formatRupiah(c.getValue())}</Chip>
      : <span className="text-text-tertiary">Lunas</span>,
    meta: { align: "end" },
  }),
]);

export function CustomersScreen() {
  const { state } = useStore();
  const { outstanding } = useLookups();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"aktif" | "arsip">("aktif");
  const [adding, setAdding] = useState(false);

  const all = useMemo<CustomerRow[]>(() => {
    const orderCount = new Map<string, number>();
    for (const order of state.orders) {
      orderCount.set(order.storeId, (orderCount.get(order.storeId) ?? 0) + 1);
    }
    return state.stores.map((store) => ({
      store,
      orders: orderCount.get(store.id) ?? 0,
      outstanding: outstanding.get(store.id) ?? 0,
    }));
  }, [state.stores, state.orders, outstanding]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all
      .filter(({ store }) => (filter === "arsip" ? !!store.archived : !store.archived))
      .filter(({ store }) => !q || `${store.name} ${store.area} ${store.phone ?? ""}`.toLowerCase().includes(q));
  }, [all, filter, query]);

  const activeCount = all.filter(({ store }) => !store.archived).length;
  const archivedCount = all.length - activeCount;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Pelanggan"
        subtitle={`${formatNumber(activeCount)} pelanggan aktif`}
        actions={<Button size="small" variant="secondary" leadingIcon={RiAddLine} onClick={() => setAdding(true)}>Pelanggan</Button>}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchField
          aria-label="Cari pelanggan"
          placeholder="Cari pelanggan"
          value={query}
          onChange={setQuery}
          clearLabel="Hapus"
          icon={RiSearchLine}
          className="sm:max-w-xs"
        />
        <SegmentedControl
          aria-label="Saring pelanggan"
          selectedKeys={new Set([filter])}
          onSelectionChange={(k) => { const v = [...k][0]; if (v) setFilter(v as "aktif" | "arsip"); }}
        >
          <SegmentedControlItem id="aktif">Aktif ({activeCount})</SegmentedControlItem>
          <SegmentedControlItem id="arsip">Arsip ({archivedCount})</SegmentedControlItem>
        </SegmentedControl>
      </div>

      <DataTable
        label="Daftar pelanggan"
        rows={rows}
        columns={columns}
        rowKey={(r) => r.store.id}
        rowHref={(r) => `/toko/${r.store.id}`}
        defaultSort={[{ id: "name", desc: false }]}
        pageSize={20}
        mobile={(r) => ({
          title: r.store.name,
          subtitle: [r.store.area, r.store.phone].filter(Boolean).join(" · ") || "Belum ada detail kontak",
          trailing: r.outstanding > 0
            ? <Chip color="rose" variant="caption">{formatRupiah(r.outstanding)}</Chip>
            : <span className="text-caption-1-regular text-text-tertiary">{formatNumber(r.orders)} pesanan</span>,
        })}
        empty={
          <EmptyState
            icon={RiContactsBook2Line}
            title={rows.length === 0 && query ? "Tidak ada yang cocok" : filter === "arsip" ? "Tidak ada pelanggan diarsipkan" : "Belum ada pelanggan"}
            description={all.length === 0 ? "Tambahkan pelanggan untuk mulai mencatat pesanan." : undefined}
            action={all.length === 0 ? <Button leadingIcon={RiAddLine} onClick={() => setAdding(true)}>Tambah pelanggan</Button> : undefined}
          />
        }
      />

      <CustomerDrawer isOpen={adding} onOpenChange={setAdding} />
    </div>
  );
}

export function CustomerDrawer({ isOpen, onOpenChange, store }: { isOpen: boolean; onOpenChange: (open: boolean) => void; store?: Store }) {
  // A fresh form on every open, without remounting on close (keeps the exit animation).
  const [opens, setOpens] = useState(0);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setOpens((n) => n + 1);
  }
  return <CustomerForm key={`${store?.id ?? "new"}-${opens}`} isOpen={isOpen} onOpenChange={onOpenChange} store={store} />;
}

function CustomerForm({ isOpen, onOpenChange, store }: { isOpen: boolean; onOpenChange: (open: boolean) => void; store?: Store }) {
  const { addStore, updateStore } = useStore();
  const [name, setName] = useState(store?.name ?? "");
  const [area, setArea] = useState(store?.area ?? "");
  const [phone, setPhone] = useState(store?.phone ?? "");
  const [notes, setNotes] = useState(store?.notes ?? "");

  return (
    <FormDrawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={store ? "Ubah pelanggan" : "Pelanggan baru"}
      description={store ? undefined : "Simpan data toko agar dapat dipilih saat membuat pesanan."}
      submitLabel={store ? "Simpan" : "Tambah pelanggan"}
      onSubmit={() => {
        const input = {
          name: name.trim(),
          area: area.trim(),
          phone: phone.trim() || undefined,
          notes: notes.trim() || undefined,
        };
        const result = store ? updateStore(store.id, input) : addStore(input);
        if (result.ok) toast.success(store ? "Pelanggan diperbarui" : "Pelanggan ditambahkan", { description: input.name });
        return result;
      }}
    >
      <Input label="Nama pelanggan" placeholder="mis. Toko Madura Pak Slamet" value={name} onChange={setName} isRequired autoFocus={!store} />
      <Input label="Area" placeholder="mis. Jl. Kenanga" value={area} onChange={setArea} />
      <Input label="Nomor telepon" type="tel" placeholder="mis. 0812-0000-1101" value={phone} onChange={setPhone} inputDir="ltr" />
      <Textarea label="Catatan" placeholder="Catatan tambahan tentang pelanggan" value={notes} onChange={setNotes} rows={3} resize="none" />
    </FormDrawer>
  );
}
