"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import type { ApprovalEventKind } from "@prisma/client";
import {
  Ban,
  ClipboardList,
  Eye,
  FileSpreadsheet,
  Files,
  FileText,
  History,
  Inbox,
  Plus,
  ReceiptText,
  Wallet,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { useHasAnyPermission, useHasPermission } from "@/hooks/use-permissions";
import { useToast } from "@/hooks/use-toast";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { KpiCard, KpiSkeleton } from "@/components/Dashboard/KpiCard";
import {
  AssetCreationStatusPill,
  GSRStatusPill,
  FiyesStatusPill,
  NeelanStatusPill,
  PcReconStatusPill,
  PriceEvalStatusPill,
  StatusPill,
} from "@/components/approval/StatusPill";
import { returnTitle } from "@/lib/fiyes";
import { NEELAN_KIND_LABEL, type NeelanKind, type NeelanStatus } from "@/lib/neelan";
import { periodHref, periodLabel } from "@/lib/recurring-payment";
import { PVActionBar } from "@/components/approval/PVActionBar";
import { PCActionBar } from "@/components/approval/PCActionBar";
import {
  KIND_ICON,
  KIND_LABEL,
  KIND_TONE,
  PC_ROLE_LABEL,
} from "@/components/approval/event-display";

type Tab = "pending" | "history";

function formatMVR(amount: number | null | undefined) {
  if (amount == null) return null;
  return `MVR ${amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const PendingApprovalsPage = () => {
  const trpc = useTRPC();
  const { data: session } = useSession();
  const hasAccess = useHasAnyPermission([
    PERMISSIONS.PV_READ,
    PERMISSIONS.PETTYCASH_READ,
    PERMISSIONS.PRICEEVAL_READ,
    PERMISSIONS.ASSETCREATION_READ,
    PERMISSIONS.GSR_READ,
    PERMISSIONS.PCRECON_READ,
    PERMISSIONS.FIYES_READ,
    // Payment requests from received purchase orders and recurring payments.
    PERMISSIONS.PV_CREATE,
  ]);

  const [tab, setTab] = useState<Tab>("pending");

  const { data: pending, isLoading: pendingLoading } = useQuery({
    ...trpc.approvals.pending.queryOptions(),
    enabled: hasAccess,
  });

  const { data: history, isLoading: historyLoading } = useQuery({
    ...trpc.approvals.history.queryOptions({ limit: 100 }),
    enabled: hasAccess && tab === "history",
  });

  const totals = useMemo(() => {
    const pvs = pending?.pvs.length ?? 0;
    const pcs = pending?.pcRoles.length ?? 0;
    // Everything else, with a short breakdown for the KPI card.
    const others = [
      [pending?.gsrForms.length ?? 0, "GSR", "GSRs"],
      [pending?.pcRecons.length ?? 0, "reconciliation", "reconciliations"],
      [pending?.priceEvals.length ?? 0, "price evaluation", "price evaluations"],
      [pending?.assetCreations.length ?? 0, "asset form", "asset forms"],
      [pending?.fiyesReturns.length ?? 0, "Fiyes return", "Fiyes returns"],
      [pending?.neelanForms.length ?? 0, "neelan form", "neelan forms"],
      [pending?.paymentRequests.length ?? 0, "payment request", "payment requests"],
    ] as const;
    const other = others.reduce((sum, [n]) => sum + n, 0);
    const otherBreakdown = others
      .filter(([n]) => n > 0)
      .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
      .join(" · ");
    return { pvs, pcs, other, otherBreakdown, total: pvs + pcs + other };
  }, [pending]);

  if (!hasAccess) return <NoAccessCard />;

  return (
    <div className="font-poppins h-full">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            Inbox
          </div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            Pending Approvals
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Records awaiting your action — and your prior approval decisions.
          </p>
        </div>
      </header>

      {/* KPI strip */}
      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {pendingLoading ? (
          Array.from({ length: 4 }).map((_, i) => <KpiSkeleton key={i} />)
        ) : (
          <>
            <KpiCard
              label="Total pending"
              icon={Inbox}
              value={totals.total.toString()}
              sub={
                totals.total === 0
                  ? "Inbox zero"
                  : totals.total === 1
                    ? "1 item awaiting you"
                    : `${totals.total} items awaiting you`
              }
            />
            <KpiCard
              label="Payment vouchers"
              icon={ReceiptText}
              value={totals.pvs.toString()}
              sub={
                totals.pvs === 0
                  ? "No PV decisions queued"
                  : "Verifier or authoriser action"
              }
            />
            <KpiCard
              label="Petty cash"
              icon={Wallet}
              value={totals.pcs.toString()}
              sub={
                totals.pcs === 0
                  ? "No petty cash role waiting"
                  : "Role approvals queued"
              }
            />
            <KpiCard
              label="Other forms"
              icon={Files}
              value={totals.other.toString()}
              sub={totals.other === 0 ? "No other form awaiting you" : totals.otherBreakdown}
            />
          </>
        )}
      </section>

      {/* Tab toggle */}
      <div className="mt-6 inline-flex rounded-md border bg-card p-1">
        <TabButton active={tab === "pending"} onClick={() => setTab("pending")}>
          <ClipboardList className="size-3.5" />
          Pending
        </TabButton>
        <TabButton active={tab === "history"} onClick={() => setTab("history")}>
          <History className="size-3.5" />
          History
        </TabButton>
      </div>

      {/* Body */}
      <div className="mt-4 pb-16">
        {tab === "pending" ? (
          <PendingTab
            data={pending}
            isLoading={pendingLoading}
            currentUserId={session?.user?.id}
          />
        ) : (
          <HistoryTab data={history} isLoading={historyLoading} />
        )}
      </div>
    </div>
  );
};

// ----- Tab control -----

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded px-3 text-[12.5px] font-medium transition ${
        active
          ? "bg-foreground text-background"
          : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

// ----- Pending tab -----

interface PendingTabProps {
  data:
    | {
        pvs: NonNullable<unknown>[];
        pcRoles: NonNullable<unknown>[];
        priceEvals: PePendingRow[];
        assetCreations: AcPendingRow[];
        gsrForms: GsrPendingRow[];
        pcRecons: ReconPendingRow[];
        fiyesReturns: FiyesPendingRow[];
        neelanForms: NeelanPendingRow[];
        paymentRequests: PaymentRequestRow[];
      }
    | undefined;
  isLoading: boolean;
  currentUserId: string | undefined;
}

function PendingTab({ data, isLoading, currentUserId }: PendingTabProps) {
  const canOpenProcurement = useHasPermission(PERMISSIONS.PROCUREMENT_READ);
  const canOpenRecurring = useHasPermission(PERMISSIONS.RECURRING_READ);
  if (isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-[88px] w-full rounded-md" />
        ))}
      </div>
    );
  }

  const pvs =
    (data?.pvs as PvPendingRow[] | undefined) ?? ([] as PvPendingRow[]);
  const pcRoles =
    (data?.pcRoles as PcPendingRow[] | undefined) ?? ([] as PcPendingRow[]);

  const priceEvals = data?.priceEvals ?? [];
  const assetCreations = data?.assetCreations ?? [];
  const gsrForms = data?.gsrForms ?? [];
  const pcRecons = data?.pcRecons ?? [];
  const fiyesReturns = data?.fiyesReturns ?? [];
  const neelanForms = data?.neelanForms ?? [];
  const paymentRequests = data?.paymentRequests ?? [];

  if (
    pvs.length === 0 &&
    pcRoles.length === 0 &&
    priceEvals.length === 0 &&
    assetCreations.length === 0 &&
    gsrForms.length === 0 &&
    pcRecons.length === 0 &&
    fiyesReturns.length === 0 &&
    neelanForms.length === 0 &&
    paymentRequests.length === 0
  ) {
    return (
      <div className="rounded-md border bg-card p-12 text-center">
        <Inbox className="mx-auto size-10 text-muted-foreground/60" />
        <h2 className="mt-4 text-base font-semibold">Nothing waiting on you</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          When you&apos;re assigned as a verifier or authoriser, or a purchase
          order is received for you to pay, items will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {pvs.length > 0 && (
        <section>
          <header className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="text-sm font-semibold">Payment vouchers</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
              {pvs.length}
            </span>
          </header>
          <div className="flex flex-col gap-3">
            {pvs.map((pv) => (
              <PvPendingCard
                key={pv.id}
                pv={pv}
                currentUserId={currentUserId}
              />
            ))}
          </div>
        </section>
      )}

      {paymentRequests.length > 0 && (
        <section>
          <header className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="text-sm font-semibold">Payment requests</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
              {paymentRequests.length}
            </span>
          </header>
          <div className="flex flex-col gap-3">
            {paymentRequests.map((r) => (
              <PaymentRequestCard
                key={`${r.kind}:${r.id}`}
                req={r}
                canOpen={r.kind === "recurring" ? canOpenRecurring : canOpenProcurement}
              />
            ))}
          </div>
        </section>
      )}

      {pcRoles.length > 0 && (
        <section>
          <header className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="text-sm font-semibold">Petty cash roles</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
              {pcRoles.length}
            </span>
          </header>
          <div className="flex flex-col gap-3">
            {pcRoles.map((entry) => (
              <PcPendingCard key={`${entry.pettyCash.id}:${entry.role}`} entry={entry} />
            ))}
          </div>
        </section>
      )}

      {gsrForms.length > 0 && (
        <section>
          <header className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="text-sm font-semibold">GSR forms</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
              {gsrForms.length}
            </span>
          </header>
          <div className="flex flex-col gap-3">
            {gsrForms.map((g) => (
              <GsrPendingCard key={g.gsrFormNum} gsr={g} />
            ))}
          </div>
        </section>
      )}

      {pcRecons.length > 0 && (
        <section>
          <header className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="text-sm font-semibold">Reconciliation reports</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
              {pcRecons.length}
            </span>
          </header>
          <div className="flex flex-col gap-3">
            {pcRecons.map((r) => (
              <ReconPendingCard key={r.reportNum} recon={r} />
            ))}
          </div>
        </section>
      )}

      {priceEvals.length > 0 && (
        <section>
          <header className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="text-sm font-semibold">Price evaluations</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
              {priceEvals.length}
            </span>
          </header>
          <div className="flex flex-col gap-3">
            {priceEvals.map((pe) => (
              <PePendingCard key={pe.evalNum} pe={pe} />
            ))}
          </div>
        </section>
      )}

      {assetCreations.length > 0 && (
        <section>
          <header className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="text-sm font-semibold">Asset creation forms</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
              {assetCreations.length}
            </span>
          </header>
          <div className="flex flex-col gap-3">
            {assetCreations.map((ac) => (
              <AcPendingCard key={ac.formNum} ac={ac} />
            ))}
          </div>
        </section>
      )}

      {fiyesReturns.length > 0 && (
        <section>
          <header className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="text-sm font-semibold">Fiyes returns</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
              {fiyesReturns.length}
            </span>
          </header>
          <div className="flex flex-col gap-3">
            {fiyesReturns.map((f) => (
              <FiyesPendingCard key={f.period} ret={f} />
            ))}
          </div>
        </section>
      )}

      {neelanForms.length > 0 && (
        <section>
          <header className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="text-sm font-semibold">Neelan forms</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
              {neelanForms.length}
            </span>
          </header>
          <div className="flex flex-col gap-3">
            {neelanForms.map((n) => (
              <NeelanPendingCard key={n.num} form={n} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// ----- Payment request (a received purchase order, or a recurring payment) -----

type PaymentRequestRow = {
  kind: "procurement" | "recurring";
  id: string;
  title: string;
  href: string;
  createPvHref: string;
  poNum: string | null;
  requestedAt: string | Date | null;
  receivedAt: string | Date | null;
  receivingDocNum: string | null;
  receivedBy: string | null;
  vendor: string | null;
  invoices: { id: number; name: string }[];
};

// Raising the PV happens on the Create PV form, filled from the request:
// saving it joins the procurement (by PO number) or the recurring payment,
// and clears the request.
function PaymentRequestCard({ req, canOpen }: { req: PaymentRequestRow; canOpen: boolean }) {
  const since = req.requestedAt ? formatDistanceToNow(new Date(req.requestedAt), { addSuffix: true }) : null;
  const tag = req.poNum ? `PO ${req.poNum}` : "No PO";
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-md border bg-card p-5 md:flex-row md:items-center md:gap-6">
      <div className="flex min-w-0 flex-1 items-center gap-6">
        <div className="flex max-w-[180px] shrink-0 flex-col">
          <span className="truncate font-mono text-sm font-medium tracking-tight" title={tag}>
            {tag}
          </span>
          {req.kind === "recurring" && (
            <span className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">Recurring</span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          {canOpen ? (
            <Link href={req.href} className="truncate text-sm underline-offset-4 hover:underline" title={req.title}>
              {req.title}
            </Link>
          ) : (
            <span className="truncate text-sm" title={req.title}>
              {req.title}
            </span>
          )}
          <span className="mt-1 truncate text-[11px] text-muted-foreground">
            {req.receivedAt
              ? `Received ${format(new Date(req.receivedAt), "d MMM yyyy")}`
              : `Requested${req.requestedAt ? ` ${format(new Date(req.requestedAt), "d MMM yyyy")}` : ""}`}
            {req.receivingDocNum ? ` · ${req.receivingDocNum}` : ""}
            {req.receivedBy ? ` · by ${req.receivedBy}` : ""}
            {since ? ` · waiting ${since.replace(/ ago$/, "")}` : ""}
          </span>
          {req.invoices.length > 0 && (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {req.invoices.map((inv) => (
                <a
                  key={inv.id}
                  href={`/api/attachment/${inv.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-[220px] items-center gap-1 rounded border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground transition hover:text-foreground"
                  title={inv.name}
                >
                  <FileText className="size-3 shrink-0" />
                  <span className="truncate">{inv.name}</span>
                </a>
              ))}
            </span>
          )}
        </div>
        {req.vendor && (
          <div className="hidden max-w-[200px] text-right md:block">
            <div className="truncate text-sm">{req.vendor}</div>
            <div className="truncate text-[10px] uppercase tracking-wider text-muted-foreground">vendor</div>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 self-start md:self-auto">
        <ClosePaymentRequestDialog req={req} />
        <Link
          href={req.createPvHref}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-foreground px-3 text-xs font-medium text-background transition hover:bg-foreground/90"
        >
          <Plus className="size-3.5" />
          Create PV
        </Link>
      </div>
    </div>
  );
}

