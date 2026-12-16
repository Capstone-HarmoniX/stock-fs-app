"use client";

import { useMemo, useState } from "react";
import { RiAddLine, RiContactsBook2Line, RiSearchLine, RiUpload2Line } from "@remixicon/react";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/app/ui";
import { FormDrawer } from "@/components/app/form-drawer";
import { ImportDrawer } from "@/components/app/import-drawer";
import { useSession } from "@/components/app/session-guard";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { SearchField } from "@/components/base/search-field/search-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Textarea } from "@/components/base/textarea/textarea";
import { toast } from "@/components/base/toast/toast";
import { toResult } from "@/lib/api/client";
import { createStore, listStores, updateStore, type ApiStore, type StoreType } from "@/lib/api/stores";
import { useApi } from "@/lib/api/use-api";
import { formatNumber, formatRupiah } from "@/lib/format";

const col = columnHelper<ApiStore>();
const columns = col.columns([
  col.accessor("name", { id: "name", header: "Nama pelanggan", cell: (c) => <span className="text-body-medium text-text-primary">{c.getValue()}</span> }),
  col.accessor("type", { id: "type", header: "Jenis", cell: (c) => <StoreTypeChip type={c.getValue()} /> }),
  col.accessor("area", { id: "area", header: "Area", cell: (c) => <span className="text-text-secondary">{c.getValue() || "–"}</span> }),
  col.accessor((r) => r.phone ?? "", { id: "phone", header: "Telepon", cell: (c) => <span dir="ltr" className="text-text-secondary">{c.getValue() || "–"}</span> }),
  col.accessor("openBonCount", { id: "bon", header: "Nota bon", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor("outstandingRp", {
    id: "outstanding",
    header: "Sisa bon",
    cell: (c) => c.getValue() > 0
      ? <Chip color="rose" variant="caption">{formatRupiah(c.getValue())}</Chip>
      : <span className="text-text-tertiary">Lunas</span>,
    meta: { align: "end" },
  }),
]);

export function CustomersScreen() {
  const isOwner = useSession().user.role === "owner";
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"aktif" | "arsip">("aktif");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);

  const { data, loading, error, refresh } = useApi((signal) => listStores({}, signal), []);
  const all = useMemo(() => data?.items ?? [], [data]);
  const active = useMemo(() => all.filter((s) => !s.archived), [all]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = filter === "arsip" ? all.filter((s) => s.archived) : active;
    return base.filter((s) => !q || `${s.name} ${s.area} ${s.phone ?? ""}`.toLowerCase().includes(q));
  }, [all, active, filter, query]);

  const activeCount = active.length;
  const archivedCount = all.length - activeCount;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Pelanggan"
        subtitle={`${formatNumber(activeCount)} pelanggan aktif`}
        actions={
          <>
            {isOwner ? (
              <Button size="small" variant="secondary" leadingIcon={RiUpload2Line} onClick={() => setImporting(true)}>Unggah</Button>
            ) : null}
            <Button size="small" variant="secondary" leadingIcon={RiAddLine} onClick={() => setAdding(true)}>Pelanggan</Button>
          </>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchField aria-label="Cari pelanggan" placeholder="Cari pelanggan" value={query} onChange={setQuery} clearLabel="Hapus" icon={RiSearchLine} className="sm:max-w-xs" />
        <SegmentedControl
          aria-label="Saring pelanggan"
          selectedKeys={new Set([filter])}
          onSelectionChange={(k) => { const v = [...k][0]; if (v) setFilter(v as "aktif" | "arsip"); }}
        >
          <SegmentedControlItem id="aktif">Aktif ({activeCount})</SegmentedControlItem>
          <SegmentedControlItem id="arsip">Arsip ({archivedCount})</SegmentedControlItem>
        </SegmentedControl>
      </div>

      {error ? (
        <EmptyState icon={RiContactsBook2Line} title="Gagal memuat pelanggan" description={error} action={<Button onClick={refresh}>Coba lagi</Button>} />
      ) : loading && !data ? (
        <ListSkeleton />
      ) : (
        <DataTable
          label="Daftar pelanggan"
          rows={rows}
          columns={columns}
          rowKey={(r) => r.storeId}
          rowHref={(r) => `/toko/${r.storeId}`}
          defaultSort={[{ id: "name", desc: false }]}
          pageSize={20}
          mobile={(r) => ({
            title: r.name,
            subtitle: [r.type === "agen" ? "Agen" : "Toko", r.area, r.phone].filter(Boolean).join(" · ") || "Belum ada detail kontak",
            trailing: r.outstandingRp > 0
              ? <Chip color="rose" variant="caption">{formatRupiah(r.outstandingRp)}</Chip>
              : <span className="text-caption-1-regular text-text-tertiary">{formatNumber(r.openBonCount)} bon</span>,
          })}
          empty={
            <EmptyState
              icon={RiContactsBook2Line}
              title={all.length === 0 ? "Belum ada pelanggan" : filter === "arsip" ? "Tidak ada pelanggan diarsipkan" : "Tidak ada yang cocok"}
              description={all.length === 0 ? "Tambahkan pelanggan untuk mulai mencatat pesanan." : undefined}
              action={all.length === 0 ? <Button leadingIcon={RiAddLine} onClick={() => setAdding(true)}>Tambah pelanggan</Button> : undefined}
            />
          }
        />
      )}

      <CustomerDrawer isOpen={adding} onOpenChange={setAdding} onSaved={refresh} />
      <ImportDrawer entity="stores" isOpen={importing} onOpenChange={setImporting} onImported={refresh} />
    </div>
  );
}

