"use client";

import Link from "next/link";
import { format } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/approval/StatusPill";
import { useTRPC } from "@/lib/trpc";
import {
  SOURCE_COLOR,
  shownSources,
  type ConsumptionSource,
  type ConsumptionStage,
} from "@/lib/analytics";
import { salaryPeriodLabel } from "@/lib/salary";
import { formatNumberWithCommas } from "@/utils/helpers";

const money = (value: number) => formatNumberWithCommas(value) ?? "0.00";
const day = (date: Date | string) => format(new Date(date), "d MMM yyyy");

/** The PVs and petty cash records behind one account's figure. */
export function GlEntries({
  year,
  stage,
  code,
  source,
}: {
  year: string;
  stage: ConsumptionStage;
  code: number;
  source: ConsumptionSource;
}) {
  const trpc = useTRPC();
  const { data, isLoading, isError, refetch } = useQuery(
    trpc.analytics.glEntries.queryOptions({ year, stage, code }),
  );

  if (isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    );
  }

  if (isError || !data) {
    return (
      <p className="text-sm text-muted-foreground">
        The records behind this account didn&apos;t load.{" "}
        <button
          type="button"
          onClick={() => refetch()}
          className="font-medium text-foreground underline underline-offset-4"
        >
          Try again
        </button>
      </p>
    );
  }

  const shown = shownSources(source);
  const showPv = shown.includes("pv");
  const showPettyCash = shown.includes("pettyCash");
  const showSalary = shown.includes("salary");

  return (
    <div className={shown.length > 1 ? "grid gap-6 lg:grid-cols-2 2xl:grid-cols-3" : ""}>
      {showPv && (
        <EntryList
          title="PVs"
          color={SOURCE_COLOR.pv}
          count={data.pvs?.length}
          noAccess={data.pvs === null ? "Needs PV access to list the vouchers." : null}
          empty="No PVs on this account."
        >
          {data.pvs?.map((pv) => (
            <li key={pv.pvNum} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Link
                    href={`/pv/${encodeURIComponent(pv.pvNum)}`}
                    className="font-mono text-sm font-medium tabular-nums underline-offset-4 hover:underline"
                  >
                    {pv.pvNum}
                  </Link>
                  <StatusPill status={pv.status} />
                </div>
                <div className="mt-0.5 truncate text-xs text-muted-foreground">
                  {day(pv.date)} &middot; {pv.vendor}
                </div>
              </div>
              <span className="shrink-0 font-mono text-sm tabular-nums">{money(pv.amount)}</span>
            </li>
          ))}
        </EntryList>
      )}

      {showPettyCash && (
        <EntryList
          title="Petty cash"
          color={SOURCE_COLOR.pettyCash}
          count={data.pettyCash?.length}
          noAccess={
            data.pettyCash === null ? "Needs petty cash access to list the records." : null
          }
          empty="No petty cash on this account."
        >
          {data.pettyCash?.map((pc) => (
            <li key={pc.pettyCashNum} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Link
                    href={`/petty-cash/${encodeURIComponent(pc.pettyCashNum)}`}
                    className="font-mono text-sm font-medium tabular-nums underline-offset-4 hover:underline"
                  >
                    {pc.pettyCashNum}
                  </Link>
                  {pc.posted && (
                    <span className="text-[11px] text-muted-foreground">Posted</span>
                  )}
                </div>
                <div className="mt-0.5 truncate text-xs text-muted-foreground">
                  {day(pc.date)} &middot; {pc.sectionUnit}
                </div>
              </div>
              <span className="shrink-0 font-mono text-sm tabular-nums">{money(pc.amount)}</span>
            </li>
          ))}
        </EntryList>
      )}

      {showSalary && (
        <EntryList
          title="Salary"
          color={SOURCE_COLOR.salary}
          count={data.salary?.length}
          noAccess={data.salary === null ? "Needs salary access to list the months." : null}
          empty="No salary on this account."
        >
          {data.salary?.map((s) => (
            <li key={s.period} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <Link
                  href={`/salary/${encodeURIComponent(s.period)}`}
                  className="text-sm font-medium underline-offset-4 hover:underline"
                >
                  {salaryPeriodLabel(s.period)}
                </Link>
                <div className="mt-0.5 truncate text-xs text-muted-foreground">
                  Paid {day(s.date)} &middot; LT {s.ltNumber}
                </div>
              </div>
              <span className="shrink-0 font-mono text-sm tabular-nums">{money(s.amount)}</span>
            </li>
          ))}
        </EntryList>
      )}
    </div>
  );
}

function EntryList({
  title,
  color,
  count,
  noAccess,
  empty,
  children,
}: {
  title: string;
  color: string;
  count: number | undefined;
  noAccess: string | null;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3 className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
        <span className="size-2 rounded-sm" style={{ background: color }} />
        {title}
        {count !== undefined && (
          <span className="font-mono tabular-nums text-foreground">{count}</span>
        )}
      </h3>
      {noAccess ? (
        <p className="mt-2 text-sm text-muted-foreground">{noAccess}</p>
      ) : count === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-1 max-h-80 divide-y overflow-auto pr-1">{children}</ul>
      )}
    </section>
  );
}
