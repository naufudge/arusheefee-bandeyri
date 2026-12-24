"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Boxes,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter as FilterIcon,
  Gavel,
  ImageOff,
  Layers,
  MapPin,
  Package,
  Plus,
  Search as SearchIcon,
  SquarePen,
  Tag,
  Trash2,
  X,
} from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import AssetFilter, {
  type AssetFilters,
  EMPTY_ASSET_FILTERS,
  countActiveFilters,
} from "@/components/asset/AssetFilter";
import ExportAssets from "@/components/asset/ExportAssets";
import ExportAssetRegister from "@/components/asset/ExportAssetRegister";
import ImportAssets from "@/components/asset/ImportAssets";
import {
  MoveAssetsDialog,
  UpdateLocationDialog,
  type MovableAsset,
} from "@/components/asset/MoveAssetsDialog";
import { MOVE_ASSETS_MAX } from "@/lib/assets";
import { KpiCard, KpiSkeleton } from "@/components/Dashboard/KpiCard";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { findSubcategoryForType } from "@/lib/constants/assetCategories";
import { formatNumberWithCommas, removeDuplicates } from "@/utils/helpers";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { NEELAN_KIND_LABEL, NEELAN_STATUS_LABEL } from "@/lib/neelan";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AssetRow = any;

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

// Windowed page list with ellipses, e.g. [1, "…", 5, 6, 7, "…", 20].
function buildPageItems(current: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const items: (number | "…")[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) items.push("…");
  for (let p = left; p <= right; p++) items.push(p);
  if (right < total - 1) items.push("…");
  items.push(total);
  return items;
}

function formatAssetDate(asset: AssetRow): string {
  if (!asset.date) return "—";
  const d = new Date(asset.date);
  if (asset.datePrecision === "FULL") {
    return d.toLocaleDateString("en-CA"); // YYYY-MM-DD
  }
  return String(d.getUTCFullYear());
}

// Cascading taxonomy option lists, derived from the decorated assets. Kept as
// pure functions so they drive both the rendered option lists and the
// prune-on-cascade logic in `updateFilters` (which works off the *next* state).
function subcategoryOptionsFor(
  decorated: AssetRow[],
  categories: string[],
): string[] {
  const pool = categories.length
    ? decorated.filter((a) => categories.includes(a.category))
    : decorated;
  return removeDuplicates(
    pool.map((a) => a._sub).filter((s: string) => Boolean(s)),
  ).sort();
}

function typeOptionsFor(
  decorated: AssetRow[],
  categories: string[],
  subcategories: string[],
): string[] {
  let pool = decorated;
  if (categories.length) {
    pool = pool.filter((a) => categories.includes(a.category));
  }
  if (subcategories.length) {
    pool = pool.filter((a) => subcategories.includes(a._sub));
  }
  return removeDuplicates(
    pool.map((a) => a.assetType).filter(Boolean),
  ).sort();
}

