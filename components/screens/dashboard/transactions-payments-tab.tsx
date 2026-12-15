"use client";

import { useMemo, useState } from "react";
import { RiLineChartLine, RiSparkling2Line } from "@remixicon/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Spinner } from "@/components/base/spinner/spinner";
import {
  DEMO_FINANCE_SUMMARY,
  getDemoPaymentMethods,
  getDemoReceivablesAging,
  getDemoSalesTrend,
} from "@/lib/api/dashboard-demo";
import {
  getFinanceSummaryV2,
  getPaymentMethodsV2,
  getReceivablesAgingV2,
  getSalesTrendV2,
} from "@/lib/api/dashboard-v2";
import { useApi } from "@/lib/api/use-api";
import { formatDate, formatNumber, formatRupiahShort, toISODate } from "@/lib/format";
import { cx } from "@/utils/cx";
import {
  DashboardChartCard,
  DashboardKpiCard,
  DateRangePopover,
  formatShortSlashDate,
  RadioPopover,
  type KpiBadge,
} from "./dashboard-ui";

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Ags", "Sep", "Okt", "Nov", "Des"];
const MONTH_FULL = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];
const DONUT_COLORS = ["#1A4BA8", "#2B77F5", "#5BA4FA", "#B6D6FC"];

const AGING_LABELS: Record<string, string> = {
  "0-7": "0 - 7 Hari",
  "8-14": "8 - 14 Hari",
  "15+": "> 14 Hari",
};

function deltaBadge(pct: number | null | undefined): KpiBadge | null {
  if (pct === null || pct === undefined) return null;
  const formatted = `${Math.abs(pct).toLocaleString("id-ID", { maximumFractionDigits: 2 })}%`;
  if (pct > 0) return { text: formatted, tone: "lime", direction: "up" };
  if (pct < 0) return { text: formatted, tone: "rose", direction: "down" };
  return { text: "0%", tone: "neutral" };
}

function WrappedStoreTick({ x = 0, y = 0, payload }: { x?: number; y?: number; payload?: { value?: string } }) {
  const words = String(payload?.value ?? "").split(" ");
  const lines: string[] = [];
  for (const w of words) {
    if (lines.length === 0 || (lines[lines.length - 1] + " " + w).length > 12) {
      lines.push(w);
    } else {
      lines[lines.length - 1] += " " + w;
    }
  }
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} textAnchor="middle" fill="var(--color-text-secondary)" fontSize={10}>
        {lines.slice(0, 3).map((line, i) => (
          <tspan key={i} x={0} dy={12}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}

function defaultRange(daysBack: number) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - daysBack);
  return { startDate: toISODate(start), endDate: toISODate(end) };
}

function formatDaySlash(iso: string): string {
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  return `${Number(parts[2])}/${Number(parts[1])}`;
}

