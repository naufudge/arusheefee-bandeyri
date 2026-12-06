"use client";

import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const whole = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Sets an item to the quantity actually counted, recording the difference and why. */
export function AdjustStockDialog({
  trigger,
  item,
}: {
  trigger: React.ReactNode;
  item: { id: string; name: string; quantity: number };
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [counted, setCounted] = useState("");
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");

  function onOpenChange(next: boolean) {
    if (next) {
      setCounted(String(item.quantity));
      setDate(today());
      setReason("");
    }
    setOpen(next);
  }

  const adjustMutation = useMutation(
    trpc.stock.adjust.mutationOptions({
      onSuccess: ({ quantity }) => {
        toast({ title: "Stock adjusted", description: `${item.name} is now ${quantity}.` });
        queryClient.invalidateQueries({ queryKey: trpc.stock.get.queryKey({ id: item.id }) });
        queryClient.invalidateQueries({ queryKey: trpc.stock.list.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.stock.options.queryKey() });
        setOpen(false);
      },
      onError: (err) => toast({ title: "Could not adjust", description: err.message }),
    }),
  );

  const value = whole(counted);
  const diff = value === null ? null : value - item.quantity;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (value === null) return toast({ title: "Enter the counted quantity as a whole number" });
    if (diff === 0) return toast({ title: "No change", description: `${item.name} is already at ${item.quantity}.` });
    if (!reason.trim()) return toast({ title: "Give a reason for the adjustment" });
    adjustMutation.mutate({ id: item.id, counted: value, date: new Date(`${date}T00:00:00Z`), reason: reason.trim() });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <form onSubmit={submit}>
          <div className="border-b px-6 py-5">
            <div className={LABEL}>Adjustment</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">Adjust {item.name}</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              Set the quantity to what&apos;s actually on the shelf. The difference is recorded with your reason.
            </DialogDescription>
          </div>
          <div className="grid gap-5 px-6 py-6">
            <div className="grid grid-cols-2 gap-4">
              <label className="grid gap-1.5">
                <span className={LABEL}>Counted</span>
                <Input value={counted} onChange={(e) => setCounted(e.target.value)} inputMode="numeric" className="h-9 text-right font-mono tabular-nums" autoFocus />
              </label>
              <label className="grid gap-1.5">
                <span className={LABEL}>As at</span>
                <Input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className="h-9" required />
              </label>
            </div>
            <p className="-mt-2 text-xs tabular-nums text-muted-foreground">
              Recorded: {item.quantity}
              {diff !== null && diff !== 0 && (
                <span className={diff > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>
                  {" "}
                  ({diff > 0 ? "+" : "−"}
                  {Math.abs(diff)})
                </span>
              )}
            </p>
            <label className="grid gap-1.5">
              <span className={LABEL}>Reason</span>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Damaged in storage" maxLength={500} className="h-9" />
            </label>
          </div>
          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
              Cancel
            </button>
            <button
              type="submit"
              disabled={adjustMutation.isPending}
              className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {adjustMutation.isPending ? "Saving…" : "Record adjustment"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
