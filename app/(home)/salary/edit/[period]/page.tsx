"use client";

import React, { use } from "react";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { SalaryForm } from "@/components/salary/SalaryForm";
import { SalaryPageHeader } from "@/components/salary/SalaryPageHeader";
import { SalaryNotFound } from "@/components/salary/SalaryNotFound";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { parseSalaryPeriod, salaryPeriodLabel } from "@/lib/salary";

const EditSalaryPage = ({ params }: { params: Promise<{ period: string }> }) => {
  const { period } = use(params);
  const trpc = useTRPC();
  const canUpdate = useHasPermission(PERMISSIONS.SALARY_UPDATE);
  const valid = parseSalaryPeriod(period) !== null;

  const { data: entry, isLoading, error } = useQuery({
    ...trpc.salary.getByPeriod.queryOptions({ period }),
    enabled: canUpdate && valid,
    retry: false,
  });

  if (!canUpdate) return <NoAccessCard />;

  return (
    <div className="font-poppins h-full">
      <SalaryPageHeader
        crumbs={[{ label: period, href: `/salary/${period}` }, { label: "Edit" }]}
        title={valid ? `Edit ${salaryPeriodLabel(period)} salary` : "Edit salary"}
      />

      <div className="mx-auto mt-8 max-w-4xl pb-16">
        {!valid || error ? (
          <SalaryNotFound period={period} message={error?.message} />
        ) : isLoading || !entry ? (
          <div className="space-y-6">
            <Skeleton className="h-44 w-full rounded-md" />
            <Skeleton className="h-64 w-full rounded-md" />
          </div>
        ) : (
          <SalaryForm
            period={entry.period}
            loadedAt={entry.updatedAt}
            defaults={{
              // Stored as UTC midnight; the picker works in local days.
              date: new Date(
                new Date(entry.date).getUTCFullYear(),
                new Date(entry.date).getUTCMonth(),
                new Date(entry.date).getUTCDate(),
              ),
              ltNumber: entry.ltNumber,
              lines: entry.lines.map((l) => ({ code: l.glAccount.code, amount: l.amount.toFixed(2) })),
            }}
          />
        )}
      </div>
    </div>
  );
};

export default EditSalaryPage;
