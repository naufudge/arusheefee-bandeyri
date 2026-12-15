"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { receivedPerLine } from "@/lib/procurement";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const NEW = "__new__";

type Line = { id: string; particulars: string; requestedQty: number; stockItemId: string | null };
type Draft = { choice: string; newName: string; reorderLevel: string; qty: string };

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const whole = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);

/**
 * Marks a purchase order received: the date and the receiving document's
 * number. A stock purchase also receives its GSR lines into stock, each
 * into an existing item or a new one, starting at what's outstanding.
 */
export function ReceivePurchaseOrderDialog({
  procurementId,
  poNum,
  isStock,
  isAsset,
  lines,
  receipts,
  trigger,
}: {
  procurementId: string;
  poNum: string;
  isStock: boolean;
  isAsset: boolean;
  lines: Line[];
  receipts: { stockItemId: string; quantity: number }[];
  trigger: React.ReactNode;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [docNum, setDocNum] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const received = receivedPerLine(lines, receipts);

  const { data: items } = useQuery({ ...trpc.stock.options.queryOptions(), enabled: open && isStock });
  const options = (items ?? []).map((i) => ({ value: i.id, label: i.name, hint: `${i.quantity} in stock` }));

  function onOpenChange(next: boolean) {
    if (next) {
      setDate(today());
      setDocNum("");
      setDrafts(
        lines.map((l, i) => ({
          choice: l.stockItemId ?? NEW,
          newName: l.particulars,
          reorderLevel: "",
          qty: String(Math.max(0, l.requestedQty - received[i])),
        })),
      );
    }
    setOpen(next);
  }

  const set = (i: number, patch: Partial<Draft>) => setDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const receiveMutation = useMutation(
    trpc.procurement.receive.mutationOptions({
      onSuccess: ({ received: n, registered: r }) => {
        toast({
          title: "Purchase order received",
          description:
            (isStock ? `${n} ${n === 1 ? "line" : "lines"} added to stock. ` : "") +
            (r > 0 ? `${r} asset register ${r === 1 ? "entry" : "entries"} added. ` : "") +
            "Budget staff have a payment request.",
        });
        if (r > 0) {
          queryClient.invalidateQueries({ queryKey: trpc.asset.pathKey() });
          queryClient.invalidateQueries({ queryKey: trpc.assetCreation.pathKey() });
        }
        queryClient.invalidateQueries({ queryKey: trpc.procurement.getById.queryKey({ id: procurementId }) });
        queryClient.invalidateQueries({ queryKey: trpc.procurement.list.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.stock.list.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.stock.options.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.approvals.pendingCount.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.approvals.pending.queryKey() });
        setOpen(false);
      },
      onError: (err) => toast({ title: "Could not receive", description: err.message }),
    }),
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!docNum.trim()) return toast({ title: "Enter the receiving document number" });
    const out = [];
    if (isStock) {
      for (const [i, d] of drafts.entries()) {
        const qty = whole(d.qty);
        if (qty === null) return toast({ title: "Check the quantities", description: `Line ${i + 1}: use a whole number, 0 or more.` });
        if (qty === 0) continue;
        if (d.choice === NEW) {
          if (!d.newName.trim()) return toast({ title: "Name the new item", description: `Line ${i + 1} needs a stock item name.` });
          const level = d.reorderLevel.trim() === "" ? null : whole(d.reorderLevel);
          if (d.reorderLevel.trim() !== "" && level === null) {
            return toast({ title: "Check the reorder level", description: `Line ${i + 1}: use a whole number.` });
          }
          out.push({ gsrItemId: lines[i].id, newItem: { name: d.newName.trim(), reorderLevel: level }, quantity: qty });
        } else {
          out.push({ gsrItemId: lines[i].id, stockItemId: d.choice, quantity: qty });
        }
      }
      if (out.length === 0) return toast({ title: "Nothing delivered?", description: "Enter a quantity received for at least one line." });
    }
    receiveMutation.mutate({
      id: procurementId,
      date: new Date(`${date}T00:00:00Z`),
      receivingDocNum: docNum.trim(),
      lines: isStock ? out : undefined,
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className={`max-h-[90vh] gap-0 overflow-y-auto p-0 sm:rounded-md ${isStock ? "max-w-3xl" : "max-w-lg"}`}>
        <form onSubmit={submit}>
          <div className="border-b px-6 py-5">
            <div className={LABEL}>Purchase order · PO {poNum}</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">Mark received</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              {isStock
                ? "Enter the receiving document and what was delivered against each requisition line; it goes into stock. "
                : "Enter the receiving document for the delivery. "}
              {isAsset && "Completed asset creation forms get their asset register entries. "}
              Budget staff then get a payment request.
            </DialogDescription>
          </div>

          <div className="grid gap-4 border-b px-6 py-4 sm:grid-cols-2">
            <label className="grid gap-1.5">
              <span className={LABEL}>Received on</span>
              <Input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className="h-9" required />
            </label>
            <label className="grid gap-1.5">
              <span className={LABEL}>Receiving document no.</span>
              <Input
                value={docNum}
                onChange={(e) => setDocNum(e.target.value)}
                placeholder="e.g. GRN 2026/041"
                maxLength={50}
                autoComplete="off"
                className="h-9 font-mono"
                required
              />
            </label>
          </div>

          {isStock && (
            <ul className="divide-y">
              {lines.map((line, i) => {
                const d = drafts[i];
                if (!d) return null;
                const outstanding = Math.max(0, line.requestedQty - received[i]);
                const qty = whole(d.qty);
                return (
                  <li key={line.id} className="grid gap-3 px-6 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)_6.5rem] sm:items-start">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium" title={line.particulars}>
                        {line.particulars}
                      </div>
                      <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                        Requested {line.requestedQty}
                        {received[i] > 0 ? ` · received ${received[i]}` : ""}
                      </div>
                    </div>
                    <div className="grid gap-2">
                      <SearchableSelect
                        modal
                        value={d.choice}
                        onValueChange={(v) => set(i, { choice: v })}
                        options={[{ value: NEW, label: "New stock item" }, ...options]}
                        placeholder="Stock item"
                        searchPlaceholder="Search stock items…"
                        emptyMessage="No stock items yet"
                        aria-label={`Stock item for ${line.particulars}`}
                        className="h-9 text-sm"
                        contentClassName="w-[min(20rem,85vw)]"
                      />
                      {d.choice === NEW && (
                        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
                          <Input value={d.newName} onChange={(e) => set(i, { newName: e.target.value })} aria-label="New item name" placeholder="Item name" maxLength={200} className="h-9 text-sm" />
                          <Input value={d.reorderLevel} onChange={(e) => set(i, { reorderLevel: e.target.value })} inputMode="numeric" aria-label="Reorder level" placeholder="Reorder" className="h-9 text-right font-mono text-sm tabular-nums" />
                        </div>
                      )}
                    </div>
                    <div className="grid gap-1">
                      <Input
                        value={d.qty}
                        onChange={(e) => set(i, { qty: e.target.value })}
                        inputMode="numeric"
                        aria-label={`Quantity received of ${line.particulars}`}
                        className="h-9 text-right font-mono tabular-nums"
                      />
                      {qty !== null && qty > outstanding && (
                        <span className="text-[11px] text-amber-700 dark:text-amber-400">More than requested</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
              Cancel
            </button>
            <button
              type="submit"
              disabled={receiveMutation.isPending}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <PackageCheck className="size-4" />
              {receiveMutation.isPending ? "Receiving…" : "Mark received"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
