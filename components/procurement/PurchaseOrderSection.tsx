"use client";

import React, { useId, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Circle, FileCheck2, Hash, History, PackageCheck, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { AttachmentSection } from "@/components/attachments/AttachmentSection";
import { ApprovalTimeline } from "@/components/approval/ApprovalTimeline";
import { DisclosureButton } from "@/components/fiyes/FormEntries";
import { ReceivePurchaseOrderDialog } from "./ReceivePurchaseOrderDialog";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { PO_FILE_TYPES, receivedPerLine } from "@/lib/procurement";
import type { ProcurementSummary } from "./types";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";
const ACCEPT = "application/pdf,image/png,image/jpeg";

/**
 * The purchase order stage: its number, the PO and invoice files, and the
 * receipt. Receiving (with its document number) receives a stock purchase
 * into stock and raises a payment request for Budget staff.
 */
export function PurchaseOrderSection({
  p,
  index,
  canManage,
  canReceive,
}: {
  p: ProcurementSummary;
  index: number;
  canManage: boolean;
  canReceive: boolean;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.procurement.getById.queryKey({ id: p.id }) });

  const received = Boolean(p.poReceivedAt);
  const lines = p.gsrForm?.items ?? [];
  const checklist = [
    { label: "PO number", done: Boolean(p.poNum) },
    { label: "PO file", done: p.poFileCount > 0 },
    { label: "Invoice", done: p.invoiceCount > 0 },
    ...(p.isStock ? [{ label: "Requisition (GSR)", done: lines.length > 0 }] : []),
  ];
  const ready = checklist.every((c) => c.done);
  const lastOf = (kind: string) => [...p.events].reverse().find((e) => e.kind === kind);
  const receivedBy = lastOf("PO_RECEIVED")?.actor.name;
  const closedReason = p.paymentRequest === "closed" ? lastOf("PAYMENT_REQUEST_CLOSED")?.comment : null;

  return (
    <section className="rounded-md border bg-card">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
        <span className="font-mono text-xs text-muted-foreground">{index + 1}</span>
        <FileCheck2 className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Purchase order</h2>
        {p.poNum && <span className="font-mono text-sm">{p.poNum}</span>}
        <PoStatePill state={received ? "received" : p.poNum ? "awaiting" : "none"} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canManage && !received && (
            <PoNumberDialog
              procurementId={p.id}
              poNum={p.poNum}
              trigger={
                <button type="button" className={BUTTON}>
                  <Hash className="size-3.5" />
                  {p.poNum ? "Change PO number" : "Set PO number"}
                </button>
              }
            />
          )}
          {canReceive && !received && p.poNum && (
            ready ? (
              <ReceivePurchaseOrderDialog
                procurementId={p.id}
                poNum={p.poNum}
                isStock={p.isStock}
                isAsset={p.isAsset}
                lines={lines}
                receipts={p.stockReceipts}
                trigger={
                  <button type="button" className={cn(BUTTON, "border-foreground bg-foreground text-background hover:bg-foreground/90")}>
                    <PackageCheck className="size-3.5" />
                    Mark received
                  </button>
                }
              />
            ) : (
              <button type="button" disabled className={BUTTON} title="Complete the checklist first">
                <PackageCheck className="size-3.5" />
                Mark received
              </button>
            )
          )}
          {/* Not once a PV exists or register entries were made from it (the server refuses too). */}
          {canReceive && received && p.pvs.length === 0 && !p.assets.some((a) => a.assetCreationFormId) && (
            <UndoReceiptDialog
              procurementId={p.id}
              isStock={p.isStock}
              trigger={
                <button type="button" className={BUTTON}>
                  <Undo2 className="size-3.5" />
                  Undo receipt
                </button>
              }
            />
          )}
        </div>
      </header>

      {received ? (
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-b bg-emerald-50/50 px-4 py-3 text-sm dark:bg-emerald-900/10 sm:px-5">
          <span>
            Received <span className="font-medium">{format(new Date(p.poReceivedAt!), "d MMM yyyy")}</span>
          </span>
          <span>
            Receiving document <span className="font-mono font-medium">{p.poReceivingDocNum}</span>
          </span>
          {receivedBy && <span className="text-muted-foreground">by {receivedBy}</span>}
          <span className="text-muted-foreground">
            {p.paymentRequest === "open"
              ? "Payment requested · waiting for a PV"
              : p.paymentRequest === "closed"
                ? `Payment request closed${closedReason ? `: ${closedReason}` : ""}`
                : "PV raised"}
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 text-xs sm:px-5">
          <span className={LABEL}>To receive</span>
          {checklist.map((c) => (
            <span key={c.label} className={cn("inline-flex items-center gap-1.5", c.done ? "text-foreground" : "text-muted-foreground")}>
              {c.done ? <Check className="size-3.5 text-emerald-600" /> : <Circle className="size-3.5" />}
              {c.label}
            </span>
          ))}
          <span className="text-muted-foreground">Receiving raises a payment request for Budget staff.</span>
        </div>
      )}

      <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-2">
        <AttachmentSection
          referenceType={PO_FILE_TYPES.po}
          referenceId={p.id}
          title="Purchase order"
          accept={ACCEPT}
          descriptionPlaceholder="Description (optional)"
          canAdd={canManage}
          canDelete={canManage && !received}
          onChange={refresh}
        />
        <AttachmentSection
          referenceType={PO_FILE_TYPES.invoice}
          referenceId={p.id}
          title="Invoices"
          accept={ACCEPT}
          descriptionPlaceholder="Invoice number (optional)"
          canAdd={canManage}
          canDelete={canManage && !received}
          onChange={refresh}
        />
      </div>

      {p.isStock && <StockLines p={p} />}

      {p.events.length > 0 && <Activity events={p.events} />}
    </section>
  );
}

