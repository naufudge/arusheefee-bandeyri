"use client";

import React, { useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Circle,
  FileCheck2,
  FileSignature,
  Hash,
  Link2,
  NotebookPen,
  PackageCheck,
  Plus,
  ReceiptText,
  ScrollText,
  Undo2,
  Unlink,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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
import { Input } from "@/components/ui/input";
import { AttachmentSection } from "@/components/attachments/AttachmentSection";
import { StatusPill } from "@/components/approval/StatusPill";
import { StageActivity } from "@/components/procurement/StageActivity";
import { PoNumberDialog, ReasonDialog, linkedPvsNote } from "@/components/procurement/po-dialogs";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { RECURRING_FILE_TYPES } from "@/lib/recurring-payment";
import { formatNumberWithCommas } from "@/utils/helpers";
import { AgreementEndPill, BUTTON, LABEL, Pill, requestText, type PeriodDetail } from "./bits";
import { LinkPvDialog } from "./LinkPvDialog";

const ACCEPT = "application/pdf,image/png,image/jpeg";
const PO_KINDS = new Set(["PO_NUMBER_CHANGED", "PO_RECEIVED", "PO_RECEIPT_UNDONE"]);
const REQUEST_KINDS = new Set(["PAYMENT_REQUESTED", "PAYMENT_REQUEST_WITHDRAWN", "PAYMENT_REQUEST_CLOSED"]);

/** Refreshes the payment after a change (its stages and request follow its files). */
function useRefresh() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: trpc.recurringPayment.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.approvals.pendingCount.queryKey() });
    queryClient.invalidateQueries({ queryKey: trpc.approvals.pending.queryKey() });
  };
}

function StageHeader({
  index,
  icon: Icon,
  title,
  children,
}: {
  index: number;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
      <span className="font-mono text-xs text-muted-foreground">{index + 1}</span>
      <Icon className="size-4 text-muted-foreground" />
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </header>
  );
}

/** The recurring payment's agreement, read-only here (managed on its page). */
export function AgreementStage({ p, index }: { p: PeriodDetail; index: number }) {
  const uploaded = p.recurringPayment.agreementCount > 0;
  return (
    <section className="rounded-md border bg-card">
      <StageHeader index={index} icon={FileSignature} title="Agreement">
        {uploaded ? <Pill tone="done">On file</Pill> : <Pill tone="active">Not uploaded</Pill>}
        <AgreementEndPill endsOn={p.recurringPayment.agreementEndsOn} />
        <Link
          href={`/recurring-payment/${encodeURIComponent(p.recurringPayment.id)}`}
          className="text-[11px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {uploaded ? "Managed on the recurring payment" : "Upload it on the recurring payment"}
        </Link>
      </StageHeader>
      {uploaded ? (
        <div className="p-4 sm:p-5">
          <AttachmentSection
            referenceType={RECURRING_FILE_TYPES.agreement}
            referenceId={p.recurringPayment.id}
            title="Agreement"
            canAdd={false}
            canDelete={false}
          />
        </div>
      ) : (
        <p className="px-4 py-3 text-xs text-muted-foreground sm:px-5">
          This recurring payment has an agreement, but it isn&apos;t uploaded yet. Its PVs carry it once it is.
        </p>
      )}
    </section>
  );
}

