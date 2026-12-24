"use client";

import React, { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, MapPin, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const ORIGINS_SHOWN = 6;

export interface MovableAsset {
  id: string;
  assetNum: string;
  assetName: string;
  presentLocation: string | null;
  updatedAt: string | Date;
}

const placeOf = (a: MovableAsset) => a.presentLocation?.trim() || null;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Moves one or more assets: each one's present location becomes its previous
 * one, and every move is logged. The caller freezes `assets` when it opens, so
 * a move after someone else's change is refused.
 */
export function MoveAssetsDialog({
  assets,
  open,
  onOpenChange,
  trigger,
  onMoved,
  onRemove,
}: {
  assets: MovableAsset[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger?: React.ReactNode;
  onMoved?: () => void;
  /** Lets a bulk move leave assets out; never offered for the last one. */
  onRemove?: (asset: MovableAsset) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent
        className={cn("max-h-[92svh] gap-0 overflow-y-auto p-0 sm:rounded-md", assets.length > 1 ? "max-w-lg" : "max-w-md")}
      >
        {assets.length > 0 && (
          <MoveForm
            assets={assets}
            onRemove={assets.length > 1 ? onRemove : undefined}
            onCancel={() => onOpenChange(false)}
            onMoved={() => {
              onOpenChange(false);
              onMoved?.();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Update location for one asset, frozen when its trigger opens the dialog. */
export function UpdateLocationDialog({ asset, trigger }: { asset: MovableAsset; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [frozen, setFrozen] = useState(asset);
  return (
    <MoveAssetsDialog
      assets={[frozen]}
      open={open}
      onOpenChange={(next) => {
        if (next) setFrozen(asset);
        setOpen(next);
      }}
      trigger={trigger}
    />
  );
}

// Rendered inside the dialog's content, so it starts empty each time it opens.
function MoveForm({
  assets,
  onRemove,
  onCancel,
  onMoved,
}: {
  assets: MovableAsset[];
  onRemove?: (asset: MovableAsset) => void;
  onCancel: () => void;
  onMoved: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const listId = useId();
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const { data: locations } = useQuery(trpc.asset.locations.queryOptions());

  const single = assets.length === 1 ? assets[0] : null;
  const current = single ? placeOf(single) : null;
  const target = to.trim().replace(/\s+/g, " ");
  const isThere = (a: MovableAsset) => target !== "" && placeOf(a) === target;
  const staying = assets.filter(isThere).length;
  const moving = assets.length - staying;

  // Where they are now, most common first.
  const tally = new Map<string | null, number>();
  for (const a of assets) tally.set(placeOf(a), (tally.get(placeOf(a)) ?? 0) + 1);
  const origins = [...tally].sort((x, y) => y[1] - x[1]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: trpc.asset.list.queryKey() });
    queryClient.invalidateQueries({ queryKey: trpc.asset.getByNum.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.asset.locations.queryKey() });
  };
  const move = useMutation(
    trpc.asset.move.mutationOptions({
      onSuccess: (res) => {
        const k = res.already.length;
        toast(
          single
            ? { title: "Location updated", description: `${res.moved[0]} is now at ${res.presentLocation}.` }
            : {
                title: `Moved ${count(res.moved.length, "asset")}`,
                description: `Now at ${res.presentLocation}.${k ? ` ${k} ${k === 1 ? "was" : "were"} already there.` : ""}`,
              },
        );
        refresh();
        onMoved();
      },
      onError: (err) => {
        toast({ title: single ? "Could not update the location" : "Could not move the assets", description: err.message });
        // Reopening then picks up the latest versions.
        refresh();
      },
    }),
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!target || moving === 0) return;
    move.mutate({
      assets: assets.map((a) => ({ assetNum: a.assetNum, loadedAt: a.updatedAt })),
      toLocation: target,
      note: note.trim() || null,
    });
  }

  const blocked = target !== "" && moving === 0;
  const hint = blocked
    ? single
      ? "That's where it is now. Enter a different location."
      : "They're all there already. Enter a different location."
    : staying > 0
      ? `${count(staying, "asset is", "assets are")} already there and will be left as ${staying === 1 ? "it is" : "they are"}.`
      : single
        ? current
          ? `${current} becomes its previous location.`
          : "The move is recorded in the asset's location history."
        : "Each asset's current location becomes its previous location, and the move is logged on each one.";

  return (
    <form onSubmit={submit}>
      <div className="border-b px-6 py-5">
        <div className={single ? `${LABEL} font-mono normal-case tracking-normal` : LABEL}>
          {single ? single.assetNum : `${assets.length} selected`}
        </div>
        <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">
          {single ? "Update location" : `Move ${assets.length} assets`}
        </DialogTitle>
        <DialogDescription className="mt-1 line-clamp-2 text-sm text-muted-foreground">
          {single ? single.assetName : "Move them all to one location."}
        </DialogDescription>
      </div>

      <div className="grid gap-5 px-6 py-6">
        {/* From → to */}
        <div className="grid gap-2">
          <div className="flex items-start gap-3 rounded-md border bg-muted/40 px-3 py-2.5">
            <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <div className={LABEL}>Now at</div>
              {single ? (
                <div className={cn("mt-0.5 break-words text-sm", !current && "italic text-muted-foreground")}>
                  {current ?? "Not recorded"}
                </div>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {origins.slice(0, ORIGINS_SHOWN).map(([place, n]) => (
                    <span
                      key={place ?? ""}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 text-xs"
                    >
                      <span className={cn("truncate", !place && "italic text-muted-foreground")}>{place ?? "Not recorded"}</span>
                      <span className="font-mono tabular-nums text-muted-foreground">{n}</span>
                    </span>
                  ))}
                  {origins.length > ORIGINS_SHOWN && (
                    <span className="inline-flex items-center px-1 text-xs text-muted-foreground">
                      +{origins.length - ORIGINS_SHOWN} more
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          <ArrowDown className="mx-auto size-4 text-muted-foreground" aria-hidden />
          <label className="grid gap-1.5">
            <span className={LABEL}>Moving to</span>
            <Input
              value={to}
              onChange={(e) => setTo(e.target.value)}
              list={listId}
              placeholder="e.g. Records Room"
              maxLength={200}
              className="h-9"
              autoFocus
              aria-invalid={blocked}
            />
            <datalist id={listId}>
              {(locations ?? [])
                .filter((l) => l !== current)
                .map((l) => (
                  <option key={l} value={l} />
                ))}
            </datalist>
          </label>
          <p className={cn("text-xs", blocked ? "text-destructive" : "text-muted-foreground")} aria-live="polite">
            {hint}
          </p>
        </div>

        <label className="grid gap-1.5">
          <span className={LABEL}>
            Note <span className="ml-1 normal-case tracking-normal">(optional)</span>
          </span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="e.g. Moved for the office renovation"
            className="w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </label>

        {/* The selection, to review before moving */}
        {!single && (
          <div className="grid gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className={LABEL}>Assets</span>
              {onRemove && <span className="text-[11px] text-muted-foreground">Remove any that aren&apos;t moving</span>}
            </div>
            <ul className="max-h-52 divide-y overflow-y-auto rounded-md border">
              {assets.map((a) => {
                const there = isThere(a);
                return (
                  <li key={a.id} className={cn("flex items-center gap-3 py-2 pl-3 pr-1.5", there && "bg-muted/40")}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="shrink-0 font-mono text-xs font-medium">{a.assetNum}</span>
                        <span className="truncate text-xs text-muted-foreground">{a.assetName}</span>
                      </div>
                      <div className={cn("mt-0.5 truncate text-[11px] text-muted-foreground", !placeOf(a) && !there && "italic")}>
                        {there ? "Already there" : (placeOf(a) ?? "No location recorded")}
                      </div>
                    </div>
                    {onRemove && (
                      <button
                        type="button"
                        onClick={() => onRemove(a)}
                        aria-label={`Leave out ${a.assetNum}`}
                        title="Leave out"
                        className="inline-flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground transition hover:bg-muted hover:text-foreground"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
        <button
          type="button"
          onClick={onCancel}
          className="text-sm font-medium text-muted-foreground transition hover:text-foreground"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={move.isPending || !target || moving === 0}
          className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {single
            ? move.isPending
              ? "Updating…"
              : "Update location"
            : move.isPending
              ? "Moving…"
              : `Move ${count(moving || assets.length, "asset")}`}
        </button>
      </div>
    </form>
  );
}