/** Closes a request that won't get a PV (e.g. paid from petty cash), with a reason. */
function ClosePaymentRequestDialog({ req }: { req: PaymentRequestRow }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const handlers = {
    onSuccess: () => {
      toast({ title: "Payment request closed", description: req.poNum ? `PO ${req.poNum}` : req.title });
      queryClient.invalidateQueries({ queryKey: trpc.approvals.pendingCount.queryKey() });
      queryClient.invalidateQueries({ queryKey: trpc.approvals.pending.queryKey() });
      queryClient.invalidateQueries({ queryKey: trpc.approvals.history.pathKey() });
      queryClient.invalidateQueries({ queryKey: trpc.procurement.pathKey() });
      queryClient.invalidateQueries({ queryKey: trpc.recurringPayment.pathKey() });
      setOpen(false);
    },
    onError: (err: { message: string }) => toast({ title: "Could not close the request", description: err.message }),
  };
  const closeProcurement = useMutation(trpc.procurement.closePaymentRequest.mutationOptions(handlers));
  const closeRecurring = useMutation(trpc.recurringPayment.closePaymentRequest.mutationOptions(handlers));
  const pending = closeProcurement.isPending || closeRecurring.isPending;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setReason("");
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
        >
          <Ban className="size-3.5" />
          Close
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return toast({ title: "Give a reason" });
            if (req.kind === "recurring") closeRecurring.mutate({ periodId: req.id, reason: reason.trim() });
            else closeProcurement.mutate({ id: req.id, reason: reason.trim() });
          }}
        >
          <div className="border-b px-6 py-5">
            <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Payment request · {req.poNum ? `PO ${req.poNum}` : req.title}
            </div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">Close without a PV</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              For a payment that won&apos;t be made by PV, such as one paid from petty cash. The reason is kept on the{" "}
              {req.kind === "recurring" ? "recurring payment" : "procurement"}.
            </DialogDescription>
          </div>
          <div className="px-6 py-5">
            <label className="grid gap-1.5">
              <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Reason</span>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                placeholder="e.g. Paid from petty cash, PC 2026/118"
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
              disabled={pending}
              className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending ? "Closing…" : "Close request"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ----- Fiyes return pending row -----