// Collapsed by default: the state above already says where the PO stands.
function Activity({ events }: { events: ProcurementSummary["events"] }) {
  const [shown, setShown] = useState(false);
  const bodyId = useId();
  return (
    <div className="border-t px-4 py-3 sm:px-5">
      <DisclosureButton shown={shown} onToggle={() => setShown((s) => !s)} controls={bodyId}>
        <History className="size-4 text-muted-foreground" />
        <span className={LABEL}>Activity</span>
        <span className="text-xs tabular-nums text-muted-foreground">{events.length}</span>
      </DisclosureButton>
      {shown && (
        <div id={bodyId} className="pt-3">
          <ApprovalTimeline events={events} />
        </div>
      )}
    </div>
  );
}

function PoStatePill({ state }: { state: "none" | "awaiting" | "received" }) {
  const look = {
    none: ["No PO yet", "border-border bg-muted/40 text-muted-foreground"],
    awaiting: ["Awaiting delivery", "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-300"],
    received: ["Received", "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-900/20 dark:text-emerald-300"],
  }[state];
  return <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", look[1])}>{look[0]}</span>;
}

// A stock purchase's requisition lines against what was received into stock.
function StockLines({ p }: { p: ProcurementSummary }) {
  const lines = p.gsrForm?.items ?? [];
  const got = receivedPerLine(lines, p.stockReceipts);
  if (lines.length === 0) {
    return (
      <p className="border-t px-4 py-4 text-sm text-muted-foreground sm:px-5">
        Add the requisition (GSR form) first: receiving the PO receives its lines into stock.
      </p>
    );
  }
  return (
    <div className="border-t">
      <div className={cn(LABEL, "px-4 pt-3 sm:px-5")}>Into stock</div>
      <ul className="divide-y">
        {lines.map((l, i) => {
          const done = got[i] >= l.requestedQty;
          return (
            <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm sm:px-5">
              <span className="min-w-0 flex-1 truncate" title={l.particulars}>
                {l.particulars}
                {l.stockItemId && l.stockItemName && l.stockItemName !== l.particulars && (
                  <span className="ml-2 text-xs text-muted-foreground">→ {l.stockItemName}</span>
                )}
              </span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {got[i]} / {l.requestedQty}
              </span>
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                  done
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-900/20 dark:text-emerald-300"
                    : got[i] > 0
                      ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-300"
                      : "border-border bg-muted/40 text-muted-foreground",
                )}
              >
                {done ? "Received" : got[i] > 0 ? "Part received" : p.poReceivedAt ? "Not delivered" : "Awaiting delivery"}
              </span>
            </li>
          );
        })}
      </ul>
      {p.stockReceipts.length > 0 && (
        <div className="border-t bg-muted/20 px-4 py-3 sm:px-5">
          <div className={cn(LABEL, "mb-1.5")}>Stock movements</div>
          <ul className="space-y-1">
            {p.stockReceipts.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 text-xs">
                <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{format(new Date(r.date), "d MMM yyyy")}</span>
                <Link href={`/stock/${encodeURIComponent(r.stockItemId)}`} className="font-medium underline-offset-4 hover:underline">
                  {r.stockItemName}
                </Link>
                <span className={cn("font-mono tabular-nums", r.quantity < 0 && "text-red-700 dark:text-red-400")}>
                  {r.quantity > 0 ? `+${r.quantity}` : r.quantity}
                </span>
                {r.kind === "RECEIPT_REVERSED" && <span className="text-muted-foreground">receipt undone</span>}
                {r.reference && <span className="text-muted-foreground">{r.reference}</span>}
                {r.receivedBy && <span className="text-muted-foreground">by {r.receivedBy}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// "2 PVs with PO 1506260014 were added."
const linkedNote = (count: number, po: string) =>
  count > 0 ? `${count} PV${count === 1 ? "" : "s"} with PO ${po} ${count === 1 ? "was" : "were"} added.` : undefined;

/** Sets, changes or (left blank) removes the PO number. */
function PoNumberDialog({ procurementId, poNum, trigger }: { procurementId: string; poNum: string | null; trigger: React.ReactNode }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");

  const mutation = useMutation(
    trpc.procurement.setPurchaseOrder.mutationOptions({
      onSuccess: ({ linkedPvs }, vars) => {
        toast({ title: vars.poNum ? "PO number saved" : "PO number removed", description: linkedNote(linkedPvs, vars.poNum ?? "") });
        queryClient.invalidateQueries({ queryKey: trpc.procurement.getById.queryKey({ id: procurementId }) });
        queryClient.invalidateQueries({ queryKey: trpc.procurement.list.queryKey() });
        // PVs that joined by PO number change their own pages too.
        if (linkedPvs > 0) queryClient.invalidateQueries({ queryKey: trpc.pv.pathKey() });
        setOpen(false);
      },
      onError: (err) => toast({ title: "Could not save the PO number", description: err.message }),
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setValue(poNum ?? "");
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate({ id: procurementId, poNum: value.trim() || null });
          }}
        >
          <div className="border-b px-6 py-5">
            <div className={LABEL}>Purchase order</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">{poNum ? "Change PO number" : "Set PO number"}</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              PVs with this PO number are added to the procurement.{poNum ? " Leave it blank to remove it." : ""}
            </DialogDescription>
          </div>
          <div className="px-6 py-5">
            <label className="grid gap-1.5">
              <span className={LABEL}>PO number</span>
              <Input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="e.g. 1506260014"
                maxLength={50}
                autoComplete="off"
                autoFocus
                className="h-9 font-mono"
              />
            </label>
          </div>
          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
              Cancel
            </button>
            <button
              type="submit"
              disabled={mutation.isPending || (!value.trim() && !poNum)}
              className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mutation.isPending ? "Saving…" : value.trim() ? "Save PO number" : "Remove PO number"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Undoes the receipt, with a reason; a stock purchase's stock comes back out. */
function UndoReceiptDialog({ procurementId, isStock, trigger }: { procurementId: string; isStock: boolean; trigger: React.ReactNode }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");

  const mutation = useMutation(
    trpc.procurement.undoReceive.mutationOptions({
      onSuccess: () => {
        toast({ title: "Receipt undone", description: "The payment request is withdrawn." });
        queryClient.invalidateQueries({ queryKey: trpc.procurement.getById.queryKey({ id: procurementId }) });
        queryClient.invalidateQueries({ queryKey: trpc.procurement.list.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.stock.list.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.stock.options.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.approvals.pendingCount.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.approvals.pending.queryKey() });
        setOpen(false);
      },
      onError: (err) => toast({ title: "Could not undo the receipt", description: err.message }),
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setReason("");
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return toast({ title: "Give a reason" });
            mutation.mutate({ id: procurementId, reason: reason.trim() });
          }}
        >
          <div className="border-b px-6 py-5">
            <div className={LABEL}>Purchase order</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">Undo receipt</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              The PO goes back to awaiting delivery and its payment request is withdrawn.
              {isStock ? " What it received into stock is taken back out." : ""}
            </DialogDescription>
          </div>
          <div className="px-6 py-5">
            <label className="grid gap-1.5">
              <span className={LABEL}>Reason</span>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                placeholder="e.g. Wrong receiving document number"
                className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </label>
          </div>
          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
              Cancel
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mutation.isPending ? "Undoing…" : "Undo receipt"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
