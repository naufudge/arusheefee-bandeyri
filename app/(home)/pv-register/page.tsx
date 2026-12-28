"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Banknote,
  CircleCheck,
  CircleParking,
  Clock,
  Eye,
  FileSpreadsheet,
  Plus,
  ReceiptText,
  Search as SearchIcon,
  SquarePen,
  Trash2,
} from "lucide-react";
import { StatusPill } from "@/components/approval/StatusPill";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import Filter from "@/components/shared/Filter";
import ExportPVs from "@/components/pv/ExportPVs";
import ImportPvs from "@/components/pv/ImportPvs";
import DownloadPdf from "@/components/pv/DownloadPdf";
import { ParkingDialog } from "@/components/pv/ParkingDialog";
import { canTrack, isToPark } from "@/lib/pv-tracking";
import { KpiCard, KpiSkeleton } from "@/components/Dashboard/KpiCard";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { formatNumberWithCommas, removeDuplicates } from "@/utils/helpers";
import { pvTotal } from "@/utils/currency";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { FilterType } from "@/types";


const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 6 }, (_, i) => CURRENT_YEAR - i);

// Parse "YYYY-NNN" -> { year, seq } for numeric ordering; unmatched values
// fall back to string compare so odd formats still sort deterministically.
const parsePvNum = (pvNum: string) => {
  const m = pvNum.match(/(\d{4})-(\d+)\s*$/);
  return m ? { year: Number(m[1]), seq: Number(m[2]) } : null;
};
const comparePvNum = (a: string, b: string) => {
  const pa = parsePvNum(a);
  const pb = parsePvNum(b);
  if (pa && pb) return pa.year - pb.year || pa.seq - pb.seq;
  if (pa) return -1; // parseable sorts before unparseable
  if (pb) return 1;
  return a.localeCompare(b);
};