type FiyesPendingRow = {
  period: string;
  kind: "MONTHLY" | "YEARLY";
  year: number;
  month: number | null;
  status: "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  updatedAt: string | Date;
  enteredBy: { name: string } | null;
  pettyCashClosing: number | null;
  payableCount: number;
};

// Approving happens on the return's page, beside its forms.
function FiyesPendingCard({ ret }: { ret: FiyesPendingRow }) {
  const href = `/fiyes/${ret.period}`;
  const since = formatDistanceToNow(new Date(ret.updatedAt), { addSuffix: true });
  return (
    <div className="group flex min-w-0 flex-col gap-3 rounded-md border bg-card p-5 transition-shadow hover:shadow-sm md:flex-row md:items-center md:gap-6">
      <Link href={href} className="flex min-w-0 flex-1 items-center gap-6">
        <div className="w-[84px] shrink-0 truncate font-mono text-sm font-medium tracking-tight">{ret.period}</div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm">{returnTitle(ret)}</span>
          <span className="mt-1 flex min-w-0 items-center gap-2">
            <FiyesStatusPill status={ret.status} />
            <span className="truncate text-[11px] text-muted-foreground">Waiting {since}</span>
          </span>
        </div>
        <div className="hidden text-right md:block">
          <div className="font-mono text-sm tabular-nums">
            {ret.kind === "MONTHLY"
              ? (formatMVR(ret.pettyCashClosing) ?? "—")
              : `${ret.payableCount} ${ret.payableCount === 1 ? "payable" : "payables"}`}
          </div>
          <div className="max-w-[160px] truncate text-[10px] uppercase tracking-wider text-muted-foreground">
            {ret.enteredBy ? `by ${ret.enteredBy.name}` : "petty cash"}
          </div>
        </div>
      </Link>
      <Link
        href={href}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-md bg-foreground px-3 text-xs font-medium text-background transition hover:bg-foreground/90 md:self-auto"
      >
        <Eye className="size-3.5" />
        Review &amp; sign
      </Link>
    </div>
  );
}

