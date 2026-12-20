"use client";

import { Skeleton } from "@/components/ui/skeleton";
import {
  CONSUMPTION_SOURCE_LABEL,
  SOURCE_COLOR,
  shownSources,
  type ConsumptionSource,
  type SourceKey,
} from "@/lib/analytics";
import { formatNumberWithCommas } from "@/utils/helpers";

const money = (value: number) => formatNumberWithCommas(value) ?? "0.00";

/**
 * The year's answer in one band: the total consumed, split by source on one
 * bar, with the account picture beside it.
 */
export function ConsumptionSummary({
  year,
  source,
  totals,
  total,
  accountCount,
  largest,
}: {
  year: string;
  source: ConsumptionSource;
  totals: Record<SourceKey, number>;
  total: number;
  accountCount: number;
  largest: { code: number; name: string; total: number } | null;
}) {
  const parts = shownSources(source).map((key) => ({
    key,
    label: CONSUMPTION_SOURCE_LABEL[key],
    value: totals[key],
    color: SOURCE_COLOR[key],
  }));
  const positive = parts.reduce((sum, p) => sum + Math.max(p.value, 0), 0);
  const share = (value: number) => (positive > 0 ? (Math.max(value, 0) / positive) * 100 : 0);

  return (
    <section className="mt-6 rounded-md border bg-card p-6 md:p-8">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-12">
        <div className="min-w-0">
          <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Consumed in FY {year}
          </div>
          <p className="mt-3 flex flex-wrap items-baseline gap-x-3 font-semibold tracking-tight">
            <span className="text-lg font-medium text-muted-foreground">MVR</span>
            <span className="text-4xl md:text-5xl">{money(total)}</span>
          </p>

          {positive > 0 && (
            <>
              <div
                className="mt-6 flex h-7 w-full gap-0.5"
                role="img"
                aria-label={parts
                  .map((p) => `${p.label}: MVR ${money(p.value)} (${share(p.value).toFixed(1)}%)`)
                  .join("; ")}
              >
                {parts
                  .filter((p) => p.value > 0)
                  .map((p) => {
                    const pct = share(p.value);
                    // Only print the share where it fits, even on a phone;
                    // padding only then, so a sliver stays true to its size.
                    const labelled = pct >= 14;
                    return (
                      <div
                        key={p.key}
                        title={`${p.label}: MVR ${money(p.value)}`}
                        className={`flex h-full min-w-0 items-center rounded text-xs font-semibold text-white ${labelled ? "px-2" : ""}`}
                        style={{ width: `${pct}%`, background: p.color }}
                      >
                        {labelled && <span className="tabular-nums">{Math.round(pct)}%</span>}
                      </div>
                    );
                  })}
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
                {parts.map((p) => (
                  <li key={p.key} className="flex items-center gap-2">
                    <span className="size-2.5 rounded-sm" style={{ background: p.color }} />
                    <span className="text-muted-foreground">{p.label}</span>
                    <span className="font-mono tabular-nums">{money(p.value)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <dl className="grid grid-cols-[auto_minmax(0,1fr)] content-start gap-x-10 gap-y-5 border-t pt-6 lg:grid-cols-1 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <div>
            <dt className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              GL accounts
            </dt>
            <dd className="mt-1.5 text-2xl font-semibold">{accountCount}</dd>
          </div>
          {largest && (
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Largest
              </dt>
              <dd className="mt-1.5">
                <div className="text-sm">
                  <span className="font-mono font-medium tabular-nums">{largest.code}</span>{" "}
                  {largest.name}
                </div>
                <div className="mt-0.5 text-sm text-muted-foreground">
                  <span className="font-mono tabular-nums">{money(largest.total)}</span>
                  {total > 0 && ` · ${((largest.total / total) * 100).toFixed(1)}% of the total`}
                </div>
              </dd>
            </div>
          )}
        </dl>
      </div>
    </section>
  );
}

export function ConsumptionSummarySkeleton() {
  return (
    <section className="mt-6 rounded-md border bg-card p-6 md:p-8">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-12">
        <div>
          <Skeleton className="h-3 w-32" />
          <Skeleton className="mt-4 h-12 w-72" />
          <Skeleton className="mt-6 h-7 w-full" />
          <Skeleton className="mt-3 h-4 w-64" />
        </div>
        <div className="space-y-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-12" />
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    </section>
  );
}
