"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RiAddLine, RiArchiveLine, RiArrowDownLine, RiArrowUpLine, RiBox3Line, RiDeleteBinLine, RiEditLine, RiInboxUnarchiveLine, RiScales3Line } from "@remixicon/react";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { AlertDialog, ModalTrigger } from "@/components/base/modal/modal";
import { toast } from "@/components/base/toast/toast";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { Card, EmptyState, PageHeader, SectionTitle } from "@/components/app/ui";
import { AdjustDrawer, ProductDrawer, StockInDrawer } from "@/components/screens/stock-drawers";
import { stockStatus } from "@/lib/domain";
import { formatDateTime, formatDus, formatNumber, formatRupiah } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import type { MovementType, StockMovement } from "@/lib/types";

const MOVEMENT_LABEL: Record<MovementType, string> = {
  initial: "Stok awal",
  in: "Barang masuk",
  delivery: "Dikirim",
  adjust: "Hitung ulang",
};

interface MovementRow {
  movement: StockMovement;
  label: string;
}

function QtyDelta({ qty }: { qty: number }) {
  return <span className={qty > 0 ? "text-body-semibold text-status-lime-text tabular-nums" : "text-body-semibold text-text-primary tabular-nums"}>{qty > 0 ? "+" : ""}{qty}</span>;
}

const col = columnHelper<MovementRow>();
const movementColumns = col.columns([
  col.accessor((r) => r.movement.createdAt, { id: "date", header: "Waktu", cell: (c) => formatDateTime(c.getValue()) }),
  col.accessor("label", { header: "Keterangan" }),
  col.accessor((r) => r.movement.note ?? "", { id: "note", header: "Catatan", cell: (c) => <span className="text-text-secondary">{c.getValue() || "–"}</span> }),
  col.accessor((r) => r.movement.qtyDus, { id: "qty", header: "Dus", cell: (c) => <QtyDelta qty={c.getValue()} />, meta: { align: "end" } }),
]);