// ----- Neelan form pending row -----

type NeelanPendingRow = {
  num: string;
  kind: NeelanKind;
  status: NeelanStatus;
  updatedAt: string | Date;
  preparedBy: { name: string } | null;
  itemCount: number;
};

// Checking and the last signature happen on the form's page, beside its photos.
function NeelanPendingCard({ form }: { form: NeelanPendingRow }) {
  const href = `/neelan/${encodeURIComponent(form.num)}`;
  const since = formatDistanceToNow(new Date(form.updatedAt), { addSuffix: true });
  return (
    <div className="group flex min-w-0 flex-col gap-3 rounded-md border bg-card p-5 transition-shadow hover:shadow-sm md:flex-row md:items-center md:gap-6">
      <Link href={href} className="flex min-w-0 flex-1 items-center gap-6">
        <div className="w-[110px] shrink-0 truncate font-mono text-sm font-medium tracking-tight">{form.num}</div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm">
            {NEELAN_KIND_LABEL[form.kind]} · {form.itemCount} {form.itemCount === 1 ? "asset" : "assets"}
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-2">
            <NeelanStatusPill status={form.status} />
            <span className="truncate text-[11px] text-muted-foreground">Waiting {since}</span>
          </span>
        </div>
        <div className="hidden max-w-[160px] truncate text-right text-[10px] uppercase tracking-wider text-muted-foreground md:block">
          {form.preparedBy ? `by ${form.preparedBy.name}` : ""}
        </div>
      </Link>
      <Link
        href={href}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-md bg-foreground px-3 text-xs font-medium text-background transition hover:bg-foreground/90 md:self-auto"
      >
        <Eye className="size-3.5" />
        Review &amp; sign
      </Link>
    </div>
  );
}

