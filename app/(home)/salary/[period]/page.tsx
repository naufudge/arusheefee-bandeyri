"use client";

import React, { use } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight, Hash, SquarePen, UserRound } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Chip } from "@/components/shared/detail-card";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { SalaryPageHeader } from "@/components/salary/SalaryPageHeader";
import { SalaryNotFound } from "@/components/salary/SalaryNotFound";
import { DeleteSalaryButton } from "@/components/salary/DeleteSalaryButton";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { formatNumberWithCommas } from "@/utils/helpers";
import {
  MONTH_NAMES,
  parseSalaryPeriod,
  salaryMonthStarted,
  salaryPeriodKey,
  salaryPeriodLabel,
  shiftSalaryMonth,
} from "@/lib/salary";

const money = (n: number) => formatNumberWithCommas(n) ?? "0.00";

/** UTC-stored day, shown as that day wherever the browser is. */
const day = (d: Date | string, pattern: string) => {
  const x = new Date(d);
  return format(new Date(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()), pattern);
};

const SalaryEntryPage = ({ params }: { params: Promise<{ period: string }> }) => {
  const { period } = use(params);
  const trpc = useTRPC();
  const hasAccess = useHasPermission(PERMISSIONS.SALARY_READ);
  const canUpdate = useHasPermission(PERMISSIONS.SALARY_UPDATE);
  const canDelete = useHasPermission(PERMISSIONS.SALARY_DELETE);
  const month = parseSalaryPeriod(period);

  const { data: entry, isLoading, error } = useQuery({
    ...trpc.salary.getByPeriod.queryOptions({ period }),
    enabled: hasAccess && month !== null,
    retry: false,
  });

  if (!hasAccess) return <NoAccessCard />;

  const prev = month ? shiftSalaryMonth(month, -1) : null;
  const next = month ? shiftSalaryMonth(month, 1) : null;
  const totalCents = entry?.lines.reduce((sum, l) => sum + Math.round(l.amount * 100), 0) ?? 0;
  const monthLink =
    "inline-flex h-9 items-center gap-1 rounded-md border bg-background px-2.5 text-sm font-medium transition hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="font-poppins h-full">
      <SalaryPageHeader
        crumbs={[{ label: period }]}
        title={month ? `${salaryPeriodLabel(period)} salary` : "Salary"}
        actions={
          <>
            {/* Month by month, for reviewing the year. */}
            {prev && (
              <Link href={`/salary/${salaryPeriodKey(prev)}`} className={monthLink} aria-label={`Previous month: ${salaryPeriodLabel(salaryPeriodKey(prev))}`}>
                <ChevronLeft className="size-4" />
                {MONTH_NAMES[prev.month - 1].slice(0, 3)}
              </Link>
            )}
            {next && salaryMonthStarted(next) && (
              <Link href={`/salary/${salaryPeriodKey(next)}`} className={monthLink} aria-label={`Next month: ${salaryPeriodLabel(salaryPeriodKey(next))}`}>
                {MONTH_NAMES[next.month - 1].slice(0, 3)}
                <ChevronRight className="size-4" />
              </Link>
            )}
            {entry && canUpdate && (
              <Link
                href={`/salary/edit/${entry.period}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
              >
                <SquarePen className="size-4" />
                Edit
              </Link>
            )}
            {entry && canDelete && <DeleteSalaryButton period={entry.period} lineCount={entry.lines.length} />}
          </>
        }
      />

      <div className="mx-auto mt-8 max-w-4xl pb-16">
        {!month || error ? (
          <SalaryNotFound period={period} message={error?.message} />
        ) : isLoading || !entry ? (
          <div className="space-y-6">
            <Skeleton className="h-36 w-full rounded-md" />
            <Skeleton className="h-64 w-full rounded-md" />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Summary */}
            <section className="rounded-md border bg-card p-6">
              <div className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Total paid</div>
              <p className="mt-2 flex flex-wrap items-baseline gap-x-3 font-semibold tracking-tight">
                <span className="text-base font-medium text-muted-foreground">MVR</span>
                <span className="text-4xl">{money(totalCents / 100)}</span>
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Chip icon={<CalendarDays className="size-3.5" />} label="Paid" value={day(entry.date, "d MMMM yyyy")} />
                <Chip icon={<Hash className="size-3.5" />} label="LT" value={entry.ltNumber} mono />
                {entry.createdBy && (
                  <Chip
                    icon={<UserRound className="size-3.5" />}
                    label="Recorded by"
                    value={`${entry.createdBy.name} · ${format(new Date(entry.createdAt), "d MMM yyyy")}`}
                  />
                )}
              </div>
            </section>

            {/* GL lines */}
            <section className="rounded-md border bg-card">
              <header className="flex items-baseline justify-between border-b px-6 py-4">
                <h2 className="text-sm font-semibold">Amount by GL code</h2>
                <span className="text-xs text-muted-foreground">
                  {entry.lines.length} {entry.lines.length === 1 ? "GL code" : "GL codes"}
                </span>
              </header>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-6 py-2 text-left font-medium">GL code</th>
                    <th className="px-3 py-2 text-left font-medium">Account</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                    <th className="hidden px-6 py-2 text-right font-medium sm:table-cell">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {entry.lines.map((l) => (
                    <tr key={l.glAccount.code} className="border-b last:border-0">
                      <td className="px-6 py-3 align-top font-mono font-medium tabular-nums">{l.glAccount.code}</td>
                      <td className="px-3 py-3 align-top">{l.glAccount.longTextEn}</td>
                      <td className="px-3 py-3 text-right align-top font-mono tabular-nums">{money(l.amount)}</td>
                      <td className="hidden px-6 py-3 text-right align-top font-mono text-xs tabular-nums text-muted-foreground sm:table-cell">
                        {totalCents > 0 ? `${((Math.round(l.amount * 100) / totalCents) * 100).toFixed(1)}%` : "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t bg-muted/30">
                    <td className="px-6 py-3 font-medium" colSpan={2}>
                      Total
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">{money(totalCents / 100)}</td>
                    <td className="hidden px-6 py-3 sm:table-cell" />
                  </tr>
                </tfoot>
              </table>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

export default SalaryEntryPage;
