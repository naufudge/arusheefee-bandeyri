"use client";

import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Images, Loader2, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTRPC } from "@/lib/trpc";
import { useToast } from "@/hooks/use-toast";
import type { NeelanDetail } from "./types";

/** The five steps of a neelan form, with when each was done. */
export function NeelanTracker({ form }: { form: NeelanDetail }) {
  const steps = [
    { label: "Prepared", at: form.submittedAt },
    { label: "Checked", at: form.checkedAt },
    { label: "FE approval", at: form.feApprovedAt },
    { label: "Sent for neelan", at: form.sentAt },
    { label: "Completed", at: form.completedAt },
  ];
  const current = steps.findIndex((s) => !s.at);
  return (
    <ol className="grid grid-cols-5 gap-1 sm:gap-2">
      {steps.map((s, i) => {
        const done = Boolean(s.at);
        const active = i === current;
        return (
          <li key={s.label} className="min-w-0">
            <div
              className={cn(
                "h-1.5 rounded-full",
                done ? "bg-emerald-500" : active ? "bg-amber-400" : "bg-muted",
              )}
            />
            <div className="mt-2 flex items-center gap-1 text-[11px] font-medium sm:text-xs">
              {done && <Check className="size-3 shrink-0 text-emerald-600" />}
              <span className={cn("truncate", !done && !active && "text-muted-foreground")}>{s.label}</span>
            </div>
            <div className="hidden text-[11px] tabular-nums text-muted-foreground sm:block">
              {s.at ? new Date(s.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : active ? "Next" : ""}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The lot number, editable at any stage (it may come from the portal). */
export function LotNumberButton({ num, lotNumber, canEdit }: { num: string; lotNumber: string | null; canEdit: boolean }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(lotNumber ?? "");
  const save = useMutation(
    trpc.neelan.setLotNumber.mutationOptions({
      onSuccess: () => {
        toast({ title: "Lot number saved" });
        setOpen(false);
        queryClient.invalidateQueries({ queryKey: trpc.neelan.pathKey() });
      },
      onError: (err) => toast({ title: "Could not save", description: err.message }),
    }),
  );

  return (
    <>
      <span className="inline-flex items-center gap-1.5">
        Lot{" "}
        {lotNumber ? (
          <span className="font-mono text-foreground">{lotNumber}</span>
        ) : (
          <span className="text-muted-foreground/70">not set</span>
        )}
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              setValue(lotNumber ?? "");
              setOpen(true);
            }}
            aria-label="Edit lot number"
            className="rounded p-0.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <Pencil className="size-3" />
          </button>
        )}
      </span>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm gap-0 p-0 sm:rounded-md">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate({ num, lotNumber: value.trim() });
            }}
          >
            <div className="border-b px-6 py-5">
              <DialogTitle className="text-lg font-semibold tracking-tight">Lot number</DialogTitle>
              <DialogDescription className="mt-1 text-sm text-muted-foreground">
                Printed on NL01. Changes after the form is sent are recorded on its timeline.
              </DialogDescription>
            </div>
            <div className="px-6 py-5">
              <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} maxLength={100} className="font-mono" placeholder="Leave blank for none" />
            </div>
            <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
              <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
                Cancel
              </button>
              <button
                type="submit"
                disabled={save.isPending}
                className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:opacity-50"
              >
                {save.isPending ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-").trim();

/**
 * Every asset's photos in one zip, named by row and inventory number, for
 * uploading to the neelan portal.
 */
export function DownloadNeelanPhotos({ form }: { form: NeelanDetail }) {
  const { toast } = useToast();
  const [progress, setProgress] = useState<string | null>(null);
  const total = form.items.reduce((n, it) => n + it.photos.length, 0);
  if (total === 0) return null;

  const download = async () => {
    if (progress) return;
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      let done = 0;
      for (const [i, it] of form.items.entries()) {
        for (const [k, photo] of it.photos.entries()) {
          setProgress(`${++done} of ${total}`);
          const res = await fetch(`/api/attachment/${photo.id}`);
          if (!res.ok) throw new Error(`A photo of ${it.inventoryNo} couldn't be fetched.`);
          const ext = (res.headers.get("content-type") ?? "").includes("png") ? "png" : "jpg";
          const suffix = it.photos.length > 1 ? `-${k + 1}` : "";
          zip.file(`${i + 1} ${safeName(it.inventoryNo)}${suffix}.${ext}`, await res.blob());
        }
      }
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${form.num} photos.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({ title: "Could not download the photos", description: err instanceof Error ? err.message : String(err) });
    } finally {
      setProgress(null);
    }
  };

  return (
    <button
      type="button"
      onClick={download}
      disabled={progress !== null}
      className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted disabled:opacity-60"
    >
      {progress ? <Loader2 className="size-4 animate-spin" /> : <Images className="size-4" />}
      {progress ? `Photos ${progress}` : "Photos (.zip)"}
    </button>
  );
}