// ----- GSR pending row -----

type GsrPendingRow = {
  gsrFormNum: string;
  section: string;
  status: "DRAFT" | "PENDING_AUTHORIZATION" | "PENDING_RECEIPT" | "COMPLETED" | "REJECTED";
  updatedAt: string | Date;
  requestedBy: { name: string } | null;
  itemsSummary: string;
};

// Authorising or acknowledging receipt happens on the form's page.
function GsrPendingCard({ gsr }: { gsr: GsrPendingRow }) {
  const href = `/gsr/${encodeURIComponent(gsr.gsrFormNum)}`;
  const since = formatDistanceToNow(new Date(gsr.updatedAt), { addSuffix: true });
  return (
    <div className="group flex min-w-0 flex-col gap-3 rounded-md border bg-card p-5 transition-shadow hover:shadow-sm md:flex-row md:items-center md:gap-6">
      <Link href={href} className="flex min-w-0 flex-1 items-center gap-6">
        <div className="max-w-[180px] shrink-0 truncate font-mono text-sm font-medium tracking-tight" title={gsr.gsrFormNum}>
          {gsr.gsrFormNum}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm" dir="auto" title={gsr.itemsSummary}>
            {gsr.itemsSummary || "—"}
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-2">
            <GSRStatusPill status={gsr.status} />
            <span className="truncate text-[11px] text-muted-foreground">Waiting {since}</span>
          </span>
        </div>
        <div className="hidden max-w-[200px] text-right md:block">
          <div dir="rtl" className="truncate font-faruma text-[13px]">{gsr.section}</div>
          <div className="truncate text-[10px] uppercase tracking-wider text-muted-foreground">
            {gsr.requestedBy ? `from ${gsr.requestedBy.name}` : "requester not set"}
          </div>
        </div>
      </Link>
      <Link
        href={href}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-md bg-foreground px-3 text-xs font-medium text-background transition hover:bg-foreground/90 md:self-auto"
      >
        <Eye className="size-3.5" />
        Review &amp; sign
      </Link>
    </div>
  );
}

// ----- Reconciliation report pending row -----

type ReconPendingRow = {
  reportNum: string;
  periodText: string;
  status: "DRAFT" | "PENDING_CHECK" | "PENDING_AUTHORIZATION" | "COMPLETED" | "REJECTED";
  updatedAt: string | Date;
  preparedBy: { name: string } | null;
  total: number;
};

// Checking or authorising happens on the report's page.
function ReconPendingCard({ recon }: { recon: ReconPendingRow }) {
  const href = `/pc-reconciliation/${encodeURIComponent(recon.reportNum)}`;
  const since = formatDistanceToNow(new Date(recon.updatedAt), { addSuffix: true });
  return (
    <div className="group flex min-w-0 flex-col gap-3 rounded-md border bg-card p-5 transition-shadow hover:shadow-sm md:flex-row md:items-center md:gap-6">
      <Link href={href} className="flex min-w-0 flex-1 items-center gap-6">
        <div className="w-[84px] shrink-0 truncate font-mono text-sm font-medium tracking-tight" title={recon.reportNum}>
          {recon.reportNum}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span dir="rtl" className="truncate text-right font-faruma text-[13px] md:text-left" title={recon.periodText}>
            {recon.periodText}
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-2">
            <PcReconStatusPill status={recon.status} />
            <span className="truncate text-[11px] text-muted-foreground">Waiting {since}</span>
          </span>
        </div>
        <div className="hidden text-right md:block">
          <div className="font-mono text-sm tabular-nums">{formatMVR(recon.total) ?? "—"}</div>
          <div className="max-w-[160px] truncate text-[10px] uppercase tracking-wider text-muted-foreground">
            {recon.preparedBy ? `by ${recon.preparedBy.name}` : "total"}
          </div>
        </div>
      </Link>
      <Link
        href={href}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-md bg-foreground px-3 text-xs font-medium text-background transition hover:bg-foreground/90 md:self-auto"
      >
        <Eye className="size-3.5" />
        Review &amp; sign
      </Link>
    </div>
  );
}

// ----- Asset creation pending row -----

type AcPendingRow = {
  formNum: string;
  formRange: string;
  formCount: number;
  description: string;
  quantity: number;
  requestedAssetClass: string;
  status: "DRAFT" | "PENDING_AUTHORIZATION" | "PENDING_SAP_UPDATE" | "COMPLETED" | "REJECTED";
  updatedAt: string | Date;
};

