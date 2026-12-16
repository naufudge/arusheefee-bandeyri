"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Repeat } from "lucide-react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { useTRPC } from "@/lib/trpc";
import { agreementText } from "@/lib/recurring-payment";

/**
 * Recurring payments with no payment yet for a past or current period
 * (missing), or for the next one starting within a month (upcoming), and
 * agreements ending soon or ended. A payment row opens the recurring payment
 * with New payment set to that period.
 */
export default function RecurringPayments() {
  const trpc = useTRPC();
  const { data, isLoading } = useQuery(trpc.recurringPayment.outstanding.queryOptions());

  const total = (data?.missingTotal ?? 0) + (data?.upcomingTotal ?? 0);
  const agreements = data?.agreements ?? [];

  return (
    <section className="mt-6 rounded-md border bg-card">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b px-5 py-4">
        <div className="flex items-center gap-2">
          <Repeat className="size-4 text-muted-foreground" />
          <h2 className="text-base font-semibold">Recurring payments</h2>
          {data && total > 0 && (
            <span className="text-xs text-muted-foreground">
              {data.missingTotal > 0 && <span className="font-medium text-amber-700 dark:text-amber-400">{data.missingTotal} missing</span>}
              {data.missingTotal > 0 && data.upcomingTotal > 0 && " · "}
              {data.upcomingTotal > 0 && `${data.upcomingTotal} upcoming`}
            </span>
          )}
          {agreements.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {total > 0 ? "· " : ""}
              {agreements.length} agreement{agreements.length === 1 ? "" : "s"} ending
            </span>
          )}
        </div>
        <Link href="/recurring-payment-register" className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          {data && total > data.items.length ? `View all ${total}` : "Open register"}
        </Link>
      </header>
      {isLoading ? (
        <div className="space-y-2 p-5">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : !data || (data.items.length === 0 && agreements.length === 0) ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">Every recurring payment is up to date.</p>
      ) : (
        <ul className="divide-y">
          {agreements.map((a) => (
            <li key={`agreement:${a.id}`}>
              <Link
                href={`/recurring-payment/${encodeURIComponent(a.id)}`}
                className="flex min-w-0 items-center gap-3 px-5 py-2.5 transition hover:bg-muted/30"
              >
                <span className="min-w-0 flex-1 truncate text-sm" title={a.name}>
                  {a.name}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  Agreement {agreementText(a, a.endsOn).replace(/^E/, "e")}
                </span>
                <span
                  className={cn(
                    "w-[76px] shrink-0 rounded-full border px-2 py-0.5 text-center text-[10.5px] font-medium",
                    a.state === "ended"
                      ? "border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-900/20 dark:text-red-300"
                      : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-300",
                  )}
                >
                  {a.state === "ended" ? "Ended" : "Ending"}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
              </Link>
            </li>
          ))}
          {data.items.map((item) => (
            <li key={`${item.id}:${item.key}`}>
              <Link
                href={`/recurring-payment/${encodeURIComponent(item.id)}?new=${item.key}`}
                className="flex min-w-0 items-center gap-3 px-5 py-2.5 transition hover:bg-muted/30"
              >
                <span className="min-w-0 flex-1 truncate text-sm" title={item.name}>
                  {item.name}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{item.label}</span>
                <span
                  className={cn(
                    "w-[76px] shrink-0 rounded-full border px-2 py-0.5 text-center text-[10.5px] font-medium",
                    item.kind === "missing"
                      ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-300"
                      : "border-border bg-muted/40 text-muted-foreground",
                  )}
                >
                  {item.kind === "missing" ? "Missing" : "Upcoming"}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
