"use client";

import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChartColumn } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import {
  ConsumptionSummary,
  ConsumptionSummarySkeleton,
} from "@/components/analytics/ConsumptionSummary";
import { GlAccountFilter } from "@/components/analytics/GlAccountFilter";
import {
  GlAccountList,
  type AccountRow,
  type AccountSort,
} from "@/components/analytics/GlAccountList";
import {
  MonthlyChart,
  MonthlyTable,
  type MonthPoint,
} from "@/components/analytics/MonthlyChart";
import { SegmentedControl } from "@/components/analytics/SegmentedControl";
import { useHasPermission } from "@/hooks/use-permissions";
import {
  CONSUMPTION_SOURCES,
  CONSUMPTION_SOURCE_LABEL,
  CONSUMPTION_STAGES,
  CONSUMPTION_STAGE_LABEL,
  MONTH_LABELS,
  SOURCE_COLOR,
  SOURCE_KEYS,
  shownSources,
  sumMvr,
  type ConsumptionSource,
  type ConsumptionStage,
  type SourceKey,
} from "@/lib/analytics";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 6 }, (_, i) => CURRENT_YEAR - i);
const NO_MONTHS: number[] = Array(12).fill(0);

// Each source keeps its colour in every view (light and dark steps).
const SERIES_COLOURS =
  "[--series-pv:#257de0] [--series-pc:#f47230] [--series-sal:#00b894] dark:[--series-pv:#338ced] dark:[--series-pc:#e76624] dark:[--series-sal:#00a888]";

const bySource = <T,>(make: (key: SourceKey) => T) =>
  Object.fromEntries(SOURCE_KEYS.map((k) => [k, make(k)])) as Record<SourceKey, T>;