// Signing happens on the set's page, where the SAP updater enters the SAP
// asset numbers.
function AcPendingCard({ ac }: { ac: AcPendingRow }) {
  const href = `/asset-creation/${encodeURIComponent(ac.formNum)}`;
  const since = formatDistanceToNow(new Date(ac.updatedAt), { addSuffix: true });
  return (
    <div className="group flex min-w-0 flex-col gap-3 rounded-md border bg-card p-5 transition-shadow hover:shadow-sm md:flex-row md:items-center md:gap-6">
      <Link href={href} className="flex min-w-0 flex-1 items-center gap-6">
        <div className="w-[150px] shrink-0 truncate font-mono text-sm font-medium tracking-tight" title={ac.formRange}>
          {ac.formRange}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm" title={ac.description}>
            {ac.description}
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-2">
            <AssetCreationStatusPill status={ac.status} />
            <span className="truncate text-[11px] text-muted-foreground">Waiting {since}</span>
          </span>
        </div>
        <div className="hidden text-right md:block">
          <div className="font-mono text-sm tabular-nums">{ac.requestedAssetClass}</div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {ac.formCount} {ac.formCount === 1 ? "form" : "forms"} · {ac.quantity}/form
          </div>
        </div>
      </Link>
      <Link
        href={href}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-md bg-foreground px-3 text-xs font-medium text-background transition hover:bg-foreground/90 md:self-auto"
      >
        <Eye className="size-3.5" />
        Review &amp; sign
      </Link>
    </div>
  );
}

// ----- Price evaluation pending row -----

type PePendingRow = {
  evalNum: string;
  section: string;
  date: string | Date;
  status: "DRAFT" | "PENDING_BUDGET_CHECK" | "PENDING_CHECK" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  updatedAt: string | Date;
  itemsSummary: string;
  vendorName: string | null;
  total: number | null;
};

// Signing happens on the evaluation's page, where the comparison (and, for
// the budget checker, the balance prompt) is in front of the signer.
function PePendingCard({ pe }: { pe: PePendingRow }) {
  const href = `/price-evaluation/${encodeURIComponent(pe.evalNum)}`;
  const since = formatDistanceToNow(new Date(pe.updatedAt), { addSuffix: true });
  return (
    <div className="group flex min-w-0 flex-col gap-3 rounded-md border bg-card p-5 transition-shadow hover:shadow-sm md:flex-row md:items-center md:gap-6">
      <Link href={href} className="flex min-w-0 flex-1 items-center gap-6">
        <div className="w-[84px] shrink-0 truncate font-mono text-sm font-medium tracking-tight" title={pe.evalNum}>
          {pe.evalNum}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm" dir="auto" title={pe.itemsSummary}>
            {pe.itemsSummary || "—"}
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-2">
            <PriceEvalStatusPill status={pe.status} />
            <span className="truncate text-[11px] text-muted-foreground">Waiting {since}</span>
          </span>
        </div>
        <div className="hidden text-right md:block">
          <div className="font-mono text-sm tabular-nums">{formatMVR(pe.total) ?? "—"}</div>
          <div className="max-w-[160px] truncate text-[10px] uppercase tracking-wider text-muted-foreground">
            {pe.vendorName ?? "no vendor chosen"}
          </div>
        </div>
      </Link>
      <Link
        href={href}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-md bg-foreground px-3 text-xs font-medium text-background transition hover:bg-foreground/90 md:self-auto"
      >
        <Eye className="size-3.5" />
        Review &amp; sign
      </Link>
    </div>
  );
}

// ----- PV pending row -----

type PvStatus =
  | "DRAFT"
  | "PENDING_VERIFICATION"
  | "PENDING_AUTHORISATION_ONE"
  | "PENDING_AUTHORISATION_TWO"
  | "APPROVED"
  | "POSTED"
  | "REJECTED";

type PvPendingRow = {
  id: string;
  pvNum: string;
  vendor: string;
  currency: string;
  status: PvStatus;
  updatedAt: string | Date;
  verifiedById: string | null;
  authorisedByOneId: string | null;
  authorisedByTwoId: string | null;
  invoices: { invoiceTotal: number }[];
};

