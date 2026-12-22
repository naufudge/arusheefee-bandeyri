"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Archive, Eye, FilePen, Gavel, ImageOff, Plus, Search as SearchIcon, Send, SquarePen, Trash2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NeelanStatusPill } from "@/components/approval/StatusPill";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { KpiCard, KpiSkeleton } from "@/components/Dashboard/KpiCard";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { DownloadNeelanPdf } from "@/components/neelan/DownloadNeelanPdf";
import { useHasPermission } from "@/hooks/use-permissions";
import { useToast } from "@/hooks/use-toast";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { NEELAN_KIND_LABEL, NEELAN_STATUS_LABEL, isNeelanPending, neelanTitle, type NeelanStatus } from "@/lib/neelan";

const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  ...(Object.entries(NEELAN_STATUS_LABEL) as [NeelanStatus, string][]).map(([value, label]) => ({ value, label })),
];

const NeelanRegisterPage = () => {
  const router = useRouter();
  const { toast } = useToast();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const hasAccess = useHasPermission(PERMISSIONS.NEELAN_READ);
  const canCreate = useHasPermission(PERMISSIONS.NEELAN_CREATE);
  const canUpdate = useHasPermission(PERMISSIONS.NEELAN_UPDATE);
  const canDelete = useHasPermission(PERMISSIONS.NEELAN_DELETE);

  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<string>("all");
  const [kind, setKind] = useState<string>("all");

  useEffect(() => {
    const t = setTimeout(() => setQuery(searchInput), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data: forms, isLoading } = useQuery({ ...trpc.neelan.list.queryOptions(), enabled: hasAccess });

  const deleteMutation = useMutation(
    trpc.neelan.delete.mutationOptions({
      onSuccess: () => {
        toast({ title: "Neelan form deleted", description: "Its assets can go on another form." });
        queryClient.invalidateQueries({ queryKey: trpc.neelan.list.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.asset.pathKey() });
      },
      onError: (err) => toast({ title: "Could not delete", description: err.message }),
    }),
  );

  const rows = forms ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (forms ?? []).filter((f) => {
      if (status !== "all" && f.status !== status) return false;
      if (kind !== "all" && f.kind !== kind) return false;
      if (!q) return true;
      return [f.num, f.lotNumber ?? "", f.preparedBy.name, ...f.assetNames, ...f.inventoryNos].some((text) =>
        text.toLowerCase().includes(q),
      );
    });
  }, [forms, status, kind, query]);

  const stats = useMemo(() => {
    const list = forms ?? [];
    return {
      total: list.length,
      drafts: list.filter((f) => f.status === "DRAFT").length,
      pending: list.filter((f) => isNeelanPending(f.status)).length,
      sent: list.filter((f) => f.status === "SENT").length,
      completed: list.filter((f) => f.status === "COMPLETED").length,
      assets: list.filter((f) => f.status !== "COMPLETED").reduce((sum, f) => sum + f.itemCount, 0),
    };
  }, [forms]);

  const filtersActive = status !== "all" || kind !== "all" || Boolean(query);
  const clearAll = () => {
    setStatus("all");
    setKind("all");
    setSearchInput("");
    setQuery("");
  };

  if (!hasAccess) return <NoAccessCard />;

  return (
    <div className="font-poppins h-full">
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Assets</div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Neelan / Disposal</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            NL01 forms sending assets to the Ministry of Finance neelan portal, for auction or disposal.
          </p>
        </div>
        {canCreate && (
          <Link
            href="/neelan/create"
            className="inline-flex h-9 items-center gap-1.5 self-start rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted md:self-auto"
          >
            <Plus className="size-4" />
            New Form
          </Link>
        )}
      </header>

      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <KpiSkeleton key={i} />)
        ) : (
          <>
            <KpiCard label="Forms" icon={Gavel} value={stats.total.toString()} sub={`${stats.completed} completed`} />
            <KpiCard label="Drafts" icon={FilePen} value={stats.drafts.toString()} sub="not sent for checking" />
            <KpiCard label="In approval" icon={Send} value={stats.pending.toString()} sub={`${stats.sent} sent for neelan`} />
            <KpiCard label="Assets" icon={Archive} value={stats.assets.toString()} sub="on forms not yet completed" />
          </>
        )}
      </section>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by number, lot number, asset number or name..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="h-9 pl-9 text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger className="h-9 w-[130px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All kinds</SelectItem>
              <SelectItem value="NEELAN">Neelan</SelectItem>
              <SelectItem value="DISPOSAL">Disposal</SelectItem>
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-9 w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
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
          Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[88px] w-full rounded-md" />)
        ) : filtered.length === 0 ? (
          <div className="rounded-md border bg-card p-12 text-center">
            <Gavel className="mx-auto size-10 text-muted-foreground/60" />
            <h2 className="mt-4 text-base font-semibold">
              {filtersActive ? "No forms match these filters" : "No neelan forms yet"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {filtersActive
                ? "Try adjusting or clearing the filters."
                : "Start a form and pick the assets to send for neelan or disposal from the asset register."}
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
              <Link
                href="/neelan/create"
                className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
              >
                <Plus className="size-4" />
                New Form
              </Link>
            ) : null}
          </div>
        ) : (
          filtered.map((f) => {
            const href = `/neelan/${encodeURIComponent(f.num)}`;
            const draft = f.status === "DRAFT";
            return (
              <div
                key={f.id}
                className="group flex min-w-0 items-center gap-3 rounded-md border bg-card p-4 transition-shadow hover:shadow-sm sm:gap-6 sm:p-5"
              >
                <Link href={href} className="flex min-w-0 flex-1 items-center gap-3 sm:gap-6">
                  <div className="flex w-[110px] flex-shrink-0 flex-col sm:w-[150px]">
                    <span className="truncate font-mono text-sm font-medium tracking-tight" title={f.num}>
                      {f.num}
                    </span>
                    <span className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                      {format(new Date(f.createdAt), "d MMM yyyy")}
                    </span>
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">
                      {neelanTitle(f.num)}
                      <span className="ml-2 font-normal text-muted-foreground md:hidden">
                        {f.itemCount} {f.itemCount === 1 ? "asset" : "assets"}
                      </span>
                    </span>
                    <span className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
                      <NeelanStatusPill status={f.status} />
                      <span className="inline-flex h-5 items-center rounded-full border px-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        {NEELAN_KIND_LABEL[f.kind]}
                      </span>
                      {f.missingPhotos > 0 && f.status !== "SENT" && f.status !== "COMPLETED" && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                          <ImageOff className="size-3" />
                          {f.missingPhotos} without a photo
                        </span>
                      )}
                      <span className="truncate text-[11px] text-muted-foreground">{f.preparedBy.name}</span>
                    </span>
                  </div>

                  <div className="hidden w-[140px] flex-shrink-0 flex-col items-end gap-1 md:flex">
                    <span className="font-mono text-sm font-semibold tabular-nums">
                      {f.itemCount} {f.itemCount === 1 ? "asset" : "assets"}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {f.lotNumber ? (
                        <>
                          Lot <span className="font-mono">{f.lotNumber}</span>
                        </>
                      ) : (
                        "No lot number"
                      )}
                    </span>
                  </div>
                </Link>

                <div className="flex flex-shrink-0 items-center gap-2 text-muted-foreground sm:gap-3">
                  <Link href={href} aria-label="View" title="View detail" className="transition hover:text-foreground">
                    <Eye className="size-4" />
                  </Link>
                  {canUpdate && draft && (
                    <button
                      type="button"
                      aria-label="Edit"
                      onClick={() => router.push(`/neelan/edit/${encodeURIComponent(f.num)}`)}
                      className="transition hover:text-blue-600"
                    >
                      <SquarePen className="size-4" />
                    </button>
                  )}
                  <DownloadNeelanPdf num={f.num} />
                  {canDelete && draft && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <button type="button" aria-label="Delete" className="transition hover:text-red-600">
                          <Trash2 className="size-4" />
                        </button>
                      </AlertDialogTrigger>
                      <AlertDialogContent className="bg-card">
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete neelan form {f.num}?</AlertDialogTitle>
                          <AlertDialogDescription>
                            The form and its timeline are removed permanently, and its {f.itemCount}{" "}
                            {f.itemCount === 1 ? "asset is" : "assets are"} free to go on another form. Their photos
                            stay with the assets.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter className="gap-2">
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => deleteMutation.mutate({ num: f.num })}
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
            );
          })
        )}
      </div>
    </div>
  );
};

export default NeelanRegisterPage;
