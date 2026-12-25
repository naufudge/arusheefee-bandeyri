"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { AlertTriangle, Boxes, CalendarCheck, ClipboardList, Download, PackageX, Plus, Search as SearchIcon, SquarePen, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { KpiCard, KpiSkeleton } from "@/components/Dashboard/KpiCard";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { StockItemDialog } from "@/components/stock/StockItemDialog";
import { StockCountImport } from "@/components/stock/StockCountImport";
import { ReturnStockDialog } from "@/components/stock/ReturnStockDialog";
import { StockLevelMeter, StockStatusPill } from "@/components/stock/StockBits";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { stockStatus, type StockStatus } from "@/lib/stock";
import { useTRPC } from "@/lib/trpc";
import { formatNumberWithCommas } from "@/utils/helpers";

type Filter = "all" | Exclude<StockStatus, "ok">;
const qty = (n: number) => formatNumberWithCommas(n, false) ?? "0";
const BUTTON = "inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted";
const ICON_BUTTON = "inline-flex size-9 items-center justify-center rounded-md border bg-background transition hover:bg-muted";

const StockRegisterPage = () => {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const hasAccess = useHasPermission(PERMISSIONS.STOCK_READ);
  const canCreate = useHasPermission(PERMISSIONS.STOCK_CREATE);
  const canUpdate = useHasPermission(PERMISSIONS.STOCK_UPDATE);
  const canReturn = useHasPermission(PERMISSIONS.STOCK_RETURN);
  const canImport = useHasPermission(PERMISSIONS.STOCK_IMPORT);
  const canExport = useHasPermission(PERMISSIONS.STOCK_EXPORT);

  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  useEffect(() => {
    const t = setTimeout(() => setQuery(searchInput.trim().toLowerCase()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading } = useQuery({ ...trpc.stock.list.queryOptions(), enabled: hasAccess });
  const items = useMemo(() => data?.items ?? [], [data]);
  const counts = useMemo(() => {
    const c = { low: 0, out: 0 };
    for (const i of items) {
      const s = stockStatus(i.quantity, i.reorderLevel);
      if (s !== "ok") c[s] += 1;
    }
    return c;
  }, [items]);
  const filtered = useMemo(
    () =>
      items.filter(
        (i) =>
          (filter === "all" || stockStatus(i.quantity, i.reorderLevel) === filter) &&
          (!query || i.name.toLowerCase().includes(query)),
      ),
    [items, filter, query],
  );
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: trpc.stock.list.queryKey() });
    queryClient.invalidateQueries({ queryKey: trpc.stock.options.queryKey() });
  };

  if (!hasAccess) return <NoAccessCard />;

  const filtersActive = filter !== "all" || query !== "";
  const countButton = (open: () => void) => (
    <button type="button" onClick={open} className={BUTTON}>
      <ClipboardList className="size-4" />
      Stock count
    </button>
  );

  return (
    <div className="font-poppins h-full">
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Stock</div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Stock Register</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Items kept in stock for office use. Completed Issue from stock GSRs take items out; stock purchases are
            received in from their procurement, and items handed back are returned to stock.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 md:shrink-0 md:flex-nowrap">
          {canReturn && items.length > 0 && (
            <ReturnStockDialog
              trigger={
                <button type="button" aria-label="Return to stock" className={BUTTON}>
                  <Undo2 className="size-4" />
                  {/* Shorter on phones, so all four buttons fit on one row. */}
                  <span className="sm:hidden">Return</span>
                  <span className="hidden sm:inline">Return to stock</span>
                </button>
              }
            />
          )}
          {canImport && <StockCountImport onImported={refresh} trigger={countButton} />}
          {canCreate && (
            <StockItemDialog
              trigger={
                <button type="button" aria-label="New item" title="New item" className={ICON_BUTTON}>
                  <Plus className="size-4" />
                </button>
              }
            />
          )}
          {canExport && (
            <a href="/api/stock/export" aria-label="Export to Excel" title="Export to Excel" className={ICON_BUTTON}>
              <Download className="size-4" />
            </a>
          )}
        </div>
      </header>

      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <KpiSkeleton key={i} />)
        ) : (
          <>
            <KpiCard label="Items" icon={Boxes} value={qty(items.length)} sub="in the stock register" />
            <KpiCard label="Low stock" icon={AlertTriangle} value={qty(counts.low)} sub="at or below their reorder level" />
            <KpiCard label="Out of stock" icon={PackageX} value={qty(counts.out)} sub="none left on the shelf" />
            <KpiCard
              label="Last counted"
              icon={CalendarCheck}
              value={data?.lastCountedAt ? format(new Date(data.lastCountedAt), "d MMM yyyy") : "Never"}
              sub="latest stock count"
            />
          </>
        )}
      </section>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search stock items…" className="h-9 pl-9" />
        </div>
        <div className="flex gap-1.5" role="radiogroup" aria-label="Show">
          {(
            [
              ["all", "All", items.length],
              ["low", "Low stock", counts.low],
              ["out", "Out of stock", counts.out],
            ] as const
          ).map(([value, label, n]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm transition",
                filter === value ? "border-foreground bg-foreground text-background" : "bg-background hover:bg-muted",
              )}
            >
              {label}
              <span className="font-mono text-xs tabular-nums opacity-70">{n}</span>
            </button>
          ))}
        </div>
      </div>

      <section className="mt-4 rounded-md border bg-card">
        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <Boxes className="mx-auto size-10 text-muted-foreground/60" />
            <h2 className="mt-4 text-base font-semibold">{filtersActive ? "No items match" : "No stock items yet"}</h2>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
              {filtersActive
                ? "Try another search, or show all items."
                : "Import your last stock count to start, or add items one at a time."}
            </p>
            <div className="mt-5 flex justify-center gap-2">
              {filtersActive ? (
                <button
                  type="button"
                  className={BUTTON}
                  onClick={() => {
                    setFilter("all");
                    setSearchInput("");
                  }}
                >
                  Clear filters
                </button>
              ) : (
                canImport && <StockCountImport onImported={refresh} trigger={countButton} />
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  <th className="h-9 px-4 font-medium sm:px-5">Item</th>
                  <th className="hidden h-9 w-48 px-3 font-medium sm:table-cell">Level</th>
                  <th className="h-9 px-3 text-right font-medium">On hand</th>
                  <th className="hidden h-9 px-3 text-right font-medium lg:table-cell">Last movement</th>
                  {(canUpdate || canReturn) && <th className="h-9 w-20 px-4 sm:px-5" aria-label="Actions" />}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map((i) => (
                  <tr key={i.id} className="relative transition hover:bg-muted/40">
                    <td className="px-4 py-2.5 sm:px-5">
                      <Link href={`/stock/${i.id}`} className="font-medium after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring">
                        {i.name}
                      </Link>
                      {stockStatus(i.quantity, i.reorderLevel) !== "ok" && (
                        <StockStatusPill quantity={i.quantity} reorderLevel={i.reorderLevel} className="ml-2 align-middle" />
                      )}
                    </td>
                    <td className="hidden px-3 py-2.5 sm:table-cell">
                      <StockLevelMeter quantity={i.quantity} reorderLevel={i.reorderLevel} />
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{qty(i.quantity)}</td>
                    <td className="hidden px-3 py-2.5 text-right text-xs tabular-nums text-muted-foreground lg:table-cell">
                      {i.lastMovedAt ? format(new Date(i.lastMovedAt), "d MMM yyyy") : "—"}
                    </td>
                    {(canUpdate || canReturn) && (
                      <td className="px-4 py-2.5 sm:px-5">
                        {/* z-10 lifts the buttons above the row link's overlay. */}
                        <div className="flex items-center justify-end gap-3">
                          {canReturn && (
                            <ReturnStockDialog
                              item={i}
                              trigger={
                                <button
                                  type="button"
                                  aria-label={`Return ${i.name} to stock`}
                                  title="Return to stock"
                                  className="relative z-10 inline-flex text-muted-foreground transition hover:text-blue-600"
                                >
                                  <Undo2 className="size-4" />
                                </button>
                              }
                            />
                          )}
                          {canUpdate && (
                            <StockItemDialog
                              item={i}
                              trigger={
                                <button
                                  type="button"
                                  aria-label={`Edit ${i.name}`}
                                  title="Edit"
                                  className="relative z-10 inline-flex text-muted-foreground transition hover:text-blue-600"
                                >
                                  <SquarePen className="size-4" />
                                </button>
                              }
                            />
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default StockRegisterPage;