function PvPendingCard({
  pv,
  currentUserId,
}: {
  pv: PvPendingRow;
  currentUserId: string | undefined;
}) {
  const total = pv.invoices.reduce((s, inv) => s + inv.invoiceTotal, 0);
  const since = formatDistanceToNow(new Date(pv.updatedAt), { addSuffix: true });

  return (
    <div className="group flex min-w-0 flex-col gap-3 rounded-md border bg-card p-5 transition-shadow hover:shadow-sm md:flex-row md:items-center md:gap-6">
      <Link
        href={`/pv/${pv.pvNum}`}
        className="flex min-w-0 flex-1 items-center gap-6"
      >
        <div
          className="truncate font-mono text-sm font-medium tracking-tight max-w-[180px]"
          title={pv.pvNum}
        >
          {pv.pvNum}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm" title={pv.vendor}>
            {pv.vendor}
          </span>
          <span className="mt-1 flex items-center gap-2">
            <StatusPill status={pv.status} />
            <span className="truncate text-[11px] text-muted-foreground">
              Waiting {since}
            </span>
          </span>
        </div>
        <div className="hidden text-right md:block">
          <div className="font-mono text-sm tabular-nums">
            {total.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {pv.currency}
          </div>
        </div>
      </Link>

      <div className="flex items-center gap-2 md:flex-shrink-0">
        {currentUserId && (
          <PVActionBar
            pvNum={pv.pvNum}
            status={pv.status}
            currentUserId={currentUserId}
            verifiedById={pv.verifiedById}
            authorisedByOneId={pv.authorisedByOneId}
            authorisedByTwoId={pv.authorisedByTwoId}
          />
        )}
        <Link
          href={`/pv/${pv.pvNum}`}
          aria-label="View detail"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
          title="View detail"
        >
          <Eye className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}

// ----- PC pending row -----

type PCRoleName =
  | "handledBy"
  | "procurementApprovedBy"
  | "budgetCheckedBy"
  | "balanceHandedOverBy"
  | "balanceCollectedBy";

type PcPendingRow = {
  pettyCash: {
    id: string;
    pettyCashNum: string;
    formNum: string;
    sectionUnit: string;
    date: string | Date;
    totalRequiredAmount: number;
  };
  role: PCRoleName;
  row: {
    id: string;
    amount: number | null;
    date: string | Date;
  };
};

function PcPendingCard({ entry }: { entry: PcPendingRow }) {
  const { pettyCash, role, row } = entry;
  const roleLabel = PC_ROLE_LABEL[role] ?? role;

  return (
    <div className="group flex min-w-0 flex-col gap-3 rounded-md border bg-card p-5 transition-shadow hover:shadow-sm md:flex-row md:items-center md:gap-6">
      <Link
        href={`/petty-cash/${pettyCash.pettyCashNum}`}
        className="flex min-w-0 flex-1 items-center gap-6"
      >
        <div
          className="truncate font-mono text-sm font-medium tracking-tight max-w-[180px]"
          title={pettyCash.pettyCashNum}
        >
          {pettyCash.pettyCashNum}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm" title={pettyCash.sectionUnit}>
            {pettyCash.sectionUnit}
          </span>
          <span className="mt-1 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              {roleLabel}
            </span>
            <span className="truncate text-[11px] text-muted-foreground">
              Form {pettyCash.formNum} · {format(new Date(pettyCash.date), "d MMM yyyy")}
            </span>
          </span>
        </div>
        <div className="hidden text-right md:block">
          <div className="font-mono text-sm tabular-nums">
            {formatMVR(row.amount ?? pettyCash.totalRequiredAmount) ?? "—"}
          </div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {row.amount != null ? "for role" : "total"}
          </div>
        </div>
      </Link>

      <div className="flex items-center gap-2 md:flex-shrink-0">
        <PCActionBar
          pettyCashNum={pettyCash.pettyCashNum}
          role={role}
          visible
        />
        <Link
          href={`/petty-cash/${pettyCash.pettyCashNum}`}
          aria-label="View detail"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
          title="View detail"
        >
          <Eye className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}

// ----- History tab -----

// Server-side `history` filters to the approve/reject subset of kinds,
// but TS doesn't narrow that — keep the local type wide and trust the
// shared event-display tables to handle every variant.
type HistoryRow = {
  id: string;
  kind: ApprovalEventKind;
  pettyCashRole: string | null;
  comment: string | null;
  createdAt: string | Date;
  pv: { id: string; pvNum: string; vendor: string; status: PvStatus } | null;
  pettyCash: {
    id: string;
    pettyCashNum: string;
    sectionUnit: string;
    formNum: string;
  } | null;
  priceEvaluation?: {
    id: string;
    evalNum: string;
    section: string;
  } | null;
  assetCreation?: {
    id: string;
    description1: string;
    forms: { formNum: string }[];
  } | null;
  gsrForm?: { id: string; gsrFormNum: string; section: string } | null;
  pcReconciliation?: { id: string; reportNum: string; periodText: string } | null;
  fiyesReturn?: { id: string; period: string; kind: "MONTHLY" | "YEARLY"; year: number; month: number | null } | null;
  neelanForm?: { id: string; num: string; kind: NeelanKind } | null;
  procurement?: { id: string; title: string; poNum: string | null } | null;
  recurringPaymentPeriod?: {
    id: string;
    periodStart: string | Date;
    poNum: string | null;
    recurringPayment: { id: string; name: string; frequency: "MONTHLY" | "ANNUAL" };
  } | null;
};

function HistoryTab({
  data,
  isLoading,
}: {
  data: HistoryRow[] | undefined;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-[68px] w-full rounded-md" />
        ))}
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className="rounded-md border bg-card p-12 text-center">
        <FileSpreadsheet className="mx-auto size-10 text-muted-foreground/60" />
        <h2 className="mt-4 text-base font-semibold">No history yet</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Approve, reject or receive something and your decisions will show up here.
        </p>
      </div>
    );
  }

  return (
    <ol className="flex flex-col gap-2">
      {data.map((event) => (
        <HistoryRow key={event.id} event={event} />
      ))}
    </ol>
  );
}

