"use client";

import React from "react";
import Link from "next/link";
import { format } from "date-fns";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNumberWithCommas } from "@/utils/helpers";
import { MONTH_NAMES, salaryMonthStarted, salaryPeriodKey } from "@/lib/salary";

export type SalaryListItem = {
  period: string;
  date: Date | string;
  ltNumber: string;
  total: number;
  lineCount: number;
};

const money = (n: number) => formatNumberWithCommas(n) ?? "0.00";

/** UTC-stored day, shown as that day wherever the browser is. */
const day = (d: Date | string, pattern: string) => {
  const x = new Date(d);
  return format(new Date(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()), pattern);
};

/** The year's months that have started but have no salary recorded. */
export function missingMonths(year: number, entries: SalaryListItem[] | undefined) {
  const recorded = new Set((entries ?? []).map((e) => e.period));
  return MONTH_NAMES.map((name, i) => ({ name, month: i + 1, period: salaryPeriodKey({ year, month: i + 1 }) })).filter(
    (m) => salaryMonthStarted({ year, month: m.month }) && !recorded.has(m.period),
  );
}

/**
 * A year of salary: what was paid, which started months are still missing,
 * and a tile per month. Missing months are dashed so gaps stand out.
 */
export function SalaryCalendar({
  year,
  entries,
  isLoading,
  canCreate,
}: {
  year: number;
  entries: SalaryListItem[] | undefined;
  isLoading: boolean;
  canCreate: boolean;
}) {
  const byPeriod = new Map((entries ?? []).map((e) => [e.period, e]));
  const started = MONTH_NAMES.filter((_, i) => salaryMonthStarted({ year, month: i + 1 })).length;
  const recorded = (entries ?? []).length;
  const total = (entries ?? []).reduce((sum, e) => sum + Math.round(e.total * 100), 0) / 100;
  const missing = missingMonths(year, entries);

  return (
    <section className="mt-6 rounded-md border bg-card">
      <header className="flex flex-col gap-3 border-b px-4 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-5">
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Paid in {year}</div>
          {isLoading ? (
            <Skeleton className="mt-1.5 h-7 w-44" />
          ) : (
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">
              <span className="mr-1.5 text-sm font-medium text-muted-foreground">MVR</span>
              {money(total)}
            </div>
          )}
        </div>
        {!isLoading && (
          <div className="text-sm sm:text-right">
            <div>
              <span className="font-semibold tabular-nums">{recorded}</span>
              <span className="text-muted-foreground">
                {" "}
                of {started} {started === 1 ? "month" : "months"} recorded
              </span>
            </div>
            {missing.length > 0 && (
              <div className="mt-0.5 text-xs text-amber-800 dark:text-amber-300">
                Missing:{" "}
                {missing.map((m, i) => (
                  <React.Fragment key={m.period}>
                    {i > 0 && ", "}
                    {canCreate ? (
                      <Link
                        href={`/salary/create?period=${m.period}`}
                        className="font-medium underline underline-offset-2 hover:no-underline"
                      >
                        {m.name.slice(0, 3)}
                      </Link>
                    ) : (
                      m.name.slice(0, 3)
                    )}
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        )}
      </header>

      <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 sm:p-5 lg:grid-cols-4 xl:grid-cols-6">
        {MONTH_NAMES.map((name, i) => {
          const month = { year, month: i + 1 };
          const period = salaryPeriodKey(month);
          return isLoading ? (
            <Skeleton key={name} className="h-[112px] rounded-md" />
          ) : (
            <MonthTile
              key={name}
              name={name}
              period={period}
              started={salaryMonthStarted(month)}
              entry={byPeriod.get(period)}
              canCreate={canCreate}
            />
          );
        })}
      </div>
    </section>
  );
}

function MonthTile({
  name,
  period,
  started,
  entry,
  canCreate,
}: {
  name: string;
  period: string;
  started: boolean;
  entry: SalaryListItem | undefined;
  canCreate: boolean;
}) {
  const short = name.slice(0, 3);

  if (entry) {
    return (
      <Link
        href={`/salary/${period}`}
        aria-label={`${name} salary: MVR ${money(entry.total)}`}
        className="flex min-h-[112px] flex-col rounded-md border bg-background p-3 transition hover:border-foreground/30 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold">{short}</span>
          <span className="text-[11px] text-muted-foreground">Paid {day(entry.date, "d MMM")}</span>
        </div>
        <div className="mt-auto pt-3">
          <div className="font-mono text-base font-semibold tabular-nums">{money(entry.total)}</div>
          <div className="truncate text-[11px] text-muted-foreground" title={`LT ${entry.ltNumber}`}>
            LT {entry.ltNumber}
          </div>
        </div>
      </Link>
    );
  }

  return (
    <div
      className={cn(
        "flex min-h-[112px] flex-col rounded-md border border-dashed p-3",
        started ? "border-foreground/25" : "border-border bg-muted/30 text-muted-foreground",
      )}
    >
      <span className="text-sm font-semibold">{short}</span>
      <span className="mt-1 text-xs text-muted-foreground">
        {started ? "Not recorded" : `Opens 1 ${short}`}
      </span>
      {started && canCreate && (
        <Link
          href={`/salary/create?period=${period}`}
          className="mt-auto inline-flex items-center gap-1 self-start rounded-md border bg-background px-2 py-1 text-xs font-medium transition hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-3.5" />
          Record salary
        </Link>
      )}
    </div>
  );
}