export function TransactionsPaymentsTab({ demoMode = false }: { demoMode?: boolean }) {
  const currentYear = new Date().getFullYear();
  const initial90 = useMemo(() => defaultRange(90), []);
  const initial7 = useMemo(() => defaultRange(6), []);

  // Filter states
  const [trendYear, setTrendYear] = useState<number>(currentYear);
  const [trendStoreType, setTrendStoreType] = useState<"semua" | "agen" | "toko">("semua");

  const [agingRange, setAgingRange] = useState(initial90);
  const [agingFilter, setAgingFilter] = useState<"semua" | "0-7" | "8-14" | "15+">("semua");

  const [payGroupBy, setPayGroupBy] = useState<"day" | "week">("day");
  const [payStoreType, setPayStoreType] = useState<"semua" | "agen" | "toko">("semua");
  const [payRange, setPayRange] = useState(initial7);

  // API calls (skipped when demoMode is active)
  const summaryRes = useApi(
    (s) =>
      demoMode
        ? Promise.resolve({
            data: DEMO_FINANCE_SUMMARY,
            meta: { weekStart: "2026-12-07", weekEnd: "2026-12-13", timezone: "Asia/Jakarta" },
          })
        : getFinanceSummaryV2(s),
    [demoMode],
  );
  const trendRes = useApi(
    (s) =>
      demoMode
        ? Promise.resolve({
            data: getDemoSalesTrend(trendYear, trendStoreType),
            meta: { startDate: `${trendYear}-01-01`, endDate: `${trendYear}-12-31`, storeType: trendStoreType },
          })
        : getSalesTrendV2(
            {
              startDate: `${trendYear}-01-01`,
              endDate: `${trendYear}-12-31`,
              storeType: trendStoreType,
            },
            s,
          ),
    [demoMode, trendYear, trendStoreType],
  );
  const agingRes = useApi(
    (s) =>
      demoMode
        ? Promise.resolve(getDemoReceivablesAging(agingFilter))
        : getReceivablesAgingV2(
            {
              startDate: agingRange.startDate,
              endDate: agingRange.endDate,
              ageBuckets: "0-7,8-14,15+",
              bucketFilter: agingFilter === "semua" ? undefined : agingFilter,
            },
            s,
          ),
    [demoMode, agingRange.startDate, agingRange.endDate, agingFilter],
  );
  const payRes = useApi(
    (s) =>
      demoMode
        ? Promise.resolve({
            data: getDemoPaymentMethods(payGroupBy, payStoreType),
            meta: { startDate: payRange.startDate, endDate: payRange.endDate, storeType: payStoreType, groupBy: payGroupBy },
          })
        : getPaymentMethodsV2(
            {
              startDate: payRange.startDate,
              endDate: payRange.endDate,
              storeType: payStoreType,
              groupBy: payGroupBy,
            },
            s,
          ),
    [demoMode, payRange.startDate, payRange.endDate, payStoreType, payGroupBy],
  );

  const summary = summaryRes.data?.data;

  const trendData = useMemo(
    () =>
      (trendRes.data?.data ?? []).map((item) => {
        const mIdx = Number(item.month.slice(5, 7)) - 1;
        return {
          label: MONTH_SHORT[mIdx] ?? item.month,
          fullMonth: MONTH_FULL[mIdx] ?? item.month,
          salesJuta: Number((item.salesRp / 1_000_000).toFixed(1)),
          salesRp: item.salesRp,
        };
      }),
    [trendRes.data],
  );

  const agingDonutData = useMemo(
    () =>
      (agingRes.data?.data ?? []).map((b, idx) => ({
        bucket: b.bucket,
        label: AGING_LABELS[b.bucket] ?? b.bucket,
        count: b.paymentCount,
        receivableRp: b.receivableRp,
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
      })),
    [agingRes.data],
  );

  const topStoresData = useMemo(() => agingRes.data?.topStores ?? [], [agingRes.data]);

  const payData = useMemo(
    () =>
      (payRes.data?.data ?? []).map((row, idx) => ({
        label: payGroupBy === "day" ? formatDaySlash(row.period) : `Minggu Ke-${idx + 1}`,
        fullLabel:
          payGroupBy === "day"
            ? formatDate(row.period, { day: "numeric", month: "long", year: "numeric" })
            : `Minggu Ke-${idx + 1}`,
        cashCount: row.cashCount,
        bonCount: row.bonCount,
      })),
    [payRes.data, payGroupBy],
  );

  const yearOptions = useMemo(
    () => [currentYear, currentYear - 1, currentYear - 2].map((y) => ({ value: String(y), label: `Tahun ${y}` })),
    [currentYear],
  );

  const storeTypeOptions: { value: "semua" | "agen" | "toko"; label: string }[] = [
    { value: "semua", label: "Semua" },
    { value: "agen", label: "Agen" },
    { value: "toko", label: "Toko" },
  ];

  const agingOptions: { value: "semua" | "0-7" | "8-14" | "15+"; label: string }[] = [
    { value: "semua", label: "Semua" },
    { value: "0-7", label: "0 - 7 Hari" },
    { value: "8-14", label: "8 - 14 Hari" },
    { value: "15+", label: "> 14 Hari" },
  ];

  const totalAgingCount = agingDonutData.reduce((s, d) => s + d.count, 0);

  return (
    <div className="flex flex-col gap-5">
      {/* Row 1: 2 KPI Cards (occupying left half of 4-col grid like Photo 4) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <DashboardKpiCard
          icon={RiLineChartLine}
          label="Hasil Penjualan 7 Hari Terakhir"
          value={summary ? formatRupiahShort(summary.salesThisWeekRp) : "—"}
          badge={deltaBadge(summary?.salesDeltaPct)}
        />
        <DashboardKpiCard
          icon={RiSparkling2Line}
          label="Total Bon Belum Lunas"
          value={summary ? formatRupiahShort(summary.totalReceivablesRp) : "—"}
          badge={summary ? { text: `${summary.unpaidStoreCount} toko`, tone: "amber" } : null}
        />
      </div>

      {/* Row 2: Tren Penjualan Bulanan + Umur Bon Belum Lunas / Top 5 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left: Tren Penjualan Bulanan */}
        <DashboardChartCard
          title="Tren Penjualan Bulanan"
          subtitle={`Tahun ${trendYear}`}
          controls={
            <>
              <RadioPopover
                label="Kategori Pelanggan"
                value={trendStoreType}
                onChange={setTrendStoreType}
                options={storeTypeOptions}
              />
              <RadioPopover
                label="Periode Tahun"
                icon="calendar"
                value={String(trendYear)}
                onChange={(v) => setTrendYear(Number(v))}
                options={yearOptions}
              />
            </>
          }
        >
          <div className="flex flex-col gap-2 rounded-xl bg-background-secondary-default/70 p-3">
            <div className="h-[240px] w-full">
              {trendRes.loading && !trendRes.data ? (
                <div className="flex h-full items-center justify-center"><Spinner /></div>
              ) : (
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <AreaChart data={trendData} margin={{ top: 20, right: 16, bottom: 4, left: 0 }}>
                    <defs>
                      <linearGradient id="salesTrendGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4B82E5" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#4B82E5" stopOpacity={0.03} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-button-default)" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={{ stroke: "var(--color-border-button-default)" }}
                      tick={{ fill: "var(--color-text-tertiary)", fontSize: 11 }}
                    />
                    <YAxis
                      width={32}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "var(--color-text-tertiary)", fontSize: 11 }}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const pt = payload[0].payload as (typeof trendData)[number];
                        return (
                          <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 shadow-dropdown">
                            <div className="text-body-2-semibold text-text-primary">{pt.fullMonth}</div>
                            <div className="mt-1 flex items-center justify-between gap-4 text-caption-1-regular text-text-secondary">
                              <span className="flex items-center gap-1.5">
                                <span className="size-2 rounded-full bg-[#4B82E5]" /> Penjualan
                              </span>
                              <span className="font-semibold text-text-primary tabular-nums">
                                Rp {pt.salesJuta.toLocaleString("id-ID")} jt
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="salesJuta"
                      stroke="#4B82E5"
                      strokeWidth={2.5}
                      fill="url(#salesTrendGrad)"
                      dot={{ r: 3.5, fill: "#FFFFFF", stroke: "#4B82E5", strokeWidth: 2 }}
                    >
                      <LabelList
                        dataKey="salesJuta"
                        position="top"
                        offset={8}
                        style={{ fill: "var(--color-text-secondary)", fontSize: 10 }}
                      />
                    </Area>
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="flex items-center justify-center gap-2 text-caption-1-regular text-text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3 bg-[#4B82E5]" />
                <span className="size-2 rounded-full border-2 border-[#4B82E5] bg-white" />
                Penjualan(Juta)
              </span>
            </div>
          </div>
        </DashboardChartCard>

        {/* Right: Umur Bon Belum Lunas (Donut) OR Top 5 Jumlah Bon Belum Lunas (Bar) */}
        <DashboardChartCard
          title={agingFilter === "semua" ? "Umur Bon Belum Lunas" : "Top 5 Jumlah Bon Belum Lunas"}
          subtitle={`Periode ${formatShortSlashDate(agingRange.startDate)} - ${formatShortSlashDate(agingRange.endDate)}`}
          controls={
            <>
              <DateRangePopover
                startDate={agingRange.startDate}
                endDate={agingRange.endDate}
                onApply={(startDate, endDate) => setAgingRange({ startDate, endDate })}
                presets={[
                  { label: "30 Hari", ...defaultRange(30) },
                  { label: "90 Hari", ...defaultRange(90) },
                  { label: "180 Hari", ...defaultRange(180) },
                ]}
              />
              <RadioPopover
                label="Kategori Umur"
                value={agingFilter}
                onChange={setAgingFilter}
                options={agingOptions}
              />
            </>
          }
        >
          <div className="h-[268px] w-full rounded-xl bg-background-secondary-default/70 p-3">
            {agingRes.loading && !agingRes.data ? (
              <div className="flex h-full items-center justify-center"><Spinner /></div>
            ) : agingFilter === "semua" ? (
              totalAgingCount === 0 ? (
                <div className="flex h-full items-center justify-center text-body-2-regular text-text-tertiary">
                  Tidak ada bon belum lunas pada periode ini.
                </div>
              ) : (
                <div className="flex h-full items-center justify-between gap-4">
                  <div className="h-full flex-1">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <PieChart>
                        <Pie
                          data={agingDonutData.filter((d) => d.count > 0)}
                          dataKey="count"
                          nameKey="label"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={96}
                          paddingAngle={0}
                          labelLine={false}
                          label={({ cx, cy, midAngle, innerRadius, outerRadius, value }) => {
                            const rad = Math.PI / 180;
                            const r = Number(innerRadius) + (Number(outerRadius) - Number(innerRadius)) * 0.52;
                            const x = Number(cx) + r * Math.cos(-Number(midAngle) * rad);
                            const y = Number(cy) + r * Math.sin(-Number(midAngle) * rad);
                            return (
                              <text
                                x={x}
                                y={y}
                                fill="#FFFFFF"
                                textAnchor="middle"
                                dominantBaseline="central"
                                fontSize={12}
                                fontWeight={600}
                              >
                                {value}
                              </text>
                            );
                          }}
                        >
                          {agingDonutData
                            .filter((d) => d.count > 0)
                            .map((entry) => (
                              <Cell key={entry.bucket} fill={entry.color} stroke="none" />
                            ))}
                        </Pie>
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const pt = payload[0].payload as (typeof agingDonutData)[number];
                            return (
                              <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 shadow-dropdown">
                                <div className="text-body-2-semibold text-text-primary">{pt.label}</div>
                                <div className="mt-1 flex items-center justify-between gap-4 text-caption-1-regular text-text-secondary">
                                  <span className="flex items-center gap-1.5">
                                    <span className="size-2 rounded-full" style={{ background: pt.color }} />
                                    Belum Lunas
                                  </span>
                                  <span className="font-semibold text-text-primary tabular-nums">{pt.count} bon</span>
                                </div>
                              </div>
                            );
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="flex shrink-0 flex-col gap-2 pr-2 text-caption-1-regular text-text-primary">
                    {agingDonutData.map((d) => (
                      <li key={d.bucket} className="flex items-center gap-2">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ background: d.color }} />
                        <span>{d.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            ) : topStoresData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-body-2-regular text-text-tertiary">
                Tidak ada bon belum lunas pada kategori umur ini.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={topStoresData} margin={{ top: 20, right: 12, bottom: 20, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-button-default)" />
                  <XAxis
                    dataKey="storeName"
                    tickLine={false}
                    axisLine={{ stroke: "var(--color-border-button-default)" }}
                    tick={<WrappedStoreTick />}
                    height={44}
                    interval={0}
                  />
                  <YAxis
                    width={28}
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--color-text-tertiary)", fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(59, 130, 246, 0.06)" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload as (typeof topStoresData)[number];
                      return (
                        <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 shadow-dropdown">
                          <div className="text-body-2-semibold text-text-primary">{pt.storeName}</div>
                          <div className="mt-1 flex items-center gap-3 text-caption-1-regular text-text-secondary">
                            <span>Belum Lunas</span>
                            <span className="font-semibold text-text-primary">{pt.bonCount} bon</span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="bonCount" fill="#4A90F5" radius={[4, 4, 0, 0]} maxBarSize={52}>
                    <LabelList dataKey="bonCount" position="top" style={{ fill: "var(--color-text-secondary)", fontSize: 11 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </DashboardChartCard>
      </div>

      {/* Row 3: Pembayaran Cash vs. Bon */}
      <DashboardChartCard
        title="Pembayaran Cash vs. Bon"
        subtitle={`Periode ${formatShortSlashDate(payRange.startDate)} - ${formatShortSlashDate(payRange.endDate)}`}
        controls={
          <>
            <div className="inline-flex rounded-xl border border-border-button-default bg-background-primary-default p-0.5 shadow-card">
              <button
                type="button"
                onClick={() => {
                  setPayGroupBy("day");
                  setPayRange(defaultRange(6));
                }}
                className={cx(
                  "rounded-lg px-3 py-1 text-body-2-medium transition-colors",
                  payGroupBy === "day" ? "bg-[#1D72E8] text-white" : "text-text-secondary hover:text-text-primary",
                )}
              >
                Harian
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayGroupBy("week");
                  setPayRange(defaultRange(28));
                }}
                className={cx(
                  "rounded-lg px-3 py-1 text-body-2-medium transition-colors",
                  payGroupBy === "week" ? "bg-[#1D72E8] text-white" : "text-text-secondary hover:text-text-primary",
                )}
              >
                Mingguan
              </button>
            </div>
            <RadioPopover
              label="Kategori Pelanggan"
              value={payStoreType}
              onChange={setPayStoreType}
              options={storeTypeOptions}
            />
            <DateRangePopover
              startDate={payRange.startDate}
              endDate={payRange.endDate}
              onApply={(startDate, endDate) => setPayRange({ startDate, endDate })}
              presets={[
                { label: "7 Hari", ...defaultRange(6) },
                { label: "30 Hari", ...defaultRange(29) },
                { label: "90 Hari", ...defaultRange(89) },
              ]}
            />
          </>
        }
      >
        <div className="flex flex-col gap-3 rounded-xl bg-background-secondary-default/70 p-4">
          <div className="h-[250px] w-full">
            {payRes.loading && !payRes.data ? (
              <div className="flex h-full items-center justify-center"><Spinner /></div>
            ) : payData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-body-2-regular text-text-tertiary">
                Belum ada transaksi pada periode ini.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={payData} margin={{ top: 18, right: 16, bottom: 4, left: 0 }} barGap={2}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-button-default)" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={{ stroke: "var(--color-border-button-default)" }}
                    tick={{ fill: "var(--color-text-secondary)", fontSize: 11 }}
                  />
                  <YAxis
                    width={32}
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--color-text-tertiary)", fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(59, 130, 246, 0.06)" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload as (typeof payData)[number];
                      return (
                        <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 shadow-dropdown">
                          <div className="text-body-2-semibold text-text-primary">{pt.fullLabel}</div>
                          <div className="mt-1.5 flex flex-col gap-1 text-caption-1-regular text-text-secondary">
                            <div className="flex items-center justify-between gap-4">
                              <span className="flex items-center gap-1.5">
                                <span className="size-2 rounded-xs bg-[#3B6EC6]" /> Cash
                              </span>
                              <span className="font-semibold text-text-primary tabular-nums">
                                {formatNumber(pt.cashCount)} transaksi
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4">
                              <span className="flex items-center gap-1.5">
                                <span className="size-2 rounded-xs bg-[#70B0FA]" /> Bon
                              </span>
                              <span className="font-semibold text-text-primary tabular-nums">
                                {formatNumber(pt.bonCount)} transaksi
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="cashCount" name="cashCount" fill="#3B6EC6" radius={[4, 4, 0, 0]} maxBarSize={64}>
                    <LabelList dataKey="cashCount" position="top" style={{ fill: "var(--color-text-secondary)", fontSize: 11 }} />
                  </Bar>
                  <Bar dataKey="bonCount" name="bonCount" fill="#70B0FA" radius={[4, 4, 0, 0]} maxBarSize={64}>
                    <LabelList dataKey="bonCount" position="top" style={{ fill: "var(--color-text-secondary)", fontSize: 11 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="flex items-center justify-center gap-5 text-caption-1-regular text-text-secondary">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-[#3B6EC6]" /> Cash
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-[#70B0FA]" /> Bon
            </span>
          </div>
        </div>
      </DashboardChartCard>
    </div>
  );
}
