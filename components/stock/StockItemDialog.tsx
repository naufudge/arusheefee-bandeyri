"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const whole = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);

/** Add a stock item (with what's on hand now), or rename one and set its reorder level. */
export function StockItemDialog({
  trigger,
  item,
}: {
  trigger: React.ReactNode;
  item?: { id: string; name: string; reorderLevel: number | null; updatedAt: string };
}) {
  const isEdit = Boolean(item);
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [reorder, setReorder] = useState("");
  const [opening, setOpening] = useState("");
  // The version the dialog opened at: a save after someone else's is refused.
  const [loadedAt, setLoadedAt] = useState<string | null>(null);

  function onOpenChange(next: boolean) {
    if (next) {
      setName(item?.name ?? "");
      setLoadedAt(item?.updatedAt ?? null);
      setReorder(item?.reorderLevel != null ? String(item.reorderLevel) : "");
      setOpening("");
    }
    setOpen(next);
  }

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: trpc.stock.list.queryKey() });
    queryClient.invalidateQueries({ queryKey: trpc.stock.options.queryKey() });
    if (item) queryClient.invalidateQueries({ queryKey: trpc.stock.get.queryKey({ id: item.id }) });
  };
  const onError = (err: { message: string }) => toast({ title: "Could not save", description: err.message });
  const createMutation = useMutation(
    trpc.stock.create.mutationOptions({
      onSuccess: ({ id }) => {
        toast({ title: "Stock item added" });
        refresh();
        setOpen(false);
        router.push(`/stock/${id}`);
      },
      onError,
    }),
  );
  const updateMutation = useMutation(
    trpc.stock.update.mutationOptions({
      onSuccess: () => {
        toast({ title: "Stock item updated" });
        refresh();
        setOpen(false);
      },
      onError,
    }),
  );
  const saving = createMutation.isPending || updateMutation.isPending;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return toast({ title: "Enter the item name" });
    const reorderLevel = reorder.trim() === "" ? null : whole(reorder);
    if (reorder.trim() !== "" && reorderLevel === null) return toast({ title: "Reorder level must be a whole number" });
    if (item) {
      if (!loadedAt) return;
      updateMutation.mutate({ id: item.id, name: name.trim(), reorderLevel, loadedAt });
      return;
    }
    const openingQuantity = opening.trim() === "" ? 0 : whole(opening);
    if (openingQuantity === null) return toast({ title: "Quantity on hand must be a whole number" });
    createMutation.mutate({ name: name.trim(), reorderLevel, openingQuantity });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <form onSubmit={submit}>
          <div className="border-b px-6 py-5">
            <div className={LABEL}>{isEdit ? "Edit" : "New"}</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">
              {isEdit ? "Edit stock item" : "Add a stock item"}
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              {isEdit
                ? "Rename the item or change the level at which it needs reordering. Quantities change through movements."
                : "Name the item and record how many are on hand now."}
            </DialogDescription>
          </div>
          <div className="grid gap-5 px-6 py-6">
            <label className="grid gap-1.5">
              <span className={LABEL}>Item name</span>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. A4 Paper" maxLength={200} className="h-9" autoFocus />
            </label>
            <div className="grid grid-cols-2 gap-4">
              {!isEdit && (
                <label className="grid gap-1.5">
                  <span className={LABEL}>On hand now</span>
                  <Input value={opening} onChange={(e) => setOpening(e.target.value)} inputMode="numeric" placeholder="0" className="h-9 text-right font-mono tabular-nums" />
                </label>
              )}
              <label className="grid gap-1.5">
                <span className={LABEL}>
                  Reorder level <span className="ml-1 normal-case tracking-normal">(optional)</span>
                </span>
                <Input value={reorder} onChange={(e) => setReorder(e.target.value)} inputMode="numeric" placeholder="—" className="h-9 text-right font-mono tabular-nums" />
              </label>
            </div>
            <p className="-mt-2 text-xs text-muted-foreground">
              At or below the reorder level, the item is flagged as low stock.
            </p>
          </div>
          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "Saving…" : isEdit ? "Save changes" : "Add item"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