/** The invoice or internal memo stage: done once a file is uploaded. */
export function DocStage({
  p,
  index,
  kind,
  canManage,
}: {
  p: PeriodDetail;
  index: number;
  kind: "invoice" | "memo";
  canManage: boolean;
}) {
  const refresh = useRefresh();
  const count = kind === "invoice" ? p.files.invoice : p.files.memo;
  // Fixed once received (a PO payment) or once a PV has joined (without a PO).
  const fixed = p.poRequired ? Boolean(p.poReceivedAt) : p.pvs.length > 0;
  return (
    <section className="rounded-md border bg-card">
      <StageHeader index={index} icon={kind === "invoice" ? ReceiptText : NotebookPen} title={kind === "invoice" ? "Invoice" : "Internal memo"}>
        <Pill tone={count > 0 ? "done" : "idle"}>{count > 0 ? "Uploaded" : "Awaiting upload"}</Pill>
        {!p.poRequired && count === 0 && (
          <span className="text-[11px] text-muted-foreground">Sent for payment once every required document is in</span>
        )}
      </StageHeader>
      <div className="p-4 sm:p-5">
        <AttachmentSection
          referenceType={kind === "invoice" ? RECURRING_FILE_TYPES.invoice : RECURRING_FILE_TYPES.memo}
          referenceId={p.id}
          title={kind === "invoice" ? "Invoices" : "Internal memo"}
          accept={ACCEPT}
          descriptionPlaceholder={kind === "invoice" ? "Invoice number (optional)" : "Description (optional)"}
          canAdd={canManage}
          canDelete={canManage && !fixed}
          onChange={refresh}
        />
      </div>
    </section>
  );
}

