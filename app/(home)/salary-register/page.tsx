"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { SalaryCalendar, missingMonths } from "@/components/salary/SalaryCalendar";
import { SalarySettingsDialog } from "@/components/salary/SalarySettingsDialog";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";

const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 6 }, (_, i) => THIS_YEAR - i);

const SalaryRegisterPage = () => {
  const trpc = useTRPC();
  const hasAccess = useHasPermission(PERMISSIONS.SALARY_READ);
  const canCreate = useHasPermission(PERMISSIONS.SALARY_CREATE);
  // The salary GL codes are a global setting.
  const canManageSettings = useHasPermission(PERMISSIONS.SETTINGS_MANAGE);
  const [year, setYear] = useState(THIS_YEAR);

  const { data, isLoading } = useQuery({ ...trpc.salary.list.queryOptions({ year }), enabled: hasAccess });

  if (!hasAccess) return <NoAccessCard />;

  // The button records the earliest month still missing in this year.
  const next = data ? missingMonths(year, data)[0] : undefined;

  return (
    <div className="font-poppins h-full">
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Payments</div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Salary</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Each month&apos;s salary, by GL code. It shows in the PV register export and in Analytics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canCreate && next && (
            <Link
              href={`/salary/create?period=${next.period}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-3 text-sm font-medium text-background transition hover:bg-foreground/90"
            >
              <Plus className="size-4" />
              Record {next.name} salary
            </Link>
          )}
          {canManageSettings && <SalarySettingsDialog />}
          <div className="flex items-center gap-2" suppressHydrationWarning>
            <span className="text-xs uppercase tracking-wider text-muted-foreground">Year</span>
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="h-9 w-[100px] font-mono tabular-nums">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {YEARS.map((y) => (
                  <SelectItem key={y} value={String(y)} className="font-mono tabular-nums">
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </header>

      <SalaryCalendar year={year} entries={data} isLoading={isLoading} canCreate={canCreate} />
    </div>
  );
};

export default SalaryRegisterPage;