export function StoreTypeChip({ type }: { type: StoreType }) {
  return type === "agen" ? <Chip color="blue" variant="caption">Agen</Chip> : <Chip color="neutral" variant="caption">Toko</Chip>;
}

export function CustomerDrawer({
  isOpen,
  onOpenChange,
  store,
  onSaved,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  store?: ApiStore;
  onSaved?: () => void;
}) {
  // A fresh form on every open, without remounting on close (keeps the exit animation).
  const [opens, setOpens] = useState(0);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setOpens((n) => n + 1);
  }
  return <CustomerForm key={`${store?.storeId ?? "new"}-${opens}`} isOpen={isOpen} onOpenChange={onOpenChange} store={store} onSaved={onSaved} />;
}

function CustomerForm({
  isOpen,
  onOpenChange,
  store,
  onSaved,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  store?: ApiStore;
  onSaved?: () => void;
}) {
  const [name, setName] = useState(store?.name ?? "");
  const [area, setArea] = useState(store?.area ?? "");
  const [phone, setPhone] = useState(store?.phone ?? "");
  const [notes, setNotes] = useState(store?.notes ?? "");
  const [type, setType] = useState<StoreType>(store?.type ?? "toko");

  return (
    <FormDrawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={store ? "Ubah pelanggan" : "Pelanggan baru"}
      description={store ? undefined : "Simpan data toko agar dapat dipilih saat membuat pesanan."}
      submitLabel={store ? "Simpan" : "Tambah pelanggan"}
      onSubmit={() =>
        toResult(async () => {
          const input = {
            name: name.trim(),
            area: area.trim(),
            phone: phone.trim() || null,
            notes: notes.trim() || null,
            type,
          };
          if (store) await updateStore(store.storeId, input);
          else await createStore(input);
          toast.success(store ? "Pelanggan diperbarui" : "Pelanggan ditambahkan", { description: input.name });
          onSaved?.();
        })
      }
    >
      <Input label="Nama pelanggan" placeholder="mis. Toko Madura Pak Slamet" value={name} onChange={setName} isRequired autoFocus={!store} />
      <div className="flex flex-col gap-2">
        <span className="text-body-medium text-text-primary">Jenis pelanggan</span>
        <SegmentedControl
          aria-label="Jenis pelanggan"
          selectedKeys={new Set([type])}
          onSelectionChange={(k) => { const v = [...k][0]; if (v) setType(v as StoreType); }}
          className="w-full"
        >
          <SegmentedControlItem id="toko" className="flex-1">Toko</SegmentedControlItem>
          <SegmentedControlItem id="agen" className="flex-1">Agen</SegmentedControlItem>
        </SegmentedControl>
        <span className="text-body-2-regular text-text-secondary">{type === "agen" ? "Agen boleh bayar bon (tempo)." : "Toko selalu bayar lunas (tunai)."}</span>
      </div>
      <Input label="Area" placeholder="mis. Jl. Kenanga" value={area} onChange={setArea} />
      <Input label="Nomor telepon" type="tel" placeholder="mis. 0812-0000-1101" value={phone} onChange={setPhone} inputDir="ltr" />
      <Textarea label="Catatan" placeholder="Catatan tambahan tentang pelanggan" value={notes} onChange={setNotes} rows={3} resize="none" />
    </FormDrawer>
  );
}
