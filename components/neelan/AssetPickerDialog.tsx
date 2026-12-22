"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gavel, ImageOff, Loader2, Search as SearchIcon } from "lucide-react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@/server/routers/_app";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTRPC } from "@/lib/trpc";
import { formatNumberWithCommas } from "@/utils/helpers";

export type AssetOption = inferRouterOutputs<AppRouter>["asset"]["options"][number];

const SHOWN = 150;

/**
 * Picks assets from the register for a neelan form. Assets already on
 * another form can't be picked; those on this form show as added.
 */
export function AssetPickerDialog({
  open,
  onOpenChange,
  addedIds,
  formNum,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  addedIds: Set<string>;
  /** The form being edited, whose own assets aren't "on another form". */
  formNum?: string;
  onAdd: (assets: AssetOption[]) => void;
}) {
  const trpc = useTRPC();
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const { data: options, isLoading } = useQuery({ ...trpc.asset.options.queryOptions(), enabled: open });

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = options ?? [];
    if (!q) return list;
    return list.filter((a) =>
      [a.assetNum, a.assetName, a.SAPassetNum ?? "", a.presentLocation ?? ""].some((t) => t.toLowerCase().includes(q)),
    );
  }, [options, search]);

  const takenElsewhere = (a: AssetOption) => a.neelanNum !== null && a.neelanNum !== formNum;
  const pickable = matches.filter((a) => !takenElsewhere(a) && !addedIds.has(a.id));
  const shown = matches.slice(0, SHOWN);
  const allShownPicked = shown.some((a) => !takenElsewhere(a) && !addedIds.has(a.id)) &&
    shown.every((a) => takenElsewhere(a) || addedIds.has(a.id) || picked.has(a.id));

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const close = (next: boolean) => {
    if (!next) {
      setPicked(new Set());
      setSearch("");
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col gap-0 p-0 sm:rounded-md">
        <div className="border-b px-5 py-4 sm:px-6">
          <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Asset register</div>
          <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">Add assets</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">
            Tick the assets to send for neelan or disposal. An asset can be on one form at a time.
          </DialogDescription>
          <div className="relative mt-4">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search number, name, SAP number or location…"
              className="h-10 pl-9 text-sm"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 px-6 py-12 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading assets…
            </div>
          ) : matches.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-muted-foreground">No assets match.</p>
          ) : (
            <ul className="divide-y">
              <li className="flex items-center gap-3 bg-muted/30 px-5 py-2 text-xs text-muted-foreground sm:px-6">
                <input
                  type="checkbox"
                  aria-label="Tick every asset shown"
                  checked={allShownPicked}
                  onChange={() =>
                    setPicked((prev) => {
                      const next = new Set(prev);
                      for (const a of shown) {
                        if (takenElsewhere(a) || addedIds.has(a.id)) continue;
                        if (allShownPicked) next.delete(a.id);
                        else next.add(a.id);
                      }
                      return next;
                    })
                  }
                  className="size-4 accent-foreground"
                />
                <span>
                  {matches.length > SHOWN
                    ? `Showing ${SHOWN} of ${matches.length}. Search to narrow them down.`
                    : `${matches.length} ${matches.length === 1 ? "asset" : "assets"}`}
                </span>
              </li>
              {shown.map((a) => {
                const elsewhere = takenElsewhere(a);
                const added = addedIds.has(a.id);
                const disabled = elsewhere || added;
                return (
                  <li key={a.id}>
                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-3 px-5 py-3 transition sm:px-6",
                        disabled ? "cursor-default opacity-60" : "hover:bg-muted/40",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={added || picked.has(a.id)}
                        disabled={disabled}
                        onChange={() => toggle(a.id)}
                        className="mt-0.5 size-4 accent-foreground"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="font-mono text-sm font-medium">{a.assetNum}</span>
                          <span className="font-mono text-xs tabular-nums text-muted-foreground">
                            {a.price != null ? `MVR ${formatNumberWithCommas(a.price)}` : "No price"}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-sm">{a.assetName}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                          {a.presentLocation && <span>{a.presentLocation}</span>}
                          {a.photoCount === 0 && (
                            <span className="inline-flex items-center gap-1">
                              <ImageOff className="size-3" />
                              No photo
                            </span>
                          )}
                          {elsewhere && (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                              <Gavel className="size-3" />
                              On {a.neelanNum}
                            </span>
                          )}
                          {added && <span className="font-medium text-foreground">Added</span>}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t bg-muted/30 px-5 py-4 sm:px-6">
          <span className="text-xs text-muted-foreground">
            {pickable.length} available
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => close(false)}
              className="text-sm font-medium text-muted-foreground transition hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={picked.size === 0}
              onClick={() => {
                onAdd((options ?? []).filter((a) => picked.has(a.id)));
                close(false);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {picked.size === 0 ? "Add assets" : `Add ${picked.size} ${picked.size === 1 ? "asset" : "assets"}`}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