const PvRegisterPage = () => {
  const router = useRouter();
  const { toast } = useToast();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const hasAccess = useHasPermission(PERMISSIONS.PV_READ);
  const canUpdate = useHasPermission(PERMISSIONS.PV_UPDATE);
  const canEditLocked = useHasPermission(PERMISSIONS.PV_EDIT_LOCKED);

  const [searchInput, setSearchInput] = useState<string>("");
  const [query, setQuery] = useState<string>("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [filters, setFilters] = useState<FilterType>({
    year: CURRENT_YEAR,
    vendor: "",
    status: "",
  });

  // Debounce the search input -> query
  useEffect(() => {
    const t = setTimeout(() => setQuery(searchInput), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Fetch PVs for the selected fiscal year (server-side date-range filter)
  const { data: pvs, isLoading: loading } = useQuery({
    ...trpc.pv.byYear.queryOptions({ year: String(filters.year) }),
    enabled: hasAccess,
  });

  const deleteMutation = useMutation(
    trpc.pv.delete.mutationOptions({
      onSuccess: () => {
        toast({
          title: "Success",
          description: "Successfully deleted the PV.",
        });
        queryClient.invalidateQueries({
          queryKey: trpc.pv.byYear.queryKey({ year: String(filters.year) }),
        });
      },
      onError: (error) => {
        toast({
          title: "Error",
          description: error.message || "An unknown error occurred.",
        });
      },
    })
  );

  const vendors = useMemo(
    () => (pvs ? removeDuplicates(pvs.map((p) => p.vendor).sort()) : []),
    [pvs]
  );

  const filteredPvs = useMemo(() => {
    if (!pvs) return [];
    let result = [...pvs];

    if (filters.vendor) {
      const v = filters.vendor.toLowerCase();
      result = result.filter((item) => item.vendor.toLowerCase() === v);
    }

    if (filters.status) {
      result = result.filter((item) =>
        filters.status === "to park"
          ? isToPark(item)
          : filters.status === "pending"
            ? !item.transferNum || item.transferNum === ""
            : item.transferNum && item.transferNum !== ""
      );
    }

    if (query) {
      const q = query.trim().toLowerCase();
      result = result.filter(
        (item) =>
          item.pvNum.toLowerCase().includes(q) ||
          item.notes.toLowerCase().includes(q) ||
          item.vendor.toLowerCase().includes(q)
      );
    }

    result.sort((x, y) => comparePvNum(x.pvNum, y.pvNum));
    if (sortDir === "desc") result.reverse();

    return result;
  }, [pvs, filters, query, sortDir]);

  const stats = useMemo(() => {
    const processed = filteredPvs.filter(
      (p) => p.transferNum && p.transferNum !== ""
    ).length;
    const pending = filteredPvs.length - processed;
    // In MVR: summing document-currency totals across mixed currencies would
    // add pounds to rufiyaa and label the result MVR.
    const totalValue = filteredPvs.reduce((sum, p) => sum + pvTotal(p).mvr, 0);
    return {
      total: filteredPvs.length,
      processed,
      pending,
      totalValue,
    };
  }, [filteredPvs]);

  // The register reports one currency, so rows show the MVR value. The
  // document-currency figure is on the PV's own page.
  const totalForPv = (pv: {
    exchangeRate: number;
    invoices: { invoiceTotal: number }[];
  }) => pvTotal(pv).mvr;

  // Parking & clearing opens on one card; "Save & next" then works down the
  // PVs listed below it when it was opened, even as saved ones leave a filter.
  const [tracking, setTracking] = useState<{ open: boolean; queue: string[] }>({ open: false, queue: [] });
  const [trackedId, ...rest] = tracking.queue;
  const tracked = pvs?.find((p) => p.id === trackedId) ?? null;
  const next = rest.filter((id) => pvs?.some((p) => p.id === id && canTrack(p.status)));
  const openTracking = (id: string) => {
    const from = filteredPvs.findIndex((p) => p.id === id);
    setTracking({ open: true, queue: filteredPvs.slice(from).filter((p) => canTrack(p.status)).map((p) => p.id) });
  };

  const formatDate = (d: Date | string) => {
    const dt = new Date(d);
    return dt.toLocaleDateString("en-CA"); // YYYY-MM-DD
  };

  const filtersActive =
    Boolean(filters.vendor) || Boolean(filters.status) || Boolean(query);

  const handleClearAll = () => {
    setFilters((prev) => ({ ...prev, vendor: "", status: "" }));
    setSearchInput("");
    setQuery("");
  };

  const handleDeleteClick = (pvNum: string) => {
    deleteMutation.mutate({ pvNum });
  };

  if (!hasAccess) return <NoAccessCard />;

  return (
    <div className="font-poppins h-full">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            Payment Vouchers
          </div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            PV Register
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Track and manage all payment vouchers &middot; FY {filters.year}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/create"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
          >
            <Plus className="size-4" />
            New PV
          </Link>
          <ImportPvs
            onImported={() =>
              queryClient.invalidateQueries({
                queryKey: trpc.pv.byYear.queryKey({
                  year: String(filters.year),
                }),
              })
            }
          />
          <ExportPVs year={filters.year} />
          <div className="flex items-center gap-2" suppressHydrationWarning>
            <span className="text-xs uppercase tracking-wider text-muted-foreground">
              Period
            </span>
            <Select
              value={String(filters.year)}
              onValueChange={(value) =>
                setFilters((prev) => ({ ...prev, year: Number(value) }))
              }
            >
              <SelectTrigger className="h-9 w-[110px] font-mono tabular-nums">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {YEAR_OPTIONS.map((y) => (
                  <SelectItem
                    key={y}
                    value={y.toString()}
                    className="font-mono tabular-nums"
                  >
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </header>

      {/* KPI strip */}
      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <KpiSkeleton key={i} />)
        ) : (
          <>
            <KpiCard
              label="Total"
              icon={ReceiptText}
              value={stats.total.toString()}
              sub={
                filtersActive
                  ? `of ${pvs?.length ?? 0} for FY ${filters.year}`
                  : `vouchers in FY ${filters.year}`
              }
            />
            <KpiCard
              label="Processed"
              icon={CircleCheck}
              value={stats.processed.toString()}
              sub={
                <span className="text-emerald-700">
                  {stats.total === 0
                    ? "0%"
                    : `${Math.round((stats.processed / stats.total) * 100)}% complete`}
                </span>
              }
            />
            <KpiCard
              label="Pending"
              icon={Clock}
              value={stats.pending.toString()}
              sub={
                stats.pending === 0
                  ? "all caught up"
                  : `${stats.pending === 1 ? "voucher" : "vouchers"} awaiting transfer`
              }
            />
            <KpiCard
              label="Total Value"
              icon={Banknote}
              value={
                <>
                  <span className="mr-1.5 text-base font-medium text-muted-foreground">
                    MVR
                  </span>
                  {formatNumberWithCommas(stats.totalValue) ?? "0.00"}
                </>
              }
              sub="across visible vouchers"
            />
          </>
        )}
      </section>

      {/* Toolbar */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by PV #, notes, or vendor..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="h-9 pl-9 text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
            title={`Sort by PV # (${sortDir === "asc" ? "ascending" : "descending"})`}
          >
            {sortDir === "asc" ? (
              <ArrowUp className="size-4" />
            ) : (
              <ArrowDown className="size-4" />
            )}
            PV #
          </button>
          <Filter
            vendors={vendors}
            filters={filters}
            setFilters={setFilters}
          />
          {filtersActive && (
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition hover:text-foreground"
            >
              Clear all
            </button>
          )}
        </div>
      </div>

      {/* Result count */}
      {!loading && (
        <div className="mt-4 text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
          Showing{" "}
          <span className="font-mono tabular-nums text-foreground">
            {filteredPvs.length}
          </span>{" "}
          of{" "}
          <span className="font-mono tabular-nums">{pvs?.length ?? 0}</span>
        </div>
      )}

      {/* PV list */}
      <div className="mt-4 flex flex-col gap-3 pb-12">
        {loading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-[88px] w-full rounded-md" />
          ))
        ) : filteredPvs.length === 0 ? (
          <div className="rounded-md border bg-card p-12 text-center">
            <FileSpreadsheet className="mx-auto size-10 text-muted-foreground/60" />
            <h2 className="mt-4 text-base font-semibold">
              {filtersActive
                ? "No vouchers match these filters"
                : `No payment vouchers recorded for ${filters.year}`}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {filtersActive
                ? "Try adjusting or clearing the filters."
                : "Either choose a different fiscal year or create the first PV for this period."}
            </p>
            {filtersActive ? (
              <button
                type="button"
                onClick={handleClearAll}
                className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
              >
                Clear filters
              </button>
            ) : (
              <Link
                href="/create"
                className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
              >
                <Plus className="size-4" />
                Create PV
              </Link>
            )}
          </div>
        ) : (
          filteredPvs.map((pv) => {
            const locked = pv.status !== "DRAFT";
            // Mirror the detail page: editing needs `pv:update`, and a
            // locked PV additionally needs the `pv:edit_locked` override.
            const editAllowed = canUpdate && (!locked || canEditLocked);
            return (
              <div
                key={pv.id}
                className="group flex min-w-0 items-center gap-3 rounded-md border bg-card p-4 transition-shadow hover:shadow-sm sm:gap-6 sm:p-5"
              >
                <Link
                  href={`/pv/${pv.pvNum}`}
                  className="flex min-w-0 flex-1 items-center gap-3 sm:gap-6"
                >
                  {/* PV Number */}
                  <div
                    className="max-w-[140px] flex-shrink-0 truncate font-mono text-sm font-medium tracking-tight sm:max-w-[180px]"
                    title={pv.pvNum}
                  >
                    {pv.pvNum}
                  </div>

                  {/* Description + vendor */}
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm" title={pv.notes}>
                      {pv.notes}
                    </span>
                    <span className="mt-1 flex items-center gap-2">
                      <StatusPill
                        status={pv.status}
                        parked={pv.parkedDate != null}
                      />
                      <span className="truncate text-[11px] text-muted-foreground">
                        {pv.vendor}
                      </span>
                    </span>
                  </div>

                  {/* Date */}
                  <div className="hidden font-mono text-xs tabular-nums text-muted-foreground sm:block">
                    {formatDate(pv.date)}
                  </div>

                  {/* Amount */}
                  <div className="hidden text-right md:block">
                    <div className="font-mono text-sm tabular-nums">
                      {formatNumberWithCommas(totalForPv(pv)) ?? "0.00"}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      MVR
                    </div>
                  </div>
                </Link>

                {/* Action icons */}
                <div className="flex flex-shrink-0 items-center gap-2 text-muted-foreground sm:gap-3">
                  <Link
                    href={`/pv/${pv.pvNum}`}
                    aria-label="View"
                    // Phones need the room, and the card itself opens the PV.
                    className="transition hover:text-foreground max-sm:hidden"
                    title="View detail"
                  >
                    <Eye className="size-4" />
                  </Link>
                  {/* Edit / Override edit — hidden entirely unless editing is
                      allowed (no `pv:update`, or locked without the
                      `pv:edit_locked` override → no button). */}
                  {editAllowed && (
                    <button
                      type="button"
                      aria-label={locked ? "Override edit" : "Edit"}
                      onClick={() => router.push(`/edit/${pv.pvNum}`)}
                      title={locked ? "Override edit (locked PV)" : undefined}
                      className={
                        locked
                          ? "text-amber-700 transition hover:text-amber-600 dark:text-amber-400"
                          : "transition hover:text-blue-600"
                      }
                    >
                      <SquarePen className="size-4" />
                    </button>
                  )}
                  {canUpdate && canTrack(pv.status) && (
                    <button
                      type="button"
                      aria-label={`Parking & clearing for PV ${pv.pvNum}`}
                      title="Parking & clearing"
                      onClick={() => openTracking(pv.id)}
                      className="transition hover:text-sky-600"
                    >
                      <CircleParking className="size-4" />
                    </button>
                  )}
                  <DownloadPdf pvNum={pv.pvNum} />

                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button
                        type="button"
                        aria-label="Delete"
                        className="transition hover:text-red-600"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="bg-card">
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          Are you absolutely sure?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          This action cannot be undone. This will permanently
                          delete PV{" "}
                          <span className="font-mono">{pv.pvNum}</span> from the
                          register.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter className="gap-2">
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => handleDeleteClick(pv.pvNum)}
                          className="bg-red-700 hover:bg-red-800"
                        >
                          Delete
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            );
          })
        )}
      </div>

      {tracked && (
        <ParkingDialog
          pv={tracked}
          open={tracking.open}
          onOpenChange={(open) => setTracking((t) => ({ ...t, open }))}
          remaining={next.length}
          onNext={() => setTracking((t) => ({ ...t, queue: next }))}
        />
      )}
    </div>
  );
};

export default PvRegisterPage;
