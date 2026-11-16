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
