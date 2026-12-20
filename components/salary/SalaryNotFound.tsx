"use client";

import React from "react";
import Link from "next/link";
import { Banknote, Plus } from "lucide-react";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { parseSalaryPeriod, salaryMonthLabel, salaryMonthStarted } from "@/lib/salary";

/** A month with no salary entry: say so, and offer to record it. */
export function SalaryNotFound({ period, message }: { period: string; message?: string }) {
  const canCreate = useHasPermission(PERMISSIONS.SALARY_CREATE);
  const month = parseSalaryPeriod(period);
  const notFound = !message || message.startsWith("No salary recorded");

  return (
    <div className="rounded-md border bg-card p-10 text-center">
      <Banknote className="mx-auto size-10 text-muted-foreground/60" />
      <h2 className="mt-4 text-base font-semibold">
        {!month
          ? `"${period}" isn't a month`
          : notFound
            ? `No salary recorded for ${salaryMonthLabel(month)}`
            : "This salary entry didn't load"}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {!month
          ? "Salary months look like 2026-12."
          : notFound
            ? salaryMonthStarted(month)
              ? "Record it now, or go back to the register."
              : `${salaryMonthLabel(month)} hasn't started yet.`
            : message}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {month && notFound && canCreate && salaryMonthStarted(month) && (
          <Link
            href={`/salary/create?period=${period}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90"
          >
            <Plus className="size-4" />
            Record {salaryMonthLabel(month)} salary
          </Link>
        )}
        <Link
          href="/salary-register"
          className="inline-flex h-9 items-center rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
        >
          Salary register
        </Link>
      </div>
    </div>
  );
}
