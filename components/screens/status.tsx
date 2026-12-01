"use client";

import { Chip } from "@/components/base/badges/chip";
import { isLunas, remaining } from "@/lib/domain";
import { formatRupiah } from "@/lib/format";
import type { OrderStatus, Payment } from "@/lib/types";

export function OrderStatusChip({ status }: { status: OrderStatus }) {
  if (status === "delivered") return <Chip color="blue" variant="caption">Terkirim</Chip>;
  if (status === "cancelled") return <Chip color="neutral" variant="caption">Batal</Chip>;
  return <Chip color="yellow" variant="caption">Belum dikirim</Chip>;
}

export function PaymentChip({ payment }: { payment?: Payment }) {
  if (!payment) return null;
  if (isLunas(payment)) return <Chip color="lime" variant="caption">Lunas</Chip>;
  return <Chip color="rose" variant="caption">Bon {formatRupiah(remaining(payment))}</Chip>;
}

/* ---- API-backed variants (status values from the backend) ---- */

export function ApiOrderStatusChip({ status }: { status: "dipesan" | "dikirim" | "dibatalkan" }) {
  if (status === "dikirim") return <Chip color="blue" variant="caption">Terkirim</Chip>;
  if (status === "dibatalkan") return <Chip color="neutral" variant="caption">Batal</Chip>;
  return <Chip color="yellow" variant="caption">Belum dikirim</Chip>;
}

export function ApiPaymentChip({ status, remainingRp }: { status: "lunas" | "bon"; remainingRp?: number }) {
  if (status === "lunas") return <Chip color="lime" variant="caption">Lunas</Chip>;
  return <Chip color="rose" variant="caption">{remainingRp !== undefined ? `Bon ${formatRupiah(remainingRp)}` : "Bon"}</Chip>;
}
