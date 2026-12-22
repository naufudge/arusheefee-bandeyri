"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Camera, ImageOff, ImagePlus, Images, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AssetPhotos, useAssetPhotoUpload, useCoarsePointer } from "@/components/asset/AssetPhotos";
import { UNKNOWN_DV, neelanPhotosLocked } from "@/lib/neelan";
import { formatNumberWithCommas } from "@/utils/helpers";
import type { NeelanDetail } from "./types";

type Item = NeelanDetail["items"][number];

// One grid for the heading and every row, so the columns line up. On phones
// a row folds into a card: the photo on the left, the details beside it.
const ROW_GRID =
  "grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 md:grid-cols-[1.75rem_3.5rem_minmax(0,1.1fr)_minmax(0,1fr)_7.5rem] md:items-center md:gap-y-0";

const known = (s: string) => s.trim() !== "" && s !== UNKNOWN_DV;
const money = (n: number) => formatNumberWithCommas(n) ?? "0.00";

/**
 * The form's assets laid out like NL01's columns. The photo slot on each row
 * is the job on this page: empty slots are dashed, and tapping one opens the
 * camera on a phone (the file picker elsewhere).
 */
export function NeelanItemsTable({
  form,
  canEdit,
  onChange,
}: {
  form: NeelanDetail;
  /** May add or remove photos (neelan:update or asset:update). */
  canEdit: boolean;
  onChange: () => void;
}) {
  const locked = neelanPhotosLocked(form.status);
  const editable = canEdit && !locked;
  const coarse = useCoarsePointer();
  const [managing, setManaging] = useState<string | null>(null);

  const total = form.items.length;
  const photographed = form.items.filter((it) => it.photos.length > 0).length;
  const value = form.items.reduce((sum, it) => sum + (it.value ?? 0), 0);
  const managed = form.items.find((it) => it.id === managing) ?? null;

  return (
    <section className="rounded-md border bg-card">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 sm:px-5">
        <h2 className="text-sm font-semibold">
          Assets <span className="ml-1 font-normal text-muted-foreground">{total}</span>
        </h2>
        <PhotoMeter done={photographed} total={total} />
      </header>

      {editable && photographed < total && (
        <p className="border-b bg-amber-50/60 px-4 py-2 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-200 sm:px-5">
          Each asset needs a photo for the neelan portal before the form is sent.{" "}
          {coarse ? "Tap an empty slot to take one." : "Click an empty slot to add one."}
        </p>
      )}

      {/* Column headings, wide screens only */}
      <div
        className={cn(
          ROW_GRID,
          "hidden border-b bg-muted/30 px-4 py-2 text-[11px] font-medium text-muted-foreground sm:px-5 md:grid",
        )}
        aria-hidden
      >
        <span>#</span>
        <span>Photo</span>
        <span>Asset</span>
        <span className="text-right">
          Item and reason{" "}
          <span dir="rtl" className="font-faruma font-normal">
            ތަކެތީގެ ބާވަތް، ސަބަބު
          </span>
        </span>
        <span className="text-right">Value (MVR)</span>
      </div>

      <ol className="divide-y">
        {form.items.map((it, i) => (
          <ItemRow
            key={it.id}
            item={it}
            index={i}
            editable={editable}
            onManage={() => setManaging(it.id)}
            onChange={onChange}
          />
        ))}
      </ol>

      <footer className="flex flex-wrap items-baseline justify-between gap-2 border-t bg-muted/20 px-4 py-3 text-xs text-muted-foreground sm:px-5">
        <span>
          {total} {total === 1 ? "asset" : "assets"}
          {locked && " · photos kept as they were sent"}
        </span>
        <span>
          Total value <span className="ml-1 font-mono text-sm font-medium tabular-nums text-foreground">MVR {money(value)}</span>
        </span>
      </footer>

      <Dialog open={managed !== null} onOpenChange={(open) => !open && setManaging(null)}>
        <DialogContent className="max-w-lg gap-0 p-0 sm:rounded-md">
          {managed && (
            <>
              <div className="border-b px-6 py-5">
                <DialogTitle className="text-lg font-semibold tracking-tight">{managed.asset.assetName}</DialogTitle>
                <DialogDescription className="mt-1 font-mono text-xs text-muted-foreground">
                  {managed.inventoryNo}
                </DialogDescription>
              </div>
              <div className="px-6 py-5">
                <AssetPhotos
                  assetId={managed.assetId}
                  assetNum={managed.inventoryNo}
                  photos={managed.photos}
                  canEdit={canEdit && !managed.asset.isDeleted}
                  lockedReason={locked ? "The form has been sent for neelan, so these photos are kept as they were sent." : undefined}
                  onChange={onChange}
                />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

// How many assets have a photo, as one small bar per asset (a plain bar when
// there are too many to count by eye).
function PhotoMeter({ done, total }: { done: number; total: number }) {
  if (total === 0) return null;
  const complete = done === total;
  return (
    <div className="ml-auto flex items-center gap-2.5" title={`${done} of ${total} assets have a photo`}>
      {total <= 30 ? (
        <span className="flex gap-0.5" aria-hidden>
          {Array.from({ length: total }, (_, i) => (
            <span
              key={i}
              className={cn(
                "h-3 w-1.5 rounded-[2px]",
                i < done ? (complete ? "bg-emerald-500" : "bg-amber-500") : "bg-muted-foreground/20",
              )}
            />
          ))}
        </span>
      ) : (
        <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted-foreground/20" aria-hidden>
          <span
            className={cn("block h-full rounded-full", complete ? "bg-emerald-500" : "bg-amber-500")}
            style={{ width: `${(done / total) * 100}%` }}
          />
        </span>
      )}
      <span className={cn("text-xs tabular-nums", complete ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
        {complete ? `All ${total} photographed` : `${done} of ${total} photographed`}
      </span>
    </div>
  );
}

function ItemRow({
  item,
  index,
  editable,
  onManage,
  onChange,
}: {
  item: Item;
  index: number;
  editable: boolean;
  onManage: () => void;
  onChange: () => void;
}) {
  const coarse = useCoarsePointer();
  const canAdd = editable && !item.asset.isDeleted;
  const { progress, inputs, openCamera, openPicker } = useAssetPhotoUpload({
    assetId: item.assetId,
    assetNum: item.inventoryNo,
    onChange,
  });
  const codes = [
    known(item.sapNo) ? `SAP ${item.sapNo}` : null,
    known(item.assetCode) ? `Code ${item.assetCode}` : null,
  ].filter(Boolean);

  return (
    <li className={cn(ROW_GRID, "px-4 py-3 sm:px-5")}>
      <span className="hidden font-mono text-xs text-muted-foreground md:block">{index + 1}</span>

      {/* Photo slot */}
      <div className="row-span-3 md:row-span-1">
        {progress ? (
          <div className="flex size-[4.5rem] items-center justify-center rounded-md border bg-muted md:size-14" role="status">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
            <span className="sr-only">{progress}</span>
          </div>
        ) : item.photos.length > 0 ? (
          <button
            type="button"
            onClick={onManage}
            aria-label={`Photos of ${item.inventoryNo} (${item.photos.length})`}
            className="relative block size-[4.5rem] overflow-hidden rounded-md border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-14"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/attachment/${item.photos[0].id}`} alt="" loading="lazy" className="size-full object-cover" />
            {item.photos.length > 1 && (
              <span className="absolute bottom-1 right-1 inline-flex items-center gap-0.5 rounded bg-background/90 px-1 text-[10px] font-medium tabular-nums">
                <Images className="size-2.5" />
                {item.photos.length}
              </span>
            )}
          </button>
        ) : canAdd ? (
          <button
            type="button"
            onClick={coarse ? openCamera : openPicker}
            className="flex size-[4.5rem] flex-col items-center justify-center gap-0.5 rounded-md border border-dashed border-amber-400 bg-amber-50/70 text-[10px] font-medium text-amber-800 transition hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300 md:size-14"
          >
            {coarse ? <Camera className="size-4" /> : <ImagePlus className="size-4" />}
            {coarse ? "Take" : "Add"}
          </button>
        ) : (
          <div
            className="flex size-[4.5rem] items-center justify-center rounded-md border border-dashed bg-muted/40 text-muted-foreground/60 md:size-14"
            title="No photo"
          >
            <ImageOff className="size-4" />
          </div>
        )}
        {inputs}
      </div>

      {/* Asset: English name, inventory number, known codes; value beside it on phones */}
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-3">
          <span className="line-clamp-2 text-sm font-medium">
            <span className="mr-1.5 font-mono text-xs font-normal text-muted-foreground md:hidden">{index + 1}</span>
            {item.asset.assetName}
          </span>
          <span className="shrink-0 font-mono text-sm tabular-nums md:hidden">
            {item.value != null ? money(item.value) : "—"}
          </span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {item.asset.isDeleted ? (
            <span className="font-mono">{item.inventoryNo}</span>
          ) : (
            <Link
              href={`/asset/${encodeURIComponent(item.asset.assetNum)}`}
              className="font-mono underline-offset-4 hover:text-foreground hover:underline"
            >
              {item.inventoryNo}
            </Link>
          )}
          {codes.length > 0 && <span className="font-mono">{codes.join(" · ")}</span>}
        </div>
      </div>

      {/* What it is and why, in Dhivehi as NL01 prints them */}
      <div className="min-w-0 space-y-1.5 md:space-y-0">
        <DvCell label="Item" text={item.nameDv} />
        <DvCell label="Reason" text={item.reason} muted small />
      </div>
      <div className="md:hidden">
        <DvCell label="In use" text={known(item.usageDv) ? item.usageDv : ""} empty="Unknown" small />
      </div>

      {/* Value, with how long the asset was in use beneath it */}
      <div className="hidden text-right md:block">
        <div className="font-mono text-sm tabular-nums">
          {item.value != null ? money(item.value) : <span className="text-muted-foreground/60">—</span>}
        </div>
        <div className="mt-0.5 text-[11px] text-muted-foreground">
          {known(item.usageDv) ? (
            <>
              in use{" "}
              <span dir="rtl" className="font-faruma text-[12px] text-foreground/80">
                {item.usageDv}
              </span>
            </>
          ) : (
            "years in use unknown"
          )}
        </div>
      </div>
    </li>
  );
}

// A Dhivehi value in its column; on phones it carries its own label.
function DvCell({
  label,
  text,
  muted,
  small,
  empty = "Not entered",
}: {
  label: string;
  text: string;
  muted?: boolean;
  small?: boolean;
  empty?: string;
}) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 md:block md:text-right">
      <span className="text-[11px] text-muted-foreground md:hidden">{label}</span>
      {text ? (
        <span
          dir="rtl"
          className={cn(
            "font-faruma leading-7",
            small ? "text-[13px]" : "text-[15px]",
            muted && "text-muted-foreground",
          )}
        >
          {text}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground/60">{empty}</span>
      )}
    </div>
  );
}
