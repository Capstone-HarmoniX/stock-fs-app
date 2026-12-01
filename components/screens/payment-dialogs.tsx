"use client";

import { useState } from "react";
import { RiErrorWarningLine, RiTruckLine } from "@remixicon/react";
import type { Key } from "react-aria-components";
import { FormDrawer } from "@/components/app/form-drawer";
import { Button } from "@/components/base/buttons/button";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { NumberField } from "@/components/base/number-field/number-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { toast } from "@/components/base/toast/toast";
import { ApiError, toResult } from "@/lib/api/client";
import { orderDus, orderTotal } from "@/lib/domain";
import { formatDus, formatRupiah } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import type { Order, PaymentMethod, Result } from "@/lib/types";

export function DeliverDialog({ order, isOpen, onOpenChange }: { order: Order | null; isOpen: boolean; onOpenChange: (o: boolean) => void }) {
  const { deliverOrder } = useStore();
  const { store } = useLookups();
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const change = (open: boolean) => {
    if (pending) return;
    if (!open) { setMethod(null); setError(null); }
    onOpenChange(open);
  };

  if (!order) return null;
  const total = orderTotal(order);

  const confirm = async () => {
    if (pending) return;
    setPending(true);
    try {
      const r = await deliverOrder(order.id, method ?? undefined);
      if (!r.ok) { setError(r.error); return; }
      toast.success("Pesanan terkirim", {
        description: `${store(order.storeId)?.name} · stok berkurang ${formatDus(orderDus(order))} · ${method === "bon" ? "dicatat sebagai bon" : "lunas"}`,
      });
      setMethod(null);
      setError(null);
      onOpenChange(false);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onOpenChange={change} size="sm">
      <ModalHeader icon={RiTruckLine} title="Tandai terkirim?" description={`${store(order.storeId)?.name} · ${formatDus(orderDus(order))}`} closeLabel="Tutup" />
      <ModalBody>
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between rounded-xl bg-background-secondary-default px-3 py-2.5">
            <span className="text-body-regular text-text-secondary">Total tagihan</span>
            <span className="text-headline-semibold text-text-primary tabular-nums">{formatRupiah(total)}</span>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-body-medium text-text-primary">Pembayaran</span>
            <SegmentedControl
              aria-label="Metode pembayaran"
              selectedKeys={method ? new Set<Key>([method]) : new Set<Key>()}
              onSelectionChange={(k) => { const v = [...k][0]; if (v) { setMethod(v as PaymentMethod); setError(null); } }}
              className="w-full"
            >
              <SegmentedControlItem id="cash" className="flex-1">Lunas (tunai)</SegmentedControlItem>
              <SegmentedControlItem id="bon" className="flex-1">Bon</SegmentedControlItem>
            </SegmentedControl>
          </div>
          <p className="text-body-2-regular text-text-secondary">Semua barang dikirim sesuai pesanan dan stok langsung berkurang.</p>
          {error ? (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-background-tertiary-error px-3 py-2 text-body-2-medium text-text-error-primary">
              <RiErrorWarningLine className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={() => change(false)} disabled={pending}>Batal</Button>
        <Button onClick={confirm} disabled={pending}>{pending ? "Menyimpan…" : "Tandai terkirim"}</Button>
      </ModalFooter>
    </Modal>
  );
}

export function PayDrawer({
  isOpen,
  onOpenChange,
  title,
  description,
  remaining,
  onPay,
  onPaid,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  remaining: number;
  onPay: (amount: number) => Result<unknown> | Promise<unknown>;
  /** Called after a successful payment, e.g. to refetch. */
  onPaid?: () => void;
}) {
  const [amount, setAmount] = useState<number>(NaN);

  return (
    <FormDrawer
      isOpen={isOpen}
      onOpenChange={(o) => { if (o) setAmount(NaN); onOpenChange(o); }}
      title={title}
      description={description}
      submitLabel="Catat pembayaran"
      onSubmit={() =>
        toResult(async () => {
          const raw = await onPay(amount);
          // A demo onPay returns a Result; surface its error instead of succeeding.
          const asResult = raw as Result<unknown> | undefined;
          if (asResult && typeof asResult === "object" && "ok" in asResult && asResult.ok === false) {
            throw new ApiError("12", asResult.error, 0);
          }
          const left = remaining - amount;
          toast.success(left === 0 ? "Bon lunas" : "Pembayaran dicatat", {
            description: left === 0 ? formatRupiah(amount) : `${formatRupiah(amount)} diterima · sisa ${formatRupiah(left)}`,
          });
          onPaid?.();
        })
      }
    >
      <div className="flex items-center justify-between rounded-xl bg-background-secondary-default px-3 py-2.5">
        <span className="text-body-regular text-text-secondary">Sisa bon</span>
        <span className="text-headline-semibold text-text-primary tabular-nums">{formatRupiah(remaining)}</span>
      </div>
      <NumberField
        label="Jumlah dibayar"
        value={amount}
        onChange={(v) => setAmount(Number.isFinite(v) ? v : NaN)}
        minValue={0}
        maxValue={remaining}
        step={1000}
        hideSteppers
        formatOptions={{ style: "currency", currency: "IDR", maximumFractionDigits: 0 }}
        hint="Bisa dibayar sebagian atau lunas sekaligus."
        isRequired
        autoFocus
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="small" onClick={() => setAmount(remaining)}>Lunas semua</Button>
        {remaining >= 100000 ? (
          <Button type="button" variant="secondary" size="small" onClick={() => setAmount(Math.round(remaining / 2 / 1000) * 1000)}>Setengah</Button>
        ) : null}
      </div>
    </FormDrawer>
  );
}