const AssetRegisterPage = () => {
  const router = useRouter();
  const { toast } = useToast();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const hasAccess = useHasPermission(PERMISSIONS.ASSET_READ);
  const canCreate = useHasPermission(PERMISSIONS.ASSET_CREATE);
  const canUpdate = useHasPermission(PERMISSIONS.ASSET_UPDATE);
  const canDelete = useHasPermission(PERMISSIONS.ASSET_DELETE);
  const canImport = useHasPermission(PERMISSIONS.ASSET_IMPORT);
  const canExport = useHasPermission(PERMISSIONS.ASSET_EXPORT);

  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<AssetFilters>(EMPTY_ASSET_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Pagination state (derived values are computed below, after filtering).
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState(1);
  // Bulk move: the ticked assets (kept across pages and filters), the last
  // clicked one for Shift-click ranges, and the assets frozen as its dialog opens.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulk, setBulk] = useState<MovableAsset[]>([]);

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data: assets, isLoading: loading } = useQuery({
    ...trpc.asset.list.queryOptions(),
    enabled: hasAccess,
  });

  const deleteMutation = useMutation(
    trpc.asset.delete.mutationOptions({
      onSuccess: () => {
        toast({ title: "Success", description: "Asset deleted." });
        queryClient.invalidateQueries({
          queryKey: trpc.asset.list.queryKey(),
        });
      },
      onError: (error) => {
        toast({
          title: "Error",
          description: error.message || "An unknown error occurred.",
        });
      },
    }),
  );

  // Decorate each asset once with its derived subcategory (via the taxonomy)
  // and acquired year, so option lists and filtering stay cheap. A small cache
  // avoids re-walking the taxonomy for repeated (category, type) pairs.
  const decorated = useMemo<AssetRow[]>(() => {
    if (!assets) return [];
    const subCache = new Map<string, string>();
    const subOf = (category: string, type: string): string => {
      if (!category || !type) return "";
      const key = `${category}\u0000${type}`;
      let v = subCache.get(key);
      if (v === undefined) {
        v = findSubcategoryForType(category, type) ?? "";
        subCache.set(key, v);
      }
      return v;
    };
    return assets.map((a: AssetRow) => ({
      ...a,
      // Prefer the stored subcategory; fall back to deriving it from the type
      // for older rows (and assets whose subcategory is type-less have it stored).
      _sub:
        a.subcategory && String(a.subcategory).trim() !== ""
          ? String(a.subcategory)
          : subOf(a.category, a.assetType),
      _year: a.date ? String(new Date(a.date).getUTCFullYear()) : "",
    }));
  }, [assets]);

  // Option lists. The taxonomy trio cascades (subcategory narrows to the
  // selected categories; type narrows to the selected categories +
  // subcategories); the rest are global distinct values.
  const categoryOptions = useMemo(
    () =>
      removeDuplicates(
        decorated.map((a) => a.category).filter(Boolean),
      ).sort(),
    [decorated],
  );
  const subcategoryOptions = useMemo(
    () => subcategoryOptionsFor(decorated, filters.categories),
    [decorated, filters.categories],
  );
  const typeOptions = useMemo(
    () => typeOptionsFor(decorated, filters.categories, filters.subcategories),
    [decorated, filters.categories, filters.subcategories],
  );
  const conditionOptions = useMemo(
    () =>
      removeDuplicates(
        decorated
          .map((a) => a.condition)
          .filter((c: string | null): c is string => Boolean(c)),
      ).sort(),
    [decorated],
  );
  const locationOptions = useMemo(
    () =>
      removeDuplicates(
        decorated
          .map((a) => a.presentLocation)
          .filter((l: string | null): l is string => Boolean(l)),
      ).sort(),
    [decorated],
  );
  const yearOptions = useMemo(
    () =>
      removeDuplicates(
        decorated.map((a) => a._year).filter((y: string) => Boolean(y)),
      ).sort((a, b) => b.localeCompare(a)),
    [decorated],
  );

  const filteredAssets = useMemo(() => {
    let result = decorated;

    // Each facet matches when no value is selected, otherwise the asset's
    // value must be among the selected ones (facets AND, values OR).
    if (filters.categories.length) {
      result = result.filter((a) => filters.categories.includes(a.category));
    }
    if (filters.subcategories.length) {
      result = result.filter((a) => filters.subcategories.includes(a._sub));
    }
    if (filters.types.length) {
      result = result.filter((a) => filters.types.includes(a.assetType));
    }
    if (filters.conditions.length) {
      result = result.filter(
        (a) => a.condition && filters.conditions.includes(a.condition),
      );
    }
    if (filters.locations.length) {
      result = result.filter(
        (a) =>
          a.presentLocation && filters.locations.includes(a.presentLocation),
      );
    }
    if (filters.years.length) {
      result = result.filter((a) => a._year && filters.years.includes(a._year));
    }

    const min =
      filters.priceMin.trim() !== "" ? Number(filters.priceMin) : null;
    const max =
      filters.priceMax.trim() !== "" ? Number(filters.priceMax) : null;
    if (min !== null && !Number.isNaN(min)) {
      result = result.filter((a) => a.price != null && a.price >= min);
    }
    if (max !== null && !Number.isNaN(max)) {
      result = result.filter((a) => a.price != null && a.price <= max);
    }

    if (query) {
      const q = query.trim().toLowerCase();
      result = result.filter(
        (a: AssetRow) =>
          a.assetNum.toLowerCase().includes(q) ||
          a.assetName.toLowerCase().includes(q) ||
          (a.presentLocation ?? "").toLowerCase().includes(q),
      );
    }
    return result;
  }, [decorated, filters, query]);

  const stats = useMemo(() => {
    const totalValue = filteredAssets.reduce(
      (sum: number, a: AssetRow) => sum + (a.price ?? 0),
      0,
    );
    const distinctTypes = new Set(
      filteredAssets.map((a: AssetRow) => a.assetType),
    ).size;
    const distinctCategories = new Set(
      filteredAssets.map((a: AssetRow) => a.category),
    ).size;
    return {
      total: filteredAssets.length,
      distinctTypes,
      distinctCategories,
      totalValue,
    };
  }, [filteredAssets]);

  const activeCount = countActiveFilters(filters);
  const filtersActive = activeCount > 0 || Boolean(query);

  // ----- Pagination (client-side over the filtered list) -----
  const totalPages = Math.max(1, Math.ceil(filteredAssets.length / pageSize));
  // Clamp during render so the page stays valid after filtering / deleting
  // (avoids a setState-in-effect). Reset-to-first-page happens in the change
  // handlers below.
  const currentPage = Math.min(Math.max(1, page), totalPages);

  const pagedAssets = useMemo(
    () =>
      filteredAssets.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize,
      ),
    [filteredAssets, currentPage, pageSize],
  );
  const startIdx =
    filteredAssets.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endIdx = Math.min(currentPage * pageSize, filteredAssets.length);

  // ----- Selection for a bulk move -----
  // Derived from the list, so deleted or disposed assets drop out by themselves.
  const selectedAssets = useMemo<AssetRow[]>(
    () => (assets ?? []).filter((a: AssetRow) => selected.has(a.id)),
    [assets, selected],
  );
  const hiddenSelected =
    selectedAssets.length - filteredAssets.filter((a) => selected.has(a.id)).length;
  const pageSelected = pagedAssets.filter((a) => selected.has(a.id)).length;
  const allPageSelected =
    pagedAssets.length > 0 && pageSelected === pagedAssets.length;
  const allMatchingSelected =
    filteredAssets.length > 0 && filteredAssets.every((a) => selected.has(a.id));
  const tooMany = selectedAssets.length > MOVE_ASSETS_MAX;

  const setMany = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  // Shift-click ticks (or clears) every row between the last clicked one and this one.
  const toggleRow = (id: string, shift: boolean) => {
    const from = shift && anchor ? filteredAssets.findIndex((a) => a.id === anchor) : -1;
    const to = filteredAssets.findIndex((a) => a.id === id);
    const ids =
      from >= 0 && to >= 0
        ? filteredAssets
            .slice(Math.min(from, to), Math.max(from, to) + 1)
            .map((a) => a.id)
        : [id];
    setMany(ids, !selected.has(id));
    setAnchor(id);
  };
  const openBulk = () => {
    setBulk(selectedAssets);
    setBulkOpen(true);
  };

  // Apply a new filter set: prune now-invalid downstream taxonomy selections
  // (pruning here, in the handler, avoids a set-state-in-effect) and drop back
  // to page 1 since the result set narrowed.
  const updateFilters = (next: AssetFilters) => {
    const subOpts = subcategoryOptionsFor(decorated, next.categories);
    const subcategories = next.subcategories.filter((s) => subOpts.includes(s));
    const typeOpts = typeOptionsFor(decorated, next.categories, subcategories);
    const types = next.types.filter((t) => typeOpts.includes(t));
    setFilters({ ...next, subcategories, types });
    setPage(1);
  };

  const handleClearAll = () => {
    setFilters(EMPTY_ASSET_FILTERS);
    setSearchInput("");
    setQuery("");
    setPage(1);
  };

  if (!hasAccess) return <NoAccessCard />;

  return (
    <div className="font-poppins h-full">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            Assets
          </div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            Asset Register
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Track and manage all organisational assets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canCreate && (
            <Link
              href="/asset/create"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
            >
              <Plus className="size-4" />
              New Asset
            </Link>
          )}
          {canImport && (
            <ImportAssets
              onImported={() =>
                queryClient.invalidateQueries({
                  queryKey: trpc.asset.list.queryKey(),
                })
              }
            />
          )}
          {canExport && <ExportAssets />}
          {canExport && <ExportAssetRegister years={yearOptions} />}
        </div>
      </header>

      {/* KPI strip */}
      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <KpiSkeleton key={i} />)
        ) : (
          <>
            <KpiCard
              label="Total Assets"
              icon={Package}
              value={stats.total.toString()}
              sub={
                filtersActive
                  ? `of ${assets?.length ?? 0} in register`
                  : "in the register"
              }
            />
            <KpiCard
              label="Types"
              icon={Tag}
              value={stats.distinctTypes.toString()}
              sub="distinct asset types"
            />
            <KpiCard
              label="Categories"
              icon={Layers}
              value={stats.distinctCategories.toString()}
              sub="distinct categories"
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
              sub="across visible assets"
            />
          </>
        )}
      </section>

      {/* Toolbar + retractable filter panel */}
      <Collapsible
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        className="mt-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by asset #, name, or location..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-9 pl-9 text-sm"
            />
          </div>
          <div className="flex items-center gap-2">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted data-[state=open]:bg-muted"
              >
                <FilterIcon className="size-4" />
                Filters
                {activeCount > 0 && (
                  <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1.5 font-mono text-[10px] font-medium tabular-nums text-background">
                    {activeCount}
                  </span>
                )}
                <ChevronDown
                  className={`size-4 text-muted-foreground transition-transform ${
                    filtersOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
            </CollapsibleTrigger>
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

        <CollapsibleContent className="overflow-hidden data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-1">
          <div className="mt-3 rounded-md border bg-card p-5">
            <AssetFilter
              categoryOptions={categoryOptions}
              subcategoryOptions={subcategoryOptions}
              typeOptions={typeOptions}
              conditionOptions={conditionOptions}
              locationOptions={locationOptions}
              yearOptions={yearOptions}
              filters={filters}
              setFilters={updateFilters}
              onClear={handleClearAll}
            />
          </div>
        </CollapsibleContent>
      </Collapsible>

      {/* Result count + rows-per-page */}
      {!loading && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {canUpdate && pagedAssets.length > 0 && (
              // Lined up with the rows' checkboxes (border + padding).
              <span className="flex pl-[17px] sm:pl-[21px]">
                <input
                  type="checkbox"
                  aria-label="Select every asset on this page"
                  title={allPageSelected ? "Clear this page" : "Select this page"}
                  checked={allPageSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = pageSelected > 0 && !allPageSelected;
                  }}
                  onChange={() =>
                    setMany(pagedAssets.map((a) => a.id), !allPageSelected)
                  }
                  className="size-4 cursor-pointer accent-foreground"
                />
              </span>
            )}
            <div className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              {filteredAssets.length === 0 ? (
                <>
                  Showing{" "}
                  <span className="font-mono tabular-nums text-foreground">0</span>{" "}
                  of{" "}
                  <span className="font-mono tabular-nums">
                    {assets?.length ?? 0}
                  </span>
                </>
              ) : (
                <>
                  Showing{" "}
                  <span className="font-mono tabular-nums text-foreground">
                    {startIdx}–{endIdx}
                  </span>{" "}
                  of{" "}
                  <span className="font-mono tabular-nums text-foreground">
                    {filteredAssets.length}
                  </span>
                  {filteredAssets.length !== (assets?.length ?? 0) && (
                    <>
                      {" "}
                      <span className="text-muted-foreground/70">
                        (filtered from {assets?.length ?? 0})
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {filteredAssets.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                Rows
              </span>
              <Select
                value={String(pageSize)}
                onValueChange={(v) => {
                  setPageSize(Number(v));
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-8 w-[72px] font-mono tabular-nums">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((n) => (
                    <SelectItem
                      key={n}
                      value={String(n)}
                      className="font-mono tabular-nums"
                    >
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      )}

      {/* Asset list, with the bulk move bar kept in view below it */}
      <div className="mt-4">
        <div className="flex flex-col gap-3">
          {loading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-[88px] w-full rounded-md" />
            ))
          ) : filteredAssets.length === 0 ? (
            <div className="rounded-md border bg-card p-12 text-center">
              <Boxes className="mx-auto size-10 text-muted-foreground/60" />
              <h2 className="mt-4 text-base font-semibold">
                {filtersActive
                  ? "No assets match these filters"
                  : "No assets recorded yet"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {filtersActive
                  ? "Try adjusting or clearing the filters."
                  : "Import the asset register or create the first asset."}
              </p>
              {filtersActive ? (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
                >
                  Clear filters
                </button>
              ) : canCreate ? (
                <Link
                  href="/asset/create"
                  className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
                >
                  <Plus className="size-4" />
                  Create Asset
                </Link>
              ) : null}
            </div>
          ) : (
            pagedAssets.map((asset: AssetRow) => (
              <div
                key={asset.id}
                className={cn(
                  "group flex min-w-0 items-center gap-3 rounded-md border bg-card p-4 transition-shadow hover:shadow-sm sm:gap-6 sm:p-5",
                  // On a neelan form: highlighted until the form is completed.
                  asset.neelan &&
                    "border-amber-300 bg-amber-50/70 dark:border-amber-800/60 dark:bg-amber-950/20",
                  selected.has(asset.id) &&
                    "border-foreground/40 bg-muted/60 dark:bg-muted/30",
                )}
              >
                {canUpdate && (
                  <label
                    className="-m-2 flex flex-shrink-0 cursor-pointer items-center p-2"
                    title="Select for a bulk move (Shift-click for a range)"
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select ${asset.assetNum}`}
                      checked={selected.has(asset.id)}
                      onMouseDown={(e) => {
                        // Shift-click shouldn't also select the page's text.
                        if (e.shiftKey) e.preventDefault();
                      }}
                      onChange={(e) =>
                        toggleRow(asset.id, (e.nativeEvent as MouseEvent).shiftKey)
                      }
                      className="size-4 cursor-pointer accent-foreground"
                    />
                  </label>
                )}
                <Link
                  href={`/asset/${encodeURIComponent(asset.assetNum)}`}
                  className="flex min-w-0 flex-1 items-center gap-3 sm:gap-6"
                >
                  {/* First photo */}
                  <div className="hidden size-11 flex-shrink-0 overflow-hidden rounded-md border bg-muted sm:block">
                    {asset.photoId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={`/api/attachment/${asset.photoId}`}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : (
                      <span className="flex size-full items-center justify-center text-muted-foreground/50">
                        <ImageOff className="size-4" />
                      </span>
                    )}
                  </div>

                  {/* Asset Number (above the name on phones, to leave the name room) */}
                  <div
                    className="hidden max-w-[190px] flex-shrink-0 truncate font-mono text-sm font-medium tracking-tight sm:block"
                    title={asset.assetNum}
                  >
                    {asset.assetNum}
                  </div>

                  {/* Name + category/type */}
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-mono text-xs font-medium tracking-tight sm:hidden">
                      {asset.assetNum}
                    </span>
                    <span className="truncate text-sm" title={asset.assetName}>
                      {asset.assetName}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-2">
                      {asset.neelan && (
                        <span
                          className="inline-flex h-5 items-center gap-1 rounded-full bg-amber-200/70 px-2 text-[10px] font-medium uppercase tracking-wide text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
                          title={`On ${NEELAN_KIND_LABEL[asset.neelan.kind as keyof typeof NEELAN_KIND_LABEL].toLowerCase()} form ${asset.neelan.num}`}
                        >
                          <Gavel className="size-3" />
                          {asset.neelan.num} · {NEELAN_STATUS_LABEL[asset.neelan.status as keyof typeof NEELAN_STATUS_LABEL]}
                        </span>
                      )}
                      {asset.condition && (
                        <span className="inline-flex h-5 items-center rounded-full bg-muted px-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          {asset.condition}
                        </span>
                      )}
                      <span className="truncate text-[11px] text-muted-foreground">
                        {asset.assetType || asset._sub || "—"}
                      </span>
                    </span>
                  </div>

                  {/* Present location */}
                  <div className="hidden max-w-[200px] truncate text-xs text-muted-foreground lg:block">
                    {asset.presentLocation || "—"}
                  </div>

                  {/* Date */}
                  <div className="hidden font-mono text-xs tabular-nums text-muted-foreground sm:block">
                    {formatAssetDate(asset)}
                  </div>

                  {/* Price */}
                  <div className="hidden text-right md:block">
                    <div className="font-mono text-sm tabular-nums">
                      {asset.price != null
                        ? formatNumberWithCommas(asset.price)
                        : "—"}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      MVR
                    </div>
                  </div>
                </Link>

                {/* Action icons */}
                <div className="flex flex-shrink-0 items-center gap-2 text-muted-foreground sm:gap-3">
                  <Link
                    href={`/asset/${encodeURIComponent(asset.assetNum)}`}
                    aria-label="View"
                    className="hidden transition hover:text-foreground sm:inline"
                    title="View detail"
                  >
                    <Eye className="size-4" />
                  </Link>
                  {canUpdate && (
                    <UpdateLocationDialog
                      asset={asset}
                      trigger={
                        <button
                          type="button"
                          aria-label="Update location"
                          title="Update location"
                          className="transition hover:text-foreground"
                        >
                          <MapPin className="size-4" />
                        </button>
                      }
                    />
                  )}
                  {canUpdate && (
                    <button
                      type="button"
                      aria-label="Edit"
                      onClick={() =>
                        router.push(
                          `/asset/edit/${encodeURIComponent(asset.assetNum)}`,
                        )
                      }
                      className="transition hover:text-blue-600"
                    >
                      <SquarePen className="size-4" />
                    </button>
                  )}
                  {canDelete && !asset.neelan && (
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
                            delete asset{" "}
                            <span className="font-mono">{asset.assetNum}</span>{" "}
                            from the register.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter className="gap-2">
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() =>
                              deleteMutation.mutate({ assetNum: asset.assetNum })
                            }
                            className="bg-red-700 hover:bg-red-800"
                          >
                            Delete
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {canUpdate && selectedAssets.length > 0 && (
          <div className="sticky bottom-4 z-20 mt-4 animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none">
            <div
              role="region"
              aria-label="Selected assets"
              className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border bg-card/95 py-2.5 pl-2 pr-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-card/85 sm:pr-4"
            >
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                aria-label="Clear selection"
                title="Clear selection"
                className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
              <div className="min-w-0 text-sm" aria-live="polite">
                <span className="font-mono font-semibold tabular-nums">
                  {selectedAssets.length}
                </span>{" "}
                selected
                {hiddenSelected > 0 && (
                  <span className="text-muted-foreground">
                    {" "}
                    · {hiddenSelected} hidden by filters
                  </span>
                )}
              </div>
              {!allMatchingSelected && filteredAssets.length > 1 && (
                <button
                  type="button"
                  onClick={() => setMany(filteredAssets.map((a) => a.id), true)}
                  className="text-sm font-medium text-muted-foreground underline-offset-4 transition hover:text-foreground hover:underline"
                >
                  Select all {filteredAssets.length}
                  {filtersActive ? " matching" : ""}
                </button>
              )}
              <span className="hidden text-xs text-muted-foreground xl:inline">
                Shift-click a second row to select everything between.
              </span>
              <div className="ml-auto flex items-center gap-3">
                {tooMany && (
                  <span className="text-xs text-destructive">
                    Move up to {MOVE_ASSETS_MAX} at a time.
                  </span>
                )}
                <button
                  type="button"
                  onClick={openBulk}
                  disabled={tooMany}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <MapPin className="size-4" />
                  Move{" "}
                  {selectedAssets.length === 1
                    ? "asset"
                    : `${selectedAssets.length} assets`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {canUpdate && (
        <MoveAssetsDialog
          assets={bulk}
          open={bulkOpen}
          onOpenChange={setBulkOpen}
          onRemove={(a) => {
            setBulk((prev) => prev.filter((x) => x.id !== a.id));
            setMany([a.id], false);
          }}
          onMoved={() => setSelected(new Set())}
        />
      )}

      {/* Pagination */}
      {!loading && filteredAssets.length > 0 && totalPages > 1 && (
        <nav
          className="mt-6 flex items-center justify-center gap-1 pb-12"
          aria-label="Pagination"
        >
          <button
            type="button"
            onClick={() => setPage(Math.max(1, currentPage - 1))}
            disabled={currentPage === 1}
            aria-label="Previous page"
            className="inline-flex h-8 items-center gap-1 rounded-md border bg-background px-2.5 text-sm font-medium transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="size-4" />
            <span className="hidden sm:inline">Prev</span>
          </button>

          {buildPageItems(currentPage, totalPages).map((item, i) =>
            item === "…" ? (
              <span
                key={`gap-${i}`}
                className="px-1.5 text-sm text-muted-foreground"
              >
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => setPage(item)}
                aria-current={item === currentPage ? "page" : undefined}
                className={`inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 font-mono text-sm tabular-nums transition ${
                  item === currentPage
                    ? "border-foreground bg-foreground text-background"
                    : "bg-background hover:bg-muted"
                }`}
              >
                {item}
              </button>
            ),
          )}

          <button
            type="button"
            onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage === totalPages}
            aria-label="Next page"
            className="inline-flex h-8 items-center gap-1 rounded-md border bg-background px-2.5 text-sm font-medium transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="size-4" />
          </button>
        </nav>
      )}

      {/* Bottom spacing when there's no pagination bar */}
      {!loading && (filteredAssets.length === 0 || totalPages === 1) && (
        <div className="pb-12" />
      )}
    </div>
  );
};

export default AssetRegisterPage;
