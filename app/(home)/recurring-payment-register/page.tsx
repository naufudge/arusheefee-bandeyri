"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Plus, Repeat, Search as SearchIcon, Send } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { KpiCard, KpiSkeleton } from "@/components/Dashboard/KpiCard";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { RecurringPaymentDialog } from "@/components/recurring-payment/RecurringPaymentDialog";
import {
  AgreementEndPill,
  FrequencyBadge,
  PeriodStatusPill,
  PeriodTracker,
  RequirementChips,
} from "@/components/recurring-payment/bits";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { agreementStatus } from "@/lib/recurring-payment";

const RecurringPaymentRegisterPage = () => {
  const trpc = useTRPC();
  const hasAccess = useHasPermission(PERMISSIONS.RECURRING_READ);
  const canCreate = useHasPermission(PERMISSIONS.RECURRING_CREATE);

  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [frequency, setFrequency] = useState<string>("all");
  const [state, setState] = useState<string>("active");

  useEffect(() => {
    const t = setTimeout(() => setQuery(searchInput), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading } = useQuery({ ...trpc.recurringPayment.list.queryOptions(), enabled: hasAccess });
  const rows = useMemo(() => data ?? [], [data]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (frequency !== "all" && r.frequency !== frequency) return false;
      if (state === "active" && !r.active) return false;
      if (state === "stopped" && r.active) return false;
      if (state === "missing" && r.missing.length === 0) return false;
      if (state === "agreement" && (agreementStatus(r.agreementEndsOn)?.state ?? "active") === "active") return false;
      if (!q) return true;
      return [r.name, r.pvTemplate?.name ?? "", r.current?.poNum ?? ""].some((t) => t.toLowerCase().includes(q));
    });
  }, [rows, frequency, state, query]);

  const stats = useMemo(
    () => ({
      total: rows.length,
      active: rows.filter((r) => r.active).length,
      open: rows.reduce((s, r) => s + r.openRequests, 0),
      missing: rows.filter((r) => r.missing.length > 0).length,
      missingPeriods: rows.reduce((s, r) => s + r.missing.length, 0),
    }),
    [rows],
  );

  const filtersActive = frequency !== "all" || state !== "active" || Boolean(query);
  const clearAll = () => {
    setFrequency("all");
    setState("active");
    setSearchInput("");
    setQuery("");
  };

  if (!hasAccess) return <NoAccessCard />;

  const newButton = (className: string) => (
    <RecurringPaymentDialog
      trigger={
        <button type="button" className={className}>
          <Plus className="size-4" />
          New recurring payment
        </button>
      }
    />
  );

  return (
    <div className="font-poppins h-full">
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Procurement</div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Recurring payments</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Payments that repeat every month or year, with each period&apos;s invoice, memo, purchase order and PV.
          </p>
        </div>
        {canCreate &&
          newButton(
            "inline-flex h-9 items-center gap-1.5 self-start rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted md:self-auto",
          )}
      </header>

      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {isLoading ? (
          Array.from({ length: 3 }).map((_, i) => <KpiSkeleton key={i} />)
        ) : (
          <>
            <KpiCard label="Recurring payments" icon={Repeat} value={stats.total.toString()} sub={`${stats.active} active`} />
            <KpiCard label="Payment requests" icon={Send} value={stats.open.toString()} sub="waiting for a PV" />
            <KpiCard
              label="Missing"
              icon={AlertTriangle}
              value={stats.missing.toString()}
              sub={stats.missingPeriods ? `${stats.missingPeriods} period${stats.missingPeriods === 1 ? "" : "s"} without a payment` : "all up to date"}
            />
          </>
        )}
      </section>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by name, PV template or PO number..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="h-9 pl-9 text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <Select value={frequency} onValueChange={setFrequency}>
            <SelectTrigger className="h-9 w-[160px]" aria-label="Frequency">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any frequency</SelectItem>
              <SelectItem value="MONTHLY">Monthly</SelectItem>
              <SelectItem value="ANNUAL">Annual</SelectItem>
            </SelectContent>
          </Select>
          <Select value={state} onValueChange={setState}>
            <SelectTrigger className="h-9 w-[170px]" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="missing">Missing payments</SelectItem>
              <SelectItem value="agreement">Agreement ending</SelectItem>
              <SelectItem value="stopped">Stopped</SelectItem>
              <SelectItem value="all">All</SelectItem>
            </SelectContent>
          </Select>
          {filtersActive && (
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition hover:text-foreground"
            >
              Clear all
            </button>
          )}
        </div>
      </div>

      {!isLoading && (
        <div className="mt-4 text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
          Showing <span className="font-mono tabular-nums text-foreground">{filtered.length}</span> of{" "}
          <span className="font-mono tabular-nums">{rows.length}</span>
        </div>
      )}

      <div className="mt-4 flex flex-col gap-3 pb-12">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[92px] w-full rounded-md" />)
        ) : filtered.length === 0 ? (
          <div className="rounded-md border bg-card p-12 text-center">
            <Repeat className="mx-auto size-10 text-muted-foreground/60" />
            <h2 className="mt-4 text-base font-semibold">
              {filtersActive ? "No recurring payments match these filters" : "No recurring payments yet"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {filtersActive
                ? "Try adjusting or clearing the filters."
                : "Set one up for a bill that comes every month or year, such as internet or rent."}
            </p>
            {filtersActive ? (
              <button
                type="button"
                onClick={clearAll}
                className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
              >
                Clear filters
              </button>
            ) : canCreate ? (
              <div className="mt-5">
                {newButton(
                  "inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted",
                )}
              </div>
            ) : null}
          </div>
        ) : (
          filtered.map((r) => (
            <Link
              key={r.id}
              href={`/recurring-payment/${r.id}`}
              className="group flex min-w-0 flex-col gap-3 rounded-md border bg-card p-4 transition-shadow hover:shadow-sm sm:flex-row sm:items-center sm:gap-6 sm:p-5"
            >
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold" title={r.name}>
                  {r.name}
                </span>
                <span className="mt-1.5 flex min-w-0 flex-wrap items-center gap-2">
                  <FrequencyBadge frequency={r.frequency} active={r.active} />
                  {r.missing.length > 0 && (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-300">
                      {r.missing.length} missing
                    </span>
                  )}
                  {r.openRequests > 0 && (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-300">
                      Payment requested
                    </span>
                  )}
                  <RequirementChips {...r} hasAgreement={r.agreementCount > 0} />
                  <AgreementEndPill endsOn={r.agreementEndsOn} quiet />
                </span>
              </div>
              <div className="flex shrink-0 items-center justify-between gap-6 sm:flex-col sm:items-end sm:gap-2">
                {r.current ? (
                  <>
                    <PeriodTracker progress={r.current.progress} compact />
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      {r.currentLabel}
                      <PeriodStatusPill progress={r.current.progress} />
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">{r.currentLabel} · not created</span>
                )}
              </div>
            </Link>
          ))
        )}
      </div>
    </div>
  );
};

export default RecurringPaymentRegisterPage;
