"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { useTRPC } from "@/lib/trpc";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { periodHref, periodLabel, type BillingFrequency } from "@/lib/recurring-payment";

/**
 * "Recurring: Internet · December 2026" on a PV's page, linking back to the
 * payment it pays. Plain text for users who can't open recurring payments.
 */
export function RecurringPaymentChip({
  period,
}: {
  period:
    | { id: string; periodStart: Date | string; recurringPayment: { id: string; name: string; frequency: BillingFrequency } }
    | null
    | undefined;
}) {
  const canOpen = useHasPermission(PERMISSIONS.RECURRING_READ);
  if (!period) return null;
  const rp = period.recurringPayment;
  const body = (
    <>
      <Repeat className="size-3 text-muted-foreground" />
      <span className="text-muted-foreground">Recurring:</span>
      <span className="max-w-[16rem] truncate font-medium text-foreground">
        {rp.name} · {periodLabel(rp.frequency, period.periodStart)}
      </span>
    </>
  );
  const cls = "inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 text-[11px]";
  return canOpen ? (
    <Link href={periodHref(rp.id, rp.frequency, period.periodStart)} className={`${cls} transition hover:bg-muted`}>
      {body}
    </Link>
  ) : (
    <span className={cls}>{body}</span>
  );
}

/**
 * Above the Create PV form opened from a recurring payment's request: the
 * PV will pay that period, and what it's been filled from.
 */
export function RecurringContextBanner({ periodId }: { periodId: string | undefined }) {
  const trpc = useTRPC();
  const { data, isLoading } = useQuery({
    ...trpc.pv.recurringPrefill.queryOptions({ periodId: periodId ?? "-" }),
    enabled: Boolean(periodId),
  });
  if (!periodId) return null;
  if (!isLoading && !data) {
    return (
      <div className="mb-6 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-200">
        This recurring payment hasn&apos;t been sent for payment yet, so a PV can&apos;t be raised for it.
      </div>
    );
  }
  return (
    <div className="mb-6 flex items-start gap-2 rounded-md border border-primary/20 bg-primary/5 px-4 py-3 text-sm">
      <Repeat className="mt-0.5 size-4 shrink-0 text-primary" />
      <span>
        Will pay recurring payment <span className="font-medium">{data?.label ?? "…"}</span>.
        {data && (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Filled from {data.template ? `its PV template “${data.template.name}”, ` : ""}the period&apos;s notes
            {data.poNum ? ", PO number" : ""} and invoice numbers. Check them before saving.
          </span>
        )}
      </span>
    </div>
  );
}
