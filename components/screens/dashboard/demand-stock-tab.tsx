"use client";

import { useMemo, useState } from "react";
import {
  RiAlertLine,
  RiArrowLeftSLine,
  RiBox3Line,
  RiLineChartLine,
  RiSparkling2Line,
} from "@remixicon/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Spinner } from "@/components/base/spinner/spinner";
import {
  DEMO_PRODUCTS,
  DEMO_STOCK_SUMMARY,
  getDemoAvailableVsPrediction,
  getDemoMonthlyDemand,
  getDemoProductRanking,
} from "@/lib/api/dashboard-demo";
import {
  getAvailableVsPredictionV2,
  getMonthlyDemandV2,
  getProductRankingV2,
  getStockSummaryV2,
  getV2Products,
} from "@/lib/api/dashboard-v2";
import { useApi } from "@/lib/api/use-api";
import { formatNumber, toISODate } from "@/lib/format";
import {
  DashboardChartCard,
  DashboardKpiCard,
  DateRangePopover,
  formatShortSlashDate,
  RadioPopover,
  SearchProductPopover,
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

function deltaBadge(pct: number | null | undefined): KpiBadge | null {
  if (pct === null || pct === undefined) return null;
  const formatted = `${Math.abs(pct).toLocaleString("id-ID", { maximumFractionDigits: 2 })}%`;
  if (pct > 0) return { text: formatted, tone: "lime", direction: "up" };
  if (pct < 0) return { text: formatted, tone: "rose", direction: "down" };
  return { text: "0%", tone: "neutral" };
}

function defaultRange(daysBack: number) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - daysBack);
  return { startDate: toISODate(start), endDate: toISODate(end) };
}