export default function AnalyticsPage() {
  const trpc = useTRPC();
  const hasAccess = useHasPermission(PERMISSIONS.DASHBOARD_READ);

  const [year, setYear] = useState(CURRENT_YEAR.toString());
  const [stage, setStage] = useState<ConsumptionStage>("approved");
  const [source, setSource] = useState<ConsumptionSource>("all");
  const [codes, setCodes] = useState<number[]>([]);
  const [sort, setSort] = useState<AccountSort>({ key: "amount", dir: "desc" });
  const [expanded, setExpanded] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  const { data, isLoading, isError, isPlaceholderData, refetch } = useQuery({
    ...trpc.analytics.glConsumption.queryOptions({ year, stage }),
    enabled: hasAccess,
    // Hold the last view while a new year or status loads.
    placeholderData: keepPreviousData,
  });

  // Accounts with spending from the chosen source, before the GL pick.
  const sourceRows = useMemo<AccountRow[]>(() => {
    const shown = new Set(shownSources(source));
    return (data?.accounts ?? [])
      .map((a) => {
        const raw = { pv: a.pv, pettyCash: a.pettyCash, salary: a.salary };
        const months = bySource((k) => (shown.has(k) ? raw[k] : NO_MONTHS));
        const totals = bySource((k) => sumMvr(months[k]));
        return {
          code: a.code,
          name: a.name,
          months,
          totals,
          counts: { pv: a.pvCount, pettyCash: a.pettyCashCount, salary: a.salaryCount },
          total: sumMvr(SOURCE_KEYS.map((k) => totals[k])),
        };
      })
      .filter((r) => SOURCE_KEYS.some((k) => r.totals[k] !== 0));
  }, [data, source]);

  const rows = useMemo(() => {
    const picked = new Set(codes);
    const kept = codes.length ? sourceRows.filter((r) => picked.has(r.code)) : sourceRows;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...kept].sort((a, b) =>
      sort.key === "code"
        ? (a.code - b.code) * dir
        : (a.total - b.total) * dir || a.code - b.code,
    );
  }, [sourceRows, codes, sort]);

  const totals = useMemo(() => {
    const bySourceTotal = bySource((k) => sumMvr(rows.map((r) => r.totals[k])));
    const largest = rows.reduce<AccountRow | null>(
      (top, r) => (!top || r.total > top.total ? r : top),
      null,
    );
    return { bySource: bySourceTotal, all: sumMvr(SOURCE_KEYS.map((k) => bySourceTotal[k])), largest };
  }, [rows]);

  const months = useMemo<MonthPoint[]>(
    () =>
      MONTH_LABELS.map((month, i) => ({
        month,
        ...bySource((k) => sumMvr(rows.map((r) => r.months[k][i]))),
      })),
    [rows],
  );

  const filterOptions = useMemo(
    () =>
      [...sourceRows]
        .sort((a, b) => a.code - b.code)
        .map((r) => ({ code: r.code, name: r.name })),
    [sourceRows],
  );

  if (!hasAccess) return <NoAccessCard />;

  const filtersActive = source !== "all" || stage !== "approved" || codes.length > 0;
  const clearFilters = () => {
    setSource("all");
    setStage("approved");
    setCodes([]);
  };
  const noSpending = !!data && data.accounts.length === 0;
  const noMatch = !!data && !noSpending && rows.length === 0;

  return (
    <div className={cn("font-poppins h-full", SERIES_COLOURS)}>
      {/* Header */}
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            Reporting
          </div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Analytics</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Budget consumption by GL account &middot; FY {year}
          </p>
        </div>

        <div className="flex items-center gap-2" suppressHydrationWarning>
          <span className="text-xs uppercase tracking-wider text-muted-foreground">
            Period
          </span>
          <Select
            value={year}
            onValueChange={(value) => {
              setYear(value);
              // Another year has other accounts; start from all of them.
              setCodes([]);
              setExpanded(null);
            }}
          >
            <SelectTrigger className="h-9 w-[110px] font-mono tabular-nums">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {YEAR_OPTIONS.map((y) => (
                <SelectItem key={y} value={y.toString()} className="font-mono tabular-nums">
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </header>

      {/* Filters: each one scopes everything below. */}
      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
        <SegmentedControl
          label="Source"
          options={CONSUMPTION_SOURCES}
          labels={CONSUMPTION_SOURCE_LABEL}
          value={source}
          onValueChange={setSource}
        />
        <SegmentedControl
          label="Status"
          options={CONSUMPTION_STAGES}
          labels={CONSUMPTION_STAGE_LABEL}
          value={stage}
          onValueChange={(value) => {
            setStage(value);
            setExpanded(null);
          }}
        />
        <div className="flex items-center gap-2">
          <span className="text-xs uppercase tracking-wider text-muted-foreground">GL</span>
          <GlAccountFilter
            accounts={filterOptions}
            value={codes}
            onValueChange={setCodes}
            disabled={!data}
          />
        </div>
        {filtersActive && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-9 items-center rounded-md px-2.5 text-xs font-medium text-muted-foreground transition hover:text-foreground lg:ml-auto"
          >
            Clear filters
          </button>
        )}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {stage === "posted"
          ? "Counts posted PVs, fully approved petty cash with a posting date, and salary."
          : "Counts approved and posted PVs, fully approved petty cash, and salary."}{" "}
        PVs that top up petty cash are left out, as that spending is counted from the petty cash records.
      </p>

      {isError && !data ? (
        <div className="mt-6 rounded-md border bg-card p-12 text-center">
          <h2 className="text-base font-semibold">The figures didn&apos;t load</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Check your connection, then try again.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-5 inline-flex h-9 items-center rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
          >
            Try again
          </button>
        </div>
      ) : (
        <div
          className={cn(
            "transition-opacity motion-reduce:transition-none",
            isPlaceholderData && "opacity-60",
          )}
          aria-busy={isPlaceholderData}
        >
          {isLoading || !data ? (
            <ConsumptionSummarySkeleton />
          ) : (
            !noSpending &&
            !noMatch && (
              <ConsumptionSummary
                year={year}
                source={source}
                totals={totals.bySource}
                total={totals.all}
                accountCount={rows.length}
                largest={totals.largest}
              />
            )
          )}

          {noSpending ? (
            <div className="mt-6 rounded-md border bg-card p-12 text-center">
              <ChartColumn className="mx-auto size-10 text-muted-foreground/60" />
              <h2 className="mt-4 text-base font-semibold">
                No {stage === "posted" ? "posted" : "approved or posted"} spending in FY {year}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {stage === "posted"
                  ? "Choose another year, or set Status to Approved & posted."
                  : "Choose another year. Spending shows here once its PVs are approved or its petty cash is fully approved."}
              </p>
            </div>
          ) : noMatch ? (
            <div className="mt-6 rounded-md border bg-card p-12 text-center">
              <h2 className="text-base font-semibold">No spending matches these filters</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Pick other accounts or another source, or clear the filters.
              </p>
              <button
                type="button"
                onClick={clearFilters}
                className="mt-5 inline-flex h-9 items-center rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <>
              {/* Monthly consumption */}
              <section className="mt-6 rounded-md border bg-card p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold">Consumption by month</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {codes.length === 0
                        ? "All accounts"
                        : codes.length === 1
                          ? `GL ${codes[0]}`
                          : `${codes.length} accounts`}{" "}
                      &middot; MVR
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    {source === "all" && <Legend />}
                    <button
                      type="button"
                      onClick={() => setAsTable((t) => !t)}
                      className="inline-flex h-8 items-center rounded-md border bg-background px-3 text-xs font-medium transition hover:bg-muted"
                    >
                      {asTable ? "Show chart" : "Show table"}
                    </button>
                  </div>
                </div>
                <div className="mt-6">
                  {isLoading || !data ? (
                    <Skeleton className="h-[280px] w-full" />
                  ) : asTable ? (
                    <MonthlyTable data={months} source={source} />
                  ) : (
                    <MonthlyChart data={months} source={source} />
                  )}
                </div>
              </section>

              {/* Accounts */}
              <section className="mt-6 rounded-md border bg-card">
                <div className="flex flex-wrap items-start justify-between gap-3 px-6 pt-5">
                  <div>
                    <h2 className="text-base font-semibold">By GL account</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {rows.length} {rows.length === 1 ? "account" : "accounts"} with spending &middot; open
                      one to see its PVs and petty cash
                    </p>
                  </div>
                  {/* Wider screens key the bars in the column headers. */}
                  {source === "all" && <Legend className="md:hidden" />}
                </div>
                <div className="mt-4">
                  {isLoading || !data ? (
                    <div className="space-y-3 px-6 pb-6">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <Skeleton key={i} className="h-10 w-full" />
                      ))}
                    </div>
                  ) : (
                    <GlAccountList
                      rows={rows}
                      grandTotal={totals.all}
                      source={source}
                      year={year}
                      stage={stage}
                      sort={sort}
                      onSortChange={setSort}
                      expanded={expanded}
                      onToggle={(code) => setExpanded((c) => (c === code ? null : code))}
                    />
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Legend({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", className)}>
      {SOURCE_KEYS.map((key) => (
        <span key={key} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: SOURCE_COLOR[key] }} />
          {CONSUMPTION_SOURCE_LABEL[key]}
        </span>
      ))}
    </div>
  );
}
