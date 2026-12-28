"use client";

import React from "react";
import Link from "next/link";
import { format } from "date-fns";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Circle, FileCheck2, Hash, PackageCheck, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { AttachmentSection } from "@/components/attachments/AttachmentSection";
import { ReceivePurchaseOrderDialog } from "./ReceivePurchaseOrderDialog";
import { StageActivity } from "./StageActivity";
import { StageSection } from "./StageSection";
import { PoNumberDialog, ReasonDialog, linkedPvsNote } from "./po-dialogs";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { PO_FILE_TYPES, receivedPerLine } from "@/lib/procurement";
import type { ProcurementSummary } from "./types";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";
const ACCEPT = "application/pdf,image/png,image/jpeg";
// This stage's events; the Bandeyri stage shows its own.
const PO_KINDS = new Set(["PO_NUMBER_CHANGED", "PO_RECEIVED", "PO_RECEIPT_UNDONE", "PAYMENT_REQUEST_CLOSED"]);

/**
 * The purchase order stage: its number, the PO and invoice files, and the
 * receipt. Receiving (with its document number) receives a stock purchase
 * into stock and raises a payment request for Budget staff.
 */
export function PurchaseOrderSection({
  p,
  index,
  ongoing,
  canManage,
  canReceive,
}: {
  p: ProcurementSummary;
  index: number;
  ongoing: boolean;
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
    <StageSection
      index={index}
      icon={FileCheck2}
      title="Purchase order"
      state={p.progress.stages.purchaseOrder}
      ongoing={ongoing}
      badges={
        <>
          {p.poNum && <span className="font-mono text-sm">{p.poNum}</span>}
          <PoStatePill state={received ? "received" : p.poNum ? "awaiting" : "none"} />
        </>
      }
      summary={received && `${format(new Date(p.poReceivedAt!), "d MMM yyyy")} · document ${p.poReceivingDocNum}`}
      actions={
        <>
          {canManage && !received && (
            <ProcurementPoNumberDialog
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
        </>
      }
    >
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

      <StageActivity events={p.events.filter((e) => PO_KINDS.has(e.kind))} />
    </StageSection>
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

/** Sets, changes or (left blank) removes the PO number. */
function ProcurementPoNumberDialog({ procurementId, poNum, trigger }: { procurementId: string; poNum: string | null; trigger: React.ReactNode }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const mutation = useMutation(trpc.procurement.setPurchaseOrder.mutationOptions());
  return (
    <PoNumberDialog
      poNum={poNum}
      trigger={trigger}
      description="PVs with this PO number are added to the procurement."
      pending={mutation.isPending}
      onSave={(po, done) =>
        mutation.mutate(
          { id: procurementId, poNum: po },
          {
            onSuccess: ({ linkedPvs }) => {
              toast({ title: po ? "PO number saved" : "PO number removed", description: linkedPvsNote(linkedPvs, po ?? "") });
              queryClient.invalidateQueries({ queryKey: trpc.procurement.getById.queryKey({ id: procurementId }) });
              queryClient.invalidateQueries({ queryKey: trpc.procurement.list.queryKey() });
              // PVs that joined by PO number change their own pages too.
              if (linkedPvs > 0) queryClient.invalidateQueries({ queryKey: trpc.pv.pathKey() });
              done();
            },
            onError: (err) => toast({ title: "Could not save the PO number", description: err.message }),
          },
        )
      }
    />
  );
}

/** Undoes the receipt, with a reason; a stock purchase's stock comes back out. */
function UndoReceiptDialog({ procurementId, isStock, trigger }: { procurementId: string; isStock: boolean; trigger: React.ReactNode }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const mutation = useMutation(trpc.procurement.undoReceive.mutationOptions());
  return (
    <ReasonDialog
      eyebrow="Purchase order"
      title="Undo receipt"
      description={`The PO goes back to awaiting delivery and its payment request is withdrawn.${isStock ? " What it received into stock is taken back out." : ""}`}
      placeholder="e.g. Wrong receiving document number"
      confirmLabel="Undo receipt"
      busyLabel="Undoing…"
      pending={mutation.isPending}
      trigger={trigger}
      onConfirm={(reason, done) =>
        mutation.mutate(
          { id: procurementId, reason },
          {
            onSuccess: () => {
              toast({ title: "Receipt undone", description: "The payment request is withdrawn." });
              queryClient.invalidateQueries({ queryKey: trpc.procurement.getById.queryKey({ id: procurementId }) });
              queryClient.invalidateQueries({ queryKey: trpc.procurement.list.queryKey() });
              queryClient.invalidateQueries({ queryKey: trpc.stock.list.queryKey() });
              queryClient.invalidateQueries({ queryKey: trpc.stock.options.queryKey() });
              queryClient.invalidateQueries({ queryKey: trpc.approvals.pendingCount.queryKey() });
              queryClient.invalidateQueries({ queryKey: trpc.approvals.pending.queryKey() });
              done();
            },
            onError: (err) => toast({ title: "Could not undo the receipt", description: err.message }),
          },
        )
      }
    />
  );
}