export function DemandStockTab({ demoMode = false }: { demoMode?: boolean }) {
  const initialRankRange = useMemo(() => defaultRange(90), []);
  const currentYear = new Date().getFullYear();

  // Filter states
  const [rankRange, setRankRange] = useState(initialRankRange);
  const [rankSort, setRankSort] = useState<"desc" | "asc">("desc");

  const [demandYear, setDemandYear] = useState<number>(currentYear);
  const [demandProductId, setDemandProductId] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);

  const [predProductId, setPredProductId] = useState<string | null>(null);
  const [horizonWeeks, setHorizonWeeks] = useState<"1" | "2">("1");
  const [sortBy, setSortBy] = useState<"restock_priority" | "predicted_demand">("restock_priority");

  // API calls (skipped when demoMode is active)
  const productsRes = useApi((s) => (demoMode ? Promise.resolve({ data: DEMO_PRODUCTS }) : getV2Products(s)), [demoMode]);
  const summaryRes = useApi(
    (s) =>
      demoMode
        ? Promise.resolve({
            data: DEMO_STOCK_SUMMARY,
            meta: { weekStart: "2026-12-07", weekEnd: "2026-12-13", timezone: "Asia/Jakarta" },
          })
        : getStockSummaryV2(s),
    [demoMode],
  );
  const rankingRes = useApi(
    (s) =>
      demoMode
        ? Promise.resolve({
            data: getDemoProductRanking(rankSort),
            meta: { period: "quarter", startDate: rankRange.startDate, endDate: rankRange.endDate, sort: rankSort },
          })
        : getProductRankingV2({ startDate: rankRange.startDate, endDate: rankRange.endDate, sort: rankSort, limit: 5 }, s),
    [demoMode, rankRange.startDate, rankRange.endDate, rankSort],
  );
  const monthlyRes = useApi(
    (s) =>
      demoMode
        ? Promise.resolve(getDemoMonthlyDemand(demandYear, demandProductId, selectedMonth))
        : getMonthlyDemandV2({ year: demandYear, productId: demandProductId, month: selectedMonth }, s),
    [demoMode, demandYear, demandProductId, selectedMonth],
  );
  const predRes = useApi(
    (s) =>
      demoMode
        ? Promise.resolve({
            data: getDemoAvailableVsPrediction(Number(horizonWeeks) as 1 | 2, sortBy, predProductId),
            meta: { horizonWeeks: Number(horizonWeeks), sortBy },
          })
        : getAvailableVsPredictionV2(
            {
              horizonWeeks: Number(horizonWeeks) as 1 | 2,
              sortBy,
              limit: 5,
              productId: predProductId,
            },
            s,
          ),
    [demoMode, horizonWeeks, sortBy, predProductId],
  );

  const products = productsRes.data?.data ?? [];
  const summary = summaryRes.data?.data;

  const rankingData = useMemo(
    () =>
      (rankingRes.data?.data ?? []).map((item, idx) => ({
        name: item.productName,
        soldDus: item.soldDus,
        isTop: idx === 0,
      })),
    [rankingRes.data],
  );

  const monthlyData = useMemo(
    () =>
      (monthlyRes.data?.data ?? []).map((m) => ({
        monthNum: m.month,
        label: MONTH_SHORT[m.month - 1] ?? String(m.month),
        fullMonth: MONTH_FULL[m.month - 1] ?? String(m.month),
        demandDus: m.demandDus,
      })),
    [monthlyRes.data],
  );

  const weeklyDetailData = useMemo(() => {
    const weeks = monthlyRes.data?.weeks ?? [];
    const maxVal = Math.max(0, ...weeks.map((w) => w.demandDus));
    return weeks.map((w, idx) => ({
      ...w,
      isHighlight: maxVal > 0 ? w.demandDus === maxVal : idx === 0,
    }));
  }, [monthlyRes.data]);

  const predData = useMemo(
    () =>
      (predRes.data?.data ?? []).map((item) => ({
        name: item.productName,
        stok: item.availableStockDus,
        prediksi: item.predictedDemandDus ?? 0,
      })),
    [predRes.data],
  );

  const yearOptions = useMemo(
    () => [currentYear, currentYear - 1, currentYear - 2].map((y) => ({ value: String(y), label: `Tahun ${y}` })),
    [currentYear],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Row 1: 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <DashboardKpiCard
          icon={RiLineChartLine}
          label="Total Permintaan Mingguan"
          value={summary ? `${formatNumber(summary.totalDemandWeeklyDus)} dus` : "—"}
          badge={deltaBadge(summary?.demandDeltaPct)}
        />
        <DashboardKpiCard
          icon={RiSparkling2Line}
          label="Prediksi Minggu Depan"
          value={
            summary?.predictedDemandNextWeekDus !== null && summary?.predictedDemandNextWeekDus !== undefined
              ? `${formatNumber(summary.predictedDemandNextWeekDus)} dus`
              : "—"
          }
          badge={deltaBadge(summary?.predictedDeltaPct)}
        />
        <DashboardKpiCard
          icon={RiBox3Line}
          label="Total Stok Gudang"
          value={summary ? `${formatNumber(summary.totalWarehouseStockDus)} dus` : "—"}
          badge={summary ? { text: `${summary.totalProductCount} Produk`, tone: "blue" } : null}
        />
        <DashboardKpiCard
          icon={RiAlertLine}
          label="Produk Perlu Restock"
          value={summary ? `${formatNumber(summary.productsNeedRestock)} produk` : "—"}
        />
      </div>

      {/* Row 2: Ranking Penjualan Produk + Pola Permintaan Berdasarkan Bulan */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left: Ranking Penjualan Produk */}
        <DashboardChartCard
          title="Ranking Penjualan Produk"
          subtitle={`Periode ${formatShortSlashDate(rankRange.startDate)} - ${formatShortSlashDate(rankRange.endDate)}`}
          controls={
            <>
              <DateRangePopover
                startDate={rankRange.startDate}
                endDate={rankRange.endDate}
                onApply={(startDate, endDate) => setRankRange({ startDate, endDate })}
                presets={[
                  { label: "7 Hari", ...defaultRange(7) },
                  { label: "30 Hari", ...defaultRange(30) },
                  { label: "90 Hari", ...defaultRange(90) },
                ]}
              />
              <RadioPopover
                label="Urutkan"
                value={rankSort}
                onChange={(v) => setRankSort(v)}
                options={[
                  { value: "desc", label: "Terlaris (Tertinggi)" },
                  { value: "asc", label: "Terendah" },
                ]}
              />
            </>
          }
        >
          <div className="h-[260px] w-full rounded-xl bg-background-secondary-default/70 p-3">
            {rankingRes.loading && !rankingRes.data ? (
              <div className="flex h-full items-center justify-center"><Spinner /></div>
            ) : rankingData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-body-2-regular text-text-tertiary">
                Belum ada data penjualan pada periode ini.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={rankingData} layout="vertical" margin={{ top: 8, right: 32, bottom: 4, left: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-button-default)" />
                  <XAxis
                    type="number"
                    orientation="top"
                    tickLine={false}
                    axisLine={{ stroke: "var(--color-border-button-default)" }}
                    tick={{ fill: "var(--color-text-tertiary)", fontSize: 11 }}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={96}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--color-text-secondary)", fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(59, 130, 246, 0.06)" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload as (typeof rankingData)[number];
                      return (
                        <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 shadow-dropdown">
                          <div className="text-body-2-semibold text-text-primary">{pt.name}</div>
                          <div className="mt-1 flex items-center justify-between gap-4 text-caption-1-regular text-text-secondary">
                            <span className="flex items-center gap-1.5">
                              <span className="size-2 rounded-xs" style={{ background: pt.isTop ? "#3B6EC6" : "#CBE0FF" }} />
                              Terjual
                            </span>
                            <span className="font-semibold text-text-primary tabular-nums">{formatNumber(pt.soldDus)} dus</span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="soldDus" radius={[0, 4, 4, 0]} maxBarSize={26}>
                    {rankingData.map((entry) => (
                      <Cell key={entry.name} fill={entry.isTop ? "#3B6EC6" : "#CBE0FF"} />
                    ))}
                    <LabelList
                      dataKey="soldDus"
                      position="right"
                      style={{ fill: "var(--color-text-secondary)", fontSize: 11, fontWeight: 500 }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </DashboardChartCard>

        {/* Right: Pola Permintaan Berdasarkan Bulan */}
        <DashboardChartCard
          title="Pola Permintaan Berdasarkan Bulan"
          subtitle={`Tahun ${demandYear}`}
          controls={
            <>
              <SearchProductPopover
                products={products}
                selectedProductId={demandProductId}
                onSelect={setDemandProductId}
              />
              <RadioPopover
                label="Periode Tahun"
                icon="calendar"
                value={String(demandYear)}
                onChange={(v) => setDemandYear(Number(v))}
                options={yearOptions}
              />
            </>
          }
        >
          <div className="h-[260px] w-full rounded-xl bg-background-secondary-default/70 p-3">
            {monthlyRes.loading && !monthlyRes.data ? (
              <div className="flex h-full items-center justify-center"><Spinner /></div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <AreaChart
                  data={monthlyData}
                  margin={{ top: 20, right: 16, bottom: 4, left: 0 }}
                  onClick={(state) => {
                    const idx = state?.activeTooltipIndex;
                    if (typeof idx === "number" && monthlyData[idx]) {
                      setSelectedMonth(monthlyData[idx].monthNum);
                    }
                  }}
                >
                  <defs>
                    <linearGradient id="demandAreaGrad" x1="0" y1="0" x2="0" y2="1">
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
                    width={36}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--color-text-tertiary)", fontSize: 11 }}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload as (typeof monthlyData)[number];
                      return (
                        <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 shadow-dropdown">
                          <div className="text-body-2-semibold text-text-primary">{pt.fullMonth}</div>
                          <div className="mt-1 flex items-center gap-3 text-caption-1-regular text-text-secondary">
                            <span>Permintaan</span>
                            <span className="font-semibold text-text-primary">{formatNumber(pt.demandDus)} dus</span>
                          </div>
                          <div className="mt-1 text-[11px] text-[#2563EB]">Klik untuk detail mingguan</div>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="demandDus"
                    stroke="#4B82E5"
                    strokeWidth={2.5}
                    fill="url(#demandAreaGrad)"
                    dot={{ r: 3.5, fill: "#FFFFFF", stroke: "#4B82E5", strokeWidth: 2, cursor: "pointer" }}
                    activeDot={{
                      r: 5.5,
                      fill: "#2563EB",
                      stroke: "#FFFFFF",
                      strokeWidth: 2,
                      cursor: "pointer",
                      onClick: (_e, payload) => {
                        const p = (payload as unknown as { payload?: { monthNum?: number } })?.payload;
                        if (p?.monthNum) setSelectedMonth(p.monthNum);
                      },
                    }}
                  >
                    <LabelList
                      dataKey="demandDus"
                      position="top"
                      offset={8}
                      style={{ fill: "var(--color-text-secondary)", fontSize: 10 }}
                    />
                  </Area>
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </DashboardChartCard>
      </div>

      {/* Row 3: Stok Tersedia vs. Prediksi Permintaan */}
      <DashboardChartCard
        title="Stok Tersedia vs. Prediksi Permintaan"
        subtitle="Top 5 Produk Berisiko Kekurangan Stok"
        controls={
          <>
            <SearchProductPopover
              products={products}
              selectedProductId={predProductId}
              onSelect={setPredProductId}
            />
            <RadioPopover
              label="Prediksi Untuk"
              value={horizonWeeks}
              onChange={(v) => setHorizonWeeks(v)}
              options={[
                { value: "1", label: "1 Minggu ke Depan" },
                { value: "2", label: "2 Minggu ke Depan" },
              ]}
            />
            <RadioPopover
              label="Urutkan Berdasarkan"
              value={sortBy}
              onChange={(v) => setSortBy(v)}
              options={[
                { value: "restock_priority", label: "Prioritas Restock" },
                { value: "predicted_demand", label: "Prediksi Permintaan" },
              ]}
            />
          </>
        }
      >
        <div className="flex flex-col gap-3 rounded-xl bg-background-secondary-default/70 p-4">
          <div className="h-[250px] w-full">
            {predRes.loading && !predRes.data ? (
              <div className="flex h-full items-center justify-center"><Spinner /></div>
            ) : predData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-body-2-regular text-text-tertiary">
                Tidak ada produk yang cocok.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={predData} margin={{ top: 18, right: 16, bottom: 4, left: 0 }} barGap={2}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-button-default)" />
                  <XAxis
                    dataKey="name"
                    tickLine={false}
                    axisLine={{ stroke: "var(--color-border-button-default)" }}
                    tick={{ fill: "var(--color-text-secondary)", fontSize: 11 }}
                  />
                  <YAxis
                    width={36}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--color-text-tertiary)", fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(59, 130, 246, 0.06)" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload as (typeof predData)[number];
                      return (
                        <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 shadow-dropdown">
                          <div className="text-body-2-semibold text-text-primary">{pt.name}</div>
                          <div className="mt-1.5 flex flex-col gap-1 text-caption-1-regular text-text-secondary">
                            <div className="flex items-center justify-between gap-4">
                              <span className="flex items-center gap-1.5">
                                <span className="size-2 rounded-xs bg-[#4A90F5]" /> Stok
                              </span>
                              <span className="font-semibold text-text-primary tabular-nums">{formatNumber(pt.stok)} dus</span>
                            </div>
                            <div className="flex items-center justify-between gap-4">
                              <span className="flex items-center gap-1.5">
                                <span className="size-2 rounded-xs bg-[#3B6EC6]" /> Prediksi
                              </span>
                              <span className="font-semibold text-text-primary tabular-nums">{formatNumber(pt.prediksi)} dus</span>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="stok" name="stok" fill="#4A90F5" radius={[4, 4, 0, 0]} maxBarSize={56}>
                    <LabelList dataKey="stok" position="top" style={{ fill: "var(--color-text-secondary)", fontSize: 11 }} />
                  </Bar>
                  <Bar dataKey="prediksi" name="prediksi" fill="#3B6EC6" radius={[4, 4, 0, 0]} maxBarSize={56}>
                    <LabelList dataKey="prediksi" position="top" style={{ fill: "var(--color-text-secondary)", fontSize: 11 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="flex items-center justify-center gap-5 text-caption-1-regular text-text-secondary">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-[#4A90F5]" /> Stok
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-[#3B6EC6]" /> Prediksi
            </span>
          </div>
        </div>
      </DashboardChartCard>

      {/* Modal: Detail Pola Permintaan Bulan X Tahun Y (Photo 3) */}
      {selectedMonth !== null ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]"
          onClick={() => setSelectedMonth(null)}
        >
          <div
            className="w-full max-w-4xl rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSelectedMonth(null)}
              className="mb-3 flex items-center gap-1 text-body-2-medium text-text-primary hover:text-[#2563EB]"
            >
              <RiArrowLeftSLine className="size-5" aria-hidden />
              <span>Dashboard</span>
            </button>
            <h3 className="mb-4 text-title-3-semibold text-text-primary">
              Detail Pola Permintaan Bulan {MONTH_FULL[selectedMonth - 1]} Tahun {demandYear}
            </h3>
            <div className="h-[320px] w-full rounded-2xl bg-background-secondary-default/70 p-4">
              {monthlyRes.loading ? (
                <div className="flex h-full items-center justify-center"><Spinner /></div>
              ) : (
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart data={weeklyDetailData} margin={{ top: 20, right: 16, bottom: 8, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-button-default)" />
                    <XAxis
                      dataKey="week"
                      tickLine={false}
                      axisLine={{ stroke: "var(--color-border-button-default)" }}
                      tick={{ fill: "var(--color-text-secondary)", fontSize: 12 }}
                    />
                    <YAxis
                      width={36}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "var(--color-text-tertiary)", fontSize: 11 }}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(59, 130, 246, 0.06)" }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const pt = payload[0].payload as (typeof weeklyDetailData)[number];
                        return (
                          <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 shadow-dropdown">
                            <div className="text-body-2-semibold text-text-primary">{pt.week}</div>
                            <div className="mt-1 flex items-center justify-between gap-4 text-caption-1-regular text-text-secondary">
                              <span className="flex items-center gap-1.5">
                                <span className="size-2 rounded-xs" style={{ background: pt.isHighlight ? "#3B6EC6" : "#CBE0FF" }} />
                                Permintaan
                              </span>
                              <span className="font-semibold text-text-primary tabular-nums">{formatNumber(pt.demandDus)} dus</span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="demandDus" radius={[4, 4, 0, 0]} maxBarSize={120}>
                      {weeklyDetailData.map((entry) => (
                        <Cell key={entry.week} fill={entry.isHighlight ? "#3B6EC6" : "#CBE0FF"} />
                      ))}
                      <LabelList dataKey="demandDus" position="top" style={{ fill: "var(--color-text-secondary)", fontSize: 11 }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