/** The purchase order: its number and file, and the receipt (which requests payment). */
export function PoStage({
  p,
  index,
  canManage,
  canReceive,
}: {
  p: PeriodDetail;
  index: number;
  canManage: boolean;
  canReceive: boolean;
}) {
  const trpc = useTRPC();
  const { toast } = useToast();
  const refresh = useRefresh();
  const received = Boolean(p.poReceivedAt);
  const checklist = [
    { label: "PO number", done: Boolean(p.poNum) },
    { label: "PO file", done: p.files.po > 0 },
    ...(p.invoiceRequired ? [{ label: "Invoice", done: p.files.invoice > 0 }] : []),
    ...(p.memoRequired ? [{ label: "Internal memo", done: p.files.memo > 0 }] : []),
  ];
  const ready = checklist.every((c) => c.done);
  const receivedBy = [...p.events].reverse().find((e) => e.kind === "PO_RECEIVED")?.actor.name;

  const setPo = useMutation(trpc.recurringPayment.setPurchaseOrder.mutationOptions());
  const undo = useMutation(trpc.recurringPayment.undoReceive.mutationOptions());

  return (
    <section className="rounded-md border bg-card">
      <StageHeader index={index} icon={FileCheck2} title="Purchase order">
        {p.poNum && <span className="font-mono text-sm">{p.poNum}</span>}
        <Pill tone={received ? "done" : p.poNum ? "active" : "idle"}>
          {received ? "Received" : p.poNum ? "Awaiting delivery" : "No PO yet"}
        </Pill>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canManage && !received && (
            <PoNumberDialog
              poNum={p.poNum}
              description="PVs with this PO number are added to this payment."
              pending={setPo.isPending}
              trigger={
                <button type="button" className={BUTTON}>
                  <Hash className="size-3.5" />
                  {p.poNum ? "Change PO number" : "Set PO number"}
                </button>
              }
              onSave={(po, done) =>
                setPo.mutate(
                  { periodId: p.id, poNum: po },
                  {
                    onSuccess: ({ linkedPvs }) => {
                      toast({ title: po ? "PO number saved" : "PO number removed", description: linkedPvsNote(linkedPvs, po ?? "") });
                      refresh();
                      done();
                    },
                    onError: (err) => toast({ title: "Could not save the PO number", description: err.message }),
                  },
                )
              }
            />
          )}
          {canReceive && !received && p.poNum && (
            ready ? (
              <ReceiveDialog
                p={p}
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
          {canReceive && received && p.pvs.length === 0 && (
            <ReasonDialog
              eyebrow="Purchase order"
              title="Undo receipt"
              description="The PO goes back to awaiting delivery and its payment request is withdrawn."
              placeholder="e.g. Wrong receiving document number"
              confirmLabel="Undo receipt"
              busyLabel="Undoing…"
              pending={undo.isPending}
              trigger={
                <button type="button" className={BUTTON}>
                  <Undo2 className="size-3.5" />
                  Undo receipt
                </button>
              }
              onConfirm={(reason, done) =>
                undo.mutate(
                  { periodId: p.id, reason },
                  {
                    onSuccess: () => {
                      toast({ title: "Receipt undone", description: "The payment request is withdrawn." });
                      refresh();
                      done();
                    },
                    onError: (err) => toast({ title: "Could not undo the receipt", description: err.message }),
                  },
                )
              }
            />
          )}
        </div>
      </StageHeader>

      {received ? (
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-b bg-emerald-50/50 px-4 py-3 text-sm dark:bg-emerald-900/10 sm:px-5">
          <span>
            Received <span className="font-medium">{format(new Date(p.poReceivedAt!), "d MMM yyyy")}</span>
          </span>
          <span>
            Receiving document <span className="font-mono font-medium">{p.poReceivingDocNum}</span>
          </span>
          {receivedBy && <span className="text-muted-foreground">by {receivedBy}</span>}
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
          <span className="text-muted-foreground">Receiving sends it to Budget staff for payment.</span>
        </div>
      )}

      <div className="p-4 sm:p-5">
        <AttachmentSection
          referenceType={RECURRING_FILE_TYPES.po}
          referenceId={p.id}
          title="Purchase order"
          accept={ACCEPT}
          descriptionPlaceholder="Description (optional)"
          canAdd={canManage}
          canDelete={canManage && !received}
          onChange={refresh}
        />
      </div>

      <StageActivity events={p.events.filter((e) => PO_KINDS.has(e.kind))} />
    </section>
  );
}

/** Date received and the receiving document number. */
function ReceiveDialog({ p, trigger }: { p: PeriodDetail; trigger: React.ReactNode }) {
  const trpc = useTRPC();
  const { toast } = useToast();
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [docNum, setDocNum] = useState("");
  const mutation = useMutation(
    trpc.recurringPayment.receive.mutationOptions({
      onSuccess: () => {
        toast({ title: "PO received", description: "Budget staff have a payment request." });
        refresh();
        setOpen(false);
      },
      onError: (err) => toast({ title: "Could not receive the PO", description: err.message }),
    }),
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDate(format(new Date(), "yyyy-MM-dd"));
          setDocNum("");
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!docNum.trim()) return toast({ title: "Enter the receiving document number" });
            if (!date) return toast({ title: "Pick the date received" });
            mutation.mutate({ periodId: p.id, date: new Date(`${date}T00:00:00Z`), receivingDocNum: docNum.trim() });
          }}
        >
          <div className="border-b px-6 py-5">
            <div className={LABEL}>Purchase order · PO {p.poNum}</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">Mark received</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              This sends the payment to Budget staff as a payment request.
            </DialogDescription>
          </div>
          <div className="grid gap-4 px-6 py-5">
            <label className="grid gap-1.5">
              <span className={LABEL}>Received on</span>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 w-[180px]" />
            </label>
            <label className="grid gap-1.5">
              <span className={LABEL}>Receiving document no.</span>
              <Input value={docNum} onChange={(e) => setDocNum(e.target.value)} maxLength={50} autoComplete="off" className="h-9 font-mono" />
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
              {mutation.isPending ? "Saving…" : "Mark received"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The payment: the request's state and the PVs raised for it. */
export function PaymentStage({
  p,
  index,
  canCreatePv,
  canLink,
}: {
  p: PeriodDetail;
  index: number;
  canCreatePv: boolean;
  /** recurringpayment:update: link existing PVs and unlink them. */
  canLink: boolean;
}) {
  const lastOf = (kind: string) => [...p.events].reverse().find((e) => e.kind === kind);
  const closedReason = p.paymentRequest === "closed" ? lastOf("PAYMENT_REQUEST_CLOSED")?.comment : null;
  // A PV can be linked before (or without) a payment request.
  const linkedOnly = !p.paymentRequest && p.pvs.length > 0;
  const tone = p.paymentRequest === "paid" || linkedOnly ? "done" : p.paymentRequest ? "active" : "idle";
  const showCreate = canCreatePv && p.paymentRequest && p.pvs.length === 0;
  return (
    <section className="rounded-md border bg-card">
      <StageHeader index={index} icon={ScrollText} title="Payment">
        <Pill tone={tone}>
          {p.paymentRequest === "open"
            ? "Payment requested"
            : p.paymentRequest === "closed"
              ? "Closed"
              : p.paymentRequest === "paid"
                ? "PV raised"
                : linkedOnly
                  ? "PV linked"
                  : "Not requested yet"}
        </Pill>
        <span className="text-[11px] text-muted-foreground">
          {p.paymentRequest === "closed" && closedReason ? `Closed: ${closedReason}` : requestText(p)}
          {p.paymentRequestedAt && p.paymentRequest !== "closed" ? ` · requested ${format(new Date(p.paymentRequestedAt), "d MMM yyyy")}` : ""}
        </span>
        {(showCreate || canLink) && (
          <div className="ml-auto flex items-center gap-2">
            {canLink && (
              <LinkPvDialog
                periodId={p.id}
                trigger={
                  <button type="button" className={BUTTON}>
                    <Link2 className="size-3.5" />
                    Link existing
                  </button>
                }
              />
            )}
            {showCreate && (
              <Link href={`/create?${new URLSearchParams({ recurringPeriodId: p.id })}`} className={cn(BUTTON, "border-foreground bg-foreground text-background hover:bg-foreground/90")}>
                <Plus className="size-3.5" />
                Create PV
              </Link>
            )}
          </div>
        )}
      </StageHeader>
      {p.pvs.length === 0 ? (
        <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">
          No PV yet.{p.poNum ? ` PVs with PO ${p.poNum} are added automatically.` : ""}
          {canLink ? " An existing PV can be linked too." : ""}
        </p>
      ) : (
        <ul className="divide-y">
          {p.pvs.map((pv) => (
            <li key={pv.id} className="flex min-w-0 items-center gap-3 px-4 py-3 sm:gap-5 sm:px-5">
              <Link href={`/pv/${encodeURIComponent(pv.pvNum)}`} className="flex min-w-0 flex-1 items-center gap-3 transition hover:opacity-80 sm:gap-5">
                <span className="w-[110px] shrink-0 truncate font-mono text-sm font-medium sm:w-[150px]">{pv.pvNum}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">
                    {pv.vendor} · {format(new Date(pv.date), "d MMM yyyy")}
                  </span>
                  <span className="mt-1 block">
                    <StatusPill status={pv.status} />
                  </span>
                </span>
                <span className="hidden shrink-0 text-right font-mono text-sm tabular-nums sm:block">
                  {pv.currency} {formatNumberWithCommas(pv.total) ?? "0.00"}
                </span>
              </Link>
              {canLink && <UnlinkPvButton periodId={p.id} pvId={pv.id} pvNum={pv.pvNum} />}
            </li>
          ))}
        </ul>
      )}
      <StageActivity events={p.events.filter((e) => REQUEST_KINDS.has(e.kind))} />
    </section>
  );
}

// Takes a PV off this payment (the PV itself is unchanged), as a procurement's unlink does.
function UnlinkPvButton({ periodId, pvId, pvNum }: { periodId: string; pvId: string; pvNum: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const unlinkMutation = useMutation(
    trpc.recurringPayment.unlinkPv.mutationOptions({
      onSuccess: () => {
        toast({ title: `PV ${pvNum} unlinked` });
        queryClient.invalidateQueries({ queryKey: trpc.recurringPayment.pathKey() });
        queryClient.invalidateQueries({ queryKey: trpc.pv.pathKey() });
      },
      onError: (err) => toast({ title: "Could not unlink", description: err.message }),
    }),
  );
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button
          type="button"
          aria-label={`Unlink PV ${pvNum}`}
          title="Unlink from this payment"
          className="shrink-0 rounded p-1.5 text-muted-foreground transition hover:bg-muted hover:text-red-600"
        >
          <Unlink className="size-4" />
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent className="bg-card">
        <AlertDialogHeader>
          <AlertDialogTitle>Unlink PV {pvNum}?</AlertDialogTitle>
          <AlertDialogDescription>
            It&apos;s removed from this payment only. The PV itself isn&apos;t changed, and it can be linked again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => unlinkMutation.mutate({ periodId, pvId })}>Unlink</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
