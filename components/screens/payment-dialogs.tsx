"use client";

import { useState } from "react";
import { RiArrowGoBackLine, RiErrorWarningLine, RiTruckLine } from "@remixicon/react";
import { FormDrawer } from "@/components/app/form-drawer";
import { Button } from "@/components/base/buttons/button";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { NumberField } from "@/components/base/number-field/number-field";
import { toast } from "@/components/base/toast/toast";
import { ApiError, toResult, type Result } from "@/lib/api/client";
import { Textarea } from "@/components/base/textarea/textarea";
import { deliverOrder, reversePayment } from "@/lib/api/orders";
import { formatDus, formatRupiah } from "@/lib/format";

export function DeliverDialog({
  orderId,
  customerName,
  totalDus,
  totalRp,
  paymentMethod,
  isOpen,
  onOpenChange,
  onDelivered,
}: {
  orderId: string;
  customerName: string;
  totalDus: number;
  totalRp: number;
  /** Chosen at order time; shown as text, not picked here. */
  paymentMethod: "cash" | "bon";
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
  onDelivered?: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const change = (open: boolean) => {
    if (pending) return;
    if (!open) setError(null);
    onOpenChange(open);
  };

  const confirm = async () => {
    if (pending) return;
    setPending(true);
    try {
      await deliverOrder(orderId);
      toast.success("Pesanan terkirim", {
        description: `${customerName} · stok berkurang ${formatDus(totalDus)} · ${paymentMethod === "bon" ? "dicatat sebagai bon" : "lunas"}`,
      });
      setError(null);
      onDelivered?.();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal menandai terkirim.");
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onOpenChange={change} size="sm">
      <ModalHeader icon={RiTruckLine} title="Tandai terkirim?" description={`${customerName} · ${formatDus(totalDus)}`} closeLabel="Tutup" />
      <ModalBody>
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between rounded-xl bg-background-secondary-default px-3 py-2.5">
            <span className="text-body-regular text-text-secondary">Total tagihan</span>
            <span className="text-headline-semibold text-text-primary tabular-nums">{formatRupiah(totalRp)}</span>
          </div>
          <p className="text-body-2-regular text-text-secondary">
            Pembayaran: {paymentMethod === "bon" ? "dicatat sebagai bon" : "lunas (tunai)"}. Semua barang dikirim sesuai pesanan dan stok langsung berkurang.
          </p>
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

/** Owner-only: reverse one payment entry, or all of an order's payments. */
export function ReversePaymentDialog({
  orderId,
  paymentId,
  summary,
  isOpen,
  onOpenChange,
  onReversed,
}: {
  orderId: string;
  /** Omit to reverse every active payment on the order. */
  paymentId?: string;
  summary: string;
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
  onReversed?: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const change = (open: boolean) => {
    if (pending) return;
    if (!open) { setError(null); setReason(""); }
    onOpenChange(open);
  };

  const confirm = async () => {
    if (pending) return;
    if (reason.trim().length < 3) {
      setError("Isi alasan pembatalan (minimal 3 karakter).");
      return;
    }
    setPending(true);
    try {
      await reversePayment(orderId, reason.trim(), paymentId);
      toast.info("Pembayaran dibatalkan", { description: "Pesanan kembali menjadi bon." });
      setReason("");
      setError(null);
      onReversed?.();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal membatalkan pembayaran.");
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onOpenChange={change} size="sm">
      <ModalHeader icon={RiArrowGoBackLine} title={paymentId ? "Batalkan pembayaran ini?" : "Batalkan status lunas?"} description={summary} closeLabel="Tutup" />
      <ModalBody>
        <div className="flex flex-col gap-4">
          <p className="text-body-2-regular text-text-secondary">
            Pembayaran tidak dihapus: tetap tercatat sebagai dibatalkan, tetapi tidak dihitung lagi. Pesanan kembali menjadi bon dan bisa dibayar ulang.
          </p>
          <Textarea label="Alasan" value={reason} onChange={(v) => { setReason(v); setError(null); }} maxLength={200} rows={3} isRequired autoFocus />
          {error ? (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-background-tertiary-error px-3 py-2 text-body-2-medium text-text-error-primary">
              <RiErrorWarningLine className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={() => change(false)} disabled={pending}>Kembali</Button>
        <Button onClick={confirm} disabled={pending}>{pending ? "Menyimpan…" : "Batalkan pembayaran"}</Button>
      </ModalFooter>
    </Modal>
  );
}