function HistoryRow({ event }: { event: HistoryRow }) {
  const Icon = KIND_ICON[event.kind];
  const tone = KIND_TONE[event.kind];
  const target = event.pv
    ? {
        label: event.pv.pvNum,
        sub: event.pv.vendor,
        href: `/pv/${event.pv.pvNum}`,
        kindBadge: "PV" as const,
      }
    : event.pettyCash
      ? {
          label: event.pettyCash.pettyCashNum,
          sub: `Form ${event.pettyCash.formNum} · ${event.pettyCash.sectionUnit}`,
          href: `/petty-cash/${event.pettyCash.pettyCashNum}`,
          kindBadge: "PC" as const,
        }
      : event.priceEvaluation
        ? {
            label: event.priceEvaluation.evalNum,
            sub: event.priceEvaluation.section,
            href: `/price-evaluation/${encodeURIComponent(event.priceEvaluation.evalNum)}`,
            kindBadge: "PE" as const,
          }
        : event.assetCreation && event.assetCreation.forms.length > 0
          ? {
              label: event.assetCreation.forms[0].formNum,
              sub: event.assetCreation.description1,
              href: `/asset-creation/${encodeURIComponent(event.assetCreation.forms[0].formNum)}`,
              kindBadge: "ACF" as const,
            }
          : event.gsrForm
            ? {
                label: event.gsrForm.gsrFormNum,
                sub: event.gsrForm.section,
                href: `/gsr/${encodeURIComponent(event.gsrForm.gsrFormNum)}`,
                kindBadge: "GSR" as const,
              }
            : event.pcReconciliation
              ? {
                  label: event.pcReconciliation.reportNum,
                  sub: event.pcReconciliation.periodText,
                  href: `/pc-reconciliation/${encodeURIComponent(event.pcReconciliation.reportNum)}`,
                  kindBadge: "REC" as const,
                }
              : event.fiyesReturn
                ? {
                    label: event.fiyesReturn.period,
                    sub: returnTitle(event.fiyesReturn),
                    href: `/fiyes/${event.fiyesReturn.period}`,
                    kindBadge: "FIY" as const,
                  }
                : event.procurement
                  ? {
                      label: event.procurement.poNum ? `PO ${event.procurement.poNum}` : "Procurement",
                      sub: event.procurement.title,
                      href: `/procurement/${event.procurement.id}`,
                      kindBadge: "PO" as const,
                    }
                  : event.recurringPaymentPeriod
                    ? {
                        label: event.recurringPaymentPeriod.poNum
                          ? `PO ${event.recurringPaymentPeriod.poNum}`
                          : periodLabel(event.recurringPaymentPeriod.recurringPayment.frequency, event.recurringPaymentPeriod.periodStart),
                        sub: `${event.recurringPaymentPeriod.recurringPayment.name} · ${periodLabel(event.recurringPaymentPeriod.recurringPayment.frequency, event.recurringPaymentPeriod.periodStart)}`,
                        href: periodHref(
                          event.recurringPaymentPeriod.recurringPayment.id,
                          event.recurringPaymentPeriod.recurringPayment.frequency,
                          event.recurringPaymentPeriod.periodStart,
                        ),
                        kindBadge: "RP" as const,
                      }
                    : event.neelanForm
                      ? {
                          label: event.neelanForm.num,
                          sub: `${NEELAN_KIND_LABEL[event.neelanForm.kind]} form`,
                          href: `/neelan/${encodeURIComponent(event.neelanForm.num)}`,
                          kindBadge: "NL" as const,
                        }
                      : null;

  const roleSuffix = event.pettyCashRole
    ? ` · ${PC_ROLE_LABEL[event.pettyCashRole] ?? event.pettyCashRole}`
    : "";

  return (
    <li>
      <Link
        href={target?.href ?? "#"}
        className="flex items-start gap-3 rounded-md border bg-card p-4 transition hover:shadow-sm"
      >
        <span
          className={`flex size-8 shrink-0 items-center justify-center rounded-full ring-2 ${tone.bg} ${tone.ring}`}
        >
          <Icon className={`size-4 ${tone.icon}`} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-sm font-medium">
              {KIND_LABEL[event.kind]}
              {roleSuffix}
            </span>
            {target && (
              <>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                  {target.kindBadge}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {target.label}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  · {target.sub}
                </span>
              </>
            )}
            <span className="ml-auto text-[11px] text-muted-foreground tabular-nums">
              {format(new Date(event.createdAt), "d MMM yyyy, HH:mm")}
            </span>
          </div>
          {event.comment && (
            <p className="mt-1.5 whitespace-pre-wrap rounded bg-muted/40 p-2 text-xs text-foreground">
              {event.comment}
            </p>
          )}
        </div>
      </Link>
    </li>
  );
}

export default PendingApprovalsPage;