export function ProductScreen({ id }: { id: string }) {
  const { state, setProductArchived, deleteProduct } = useStore();
  const { stock, reserved, product, store } = useLookups();
  const router = useRouter();
  const [sheet, setSheet] = useState<"in" | "adjust" | "edit" | null>(null);
  const p = product(id);

  if (!p) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Produk" back="/stok" />
        <EmptyState icon={RiBox3Line} title="Produk tidak ditemukan" />
      </div>
    );
  }

  const s = stock.get(id) ?? 0;
  const r = reserved.get(id) ?? 0;
  const status = stockStatus(s, p.minStockDus);
  const inOrders = state.orders.some((o) => o.items.some((i) => i.productId === id));
  const orderStore = (orderId?: string) => store(state.orders.find((o) => o.id === orderId)?.storeId ?? "")?.name;
  const history: MovementRow[] = state.movements
    .filter((m) => m.productId === id)
    .map((m) => ({
      movement: m,
      label: m.type !== "delivery"
        ? MOVEMENT_LABEL[m.type]
        : m.qtyDus > 0
          ? "Pengiriman dibatalkan"
          : `Dikirim ke ${orderStore(m.orderId) ?? "toko"}`,
    }));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={p.name}
        subtitle={p.category}
        back="/stok"
        actions={<Button size="small" variant="secondary" leadingIcon={RiEditLine} onClick={() => setSheet("edit")}>Ubah</Button>}
      />

      <Card className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-body-2-regular text-text-secondary">Stok di gudang</span>
            <span className="text-large-title-semibold text-text-primary tabular-nums">
              {formatNumber(s)} <span className="text-headline-regular text-text-secondary">dus</span>
            </span>
          </div>
          {status === "habis" ? <Chip color="rose">Habis</Chip> : status === "menipis" ? <Chip color="orange">Menipis</Chip> : <Chip color="lime">Aman</Chip>}
          {p.archived ? <Chip color="neutral">Diarsipkan</Chip> : null}
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center">
          {[
            ["Dipesan", formatDus(r)],
            ["Sisa bebas", formatDus(s - r)],
            ["Minimum", formatDus(p.minStockDus)],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-col gap-0.5 rounded-2xl bg-background-secondary-default px-2 py-2.5">
              <dt className="text-caption-1-regular text-text-secondary">{k}</dt>
              <dd className="text-body-semibold text-text-primary tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-body-2-regular text-text-secondary">Harga {formatRupiah(p.pricePerDus)} per dus</p>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button leadingIcon={RiAddLine} onClick={() => setSheet("in")} className="h-11">Barang masuk</Button>
          <Button variant="secondary" leadingIcon={RiScales3Line} onClick={() => setSheet("adjust")} className="h-11">Hitung ulang</Button>
        </div>
      </Card>

      <div className="flex justify-end gap-2">
        <ModalTrigger>
          <Button variant="ghost" size="small" leadingIcon={p.archived ? RiInboxUnarchiveLine : RiArchiveLine}>
            {p.archived ? "Aktifkan kembali" : "Arsipkan"}
          </Button>
          <AlertDialog
            variant={p.archived ? "default" : "danger"}
            title={p.archived ? "Aktifkan kembali produk?" : "Arsipkan produk?"}
            description={p.archived
              ? `${p.name} akan tampil lagi di daftar stok dan bisa dipilih saat membuat pesanan.`
              : `${p.name} disembunyikan dari daftar stok aktif dan tidak bisa dipilih untuk pesanan baru. Stok dan riwayatnya tetap tersimpan.`}
            confirmLabel={p.archived ? "Aktifkan" : "Arsipkan"}
            cancelLabel="Batal"
            onConfirm={() => {
              const res = setProductArchived(id, !p.archived);
              if (res.ok) toast.success(p.archived ? "Produk diaktifkan kembali" : "Produk diarsipkan", { description: p.name });
            }}
          />
        </ModalTrigger>
        {!inOrders ? (
          <ModalTrigger>
            <Button variant="ghost" size="small" leadingIcon={RiDeleteBinLine} className="text-text-error-primary">Hapus</Button>
            <AlertDialog
              title="Hapus produk?"
              description={`${p.name} dan seluruh riwayat stoknya akan dihapus permanen dan tidak bisa dikembalikan.`}
              confirmLabel="Hapus"
              cancelLabel="Batal"
              onConfirm={() => {
                const res = deleteProduct(id);
                if (res.ok) {
                  toast.success("Produk dihapus", { description: p.name });
                  router.push("/stok");
                } else {
                  toast.error("Produk tidak bisa dihapus", { description: res.error });
                }
              }}
            />
          </ModalTrigger>
        ) : null}
      </div>

      <div className="flex flex-col">
        <SectionTitle>Riwayat stok</SectionTitle>
        <DataTable
          label="Riwayat stok"
          rows={history}
          columns={movementColumns}
          rowKey={(r) => r.movement.id}
          rowHref={(r) => (r.movement.orderId ? `/pesanan/${r.movement.orderId}` : undefined)}
          defaultSort={[{ id: "date", desc: true }]}
          size="sm"
          empty={<EmptyState icon={RiBox3Line} title="Belum ada pergerakan stok" />}
          mobile={(r) => {
            const up = r.movement.qtyDus > 0;
            const Icon = up ? RiArrowUpLine : RiArrowDownLine;
            return {
              leading: (
                <span className={up ? "flex size-9 items-center justify-center rounded-full bg-status-lime-background" : "flex size-9 items-center justify-center rounded-full bg-status-rose-background"}>
                  <Icon className={up ? "size-4 text-status-lime-text" : "size-4 text-status-rose-text"} aria-hidden />
                </span>
              ),
              title: r.label,
              subtitle: [formatDateTime(r.movement.createdAt), r.movement.note].filter(Boolean).join(" · "),
              trailing: <QtyDelta qty={r.movement.qtyDus} />,
            };
          }}
        />
      </div>

      <StockInDrawer isOpen={sheet === "in"} onOpenChange={(o) => setSheet(o ? "in" : null)} productId={id} />
      <AdjustDrawer isOpen={sheet === "adjust"} onOpenChange={(o) => setSheet(o ? "adjust" : null)} productId={id} />
      <ProductDrawer isOpen={sheet === "edit"} onOpenChange={(o) => setSheet(o ? "edit" : null)} product={p} />
    </div>
  );
}
