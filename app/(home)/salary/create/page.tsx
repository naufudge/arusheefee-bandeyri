"use client";

import React, { use } from "react";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { SalaryForm, type SalaryPrefill } from "@/components/salary/SalaryForm";
import { SalaryPageHeader } from "@/components/salary/SalaryPageHeader";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { EMPTY_SALARY_LINE, type SalaryLineValues } from "@/schemas/SalarySchema";
import { parseSalaryPeriod, salaryMonthLabel, salaryPeriodKey } from "@/lib/salary";

const CreateSalaryPage = ({ searchParams }: { searchParams: Promise<{ period?: string }> }) => {
  // Opened from a month tile or "Record … salary".
  const { period } = use(searchParams);
  const trpc = useTRPC();
  const hasAccess = useHasPermission(PERMISSIONS.SALARY_CREATE);
  const requested = period ? parseSalaryPeriod(period) : null;

  // The codes in Salary settings, and last month's lines for the amounts.
  const { data: settingsCodes, isLoading: codesLoading } = useQuery({
    ...trpc.settings.salaryGlCodes.queryOptions(),
    enabled: hasAccess,
  });
  const { data: latest, isLoading: latestLoading } = useQuery({
    ...trpc.salary.latest.queryOptions(),
    enabled: hasAccess,
  });

  if (!hasAccess) return <NoAccessCard />;

  // Today is the likely payment date when it falls in the requested month.
  const now = new Date();
  const thisMonth = salaryPeriodKey({ year: now.getFullYear(), month: now.getMonth() + 1 });
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const requestedKey = requested ? salaryPeriodKey(requested) : null;

  // Settings decide the codes when set; otherwise last month's codes. Last
  // month's amounts fill in wherever a code was paid then.
  const lastAmount = new Map(latest?.lines.map((l) => [l.glAccount.code, l.amount.toFixed(2)]));
  const fromSettings = (settingsCodes?.length ?? 0) > 0;
  let lines: SalaryLineValues[] = fromSettings
    ? settingsCodes!.map((code) => ({ code, amount: lastAmount.get(code) ?? "" }))
    : (latest?.lines ?? []).map((l) => ({ code: l.glAccount.code, amount: l.amount.toFixed(2) }));
  if (lines.length === 0) lines = [{ ...EMPTY_SALARY_LINE }];
  const amountsCopied = lines.some((l) => l.amount !== "");
  const prefill: SalaryPrefill | null =
    fromSettings || amountsCopied
      ? { fromSettings, amountsFrom: amountsCopied && latest ? latest.period : null }
      : null;

  return (
    <div className="font-poppins h-full">
      <SalaryPageHeader
        crumbs={[{ label: "New" }]}
        title={requested ? `Record ${salaryMonthLabel(requested)} salary` : "Record salary"}
        subtitle="Enter the payment date, its LT number and the amount charged to each GL code."
      />

      <div className="mx-auto mt-8 max-w-4xl pb-16">
        {codesLoading || latestLoading ? (
          <div className="space-y-6">
            <Skeleton className="h-44 w-full rounded-md" />
            <Skeleton className="h-64 w-full rounded-md" />
          </div>
        ) : (
          <SalaryForm
            defaults={{
              date: !requestedKey || requestedKey === thisMonth ? today : undefined,
              ltNumber: "",
              lines,
            }}
            openOn={requestedKey ?? undefined}
            prefill={prefill}
          />
        )}
      </div>
    </div>
  );
};

export default CreateSalaryPage;
