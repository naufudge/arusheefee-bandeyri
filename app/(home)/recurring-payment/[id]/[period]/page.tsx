"use client";

import React, { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft, Trash2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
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
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { FrequencyBadge, PeriodStatusPill, PeriodTracker, type PeriodDetail } from "@/components/recurring-payment/bits";
import { AgreementStage, DocStage, PaymentStage, PoStage } from "@/components/recurring-payment/PeriodSections";
import { useHasPermission } from "@/hooks/use-permissions";
import { useToast } from "@/hooks/use-toast";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { agreementStatus, agreementText } from "@/lib/recurring-payment";

const RecurringPeriodPage = ({ params }: { params: Promise<{ id: string; period: string }> }) => {
  const { id, period } = use(params);
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const hasAccess = useHasPermission(PERMISSIONS.RECURRING_READ);
  const canUpdate = useHasPermission(PERMISSIONS.RECURRING_UPDATE);
  const canDelete = useHasPermission(PERMISSIONS.RECURRING_DELETE);
  const canManagePo = useHasPermission(PERMISSIONS.RECURRING_PURCHASE_ORDER);
  const canReceive = useHasPermission(PERMISSIONS.RECURRING_RECEIVE);
  const canCreatePv = useHasPermission(PERMISSIONS.PV_CREATE);

  const { data: p, isLoading, error } = useQuery({
    ...trpc.recurringPayment.getPeriod.queryOptions({ id, period }),
    enabled: hasAccess,
  });

  const deleteMutation = useMutation(
    trpc.recurringPayment.deletePeriod.mutationOptions({
      onSuccess: () => {
        toast({ title: "Payment deleted" });
        queryClient.invalidateQueries({ queryKey: trpc.recurringPayment.pathKey() });
        queryClient.invalidateQueries({ queryKey: trpc.approvals.pendingCount.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.approvals.pending.queryKey() });
        router.push(`/recurring-payment/${encodeURIComponent(id)}`);
      },
      onError: (err) => toast({ title: "Could not delete", description: err.message }),
    }),
  );

  if (!hasAccess) return <NoAccessCard />;

  const rp = p?.recurringPayment;
  const deletable = p && !p.poReceivedAt && p.pvs.length === 0;

  return (
    <div className="font-poppins h-full">
      <header className="border-b pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            <Link href="/recurring-payment-register" className="transition hover:text-foreground">
              Recurring payments
            </Link>
            <span>/</span>
            <Link href={`/recurring-payment/${encodeURIComponent(id)}`} className="truncate normal-case tracking-normal transition hover:text-foreground">
              {rp?.name ?? "…"}
            </Link>
            <span>/</span>
            <span className="truncate normal-case tracking-normal text-foreground">{p?.label ?? period}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={router.back}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
            >
              <ChevronLeft className="size-4" />
              Back
            </button>
            {p && canDelete && deletable && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <button
                    type="button"
                    aria-label="Delete payment"
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-red-600"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </AlertDialogTrigger>
                <AlertDialogContent className="bg-card">
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete the {p.label} payment?</AlertDialogTitle>
                    <AlertDialogDescription>
                      It&apos;s removed with its invoice, memo and PO files{p.paymentRequest === "open" ? ", and its payment request is withdrawn" : ""}. You can create it again.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter className="gap-2">
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => deleteMutation.mutate({ periodId: p.id })} className="bg-red-700 hover:bg-red-800">
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </div>

        <div className="mt-3 min-w-0 sm:mt-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            {rp ? rp.name : "Recurring payment"}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            {p ? p.label : <Skeleton className="inline-block h-8 w-48" />}
          </h1>
        </div>

        {p && rp && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground sm:mt-4">
            <PeriodStatusPill progress={p.progress} />
            <FrequencyBadge frequency={rp.frequency} active={rp.active} />
            {p.poNum ? (
              <span>
                PO <span className="font-mono font-medium text-foreground">{p.poNum}</span>
              </span>
            ) : p.poRequired ? (
              <span>No PO number yet</span>
            ) : (
              <span>No PO needed</span>
            )}
            <span>Created {format(new Date(p.createdAt), "d MMM yyyy")}</span>
          </div>
        )}
      </header>

      <div className="mx-auto mt-6 max-w-5xl space-y-6 pb-16 sm:mt-8">
        {isLoading ? (
          <>
            <Skeleton className="h-[140px] w-full rounded-md" />
            <Skeleton className="h-[320px] w-full rounded-md" />
          </>
        ) : !p ? (
          <div className="rounded-md border bg-card p-12 text-center">
            <AlertCircle className="mx-auto size-10 text-muted-foreground/60" />
            <h2 className="mt-4 text-base font-semibold">Could not load this payment</h2>
            <p className="mt-1 text-sm text-muted-foreground">{error?.message || "It may have been deleted."}</p>
            <Link
              href={`/recurring-payment/${encodeURIComponent(id)}`}
              className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
            >
              <ChevronLeft className="size-4" />
              Back to the recurring payment
            </Link>
          </div>
        ) : (
          <>
            <section className="rounded-md border bg-card px-5 py-6 sm:px-8">
              <PeriodTracker progress={p.progress} detail={trackerDetail(p)} />
            </section>
            {p.progress.stageKeys.map((key, i) => {
              switch (key) {
                case "agreement":
                  return <AgreementStage key={key} p={p} index={i} />;
                case "invoice":
                case "memo":
                  return <DocStage key={key} p={p} index={i} kind={key} canManage={canUpdate} />;
                case "purchaseOrder":
                  return <PoStage key={key} p={p} index={i} canManage={canManagePo} canReceive={canReceive} />;
                case "pv":
                  return <PaymentStage key={key} p={p} index={i} canCreatePv={canCreatePv} canLink={canUpdate} />;
              }
            })}
          </>
        )}
      </div>
    </div>
  );
};

// One line under each tracker step.
function trackerDetail(p: PeriodDetail): Partial<Record<string, React.ReactNode>> {
  const posted = p.pvs.filter((pv) => pv.status === "POSTED").length;
  const files = (n: number) => (n ? `${n} file${n === 1 ? "" : "s"}` : undefined);
  const end = agreementStatus(p.recurringPayment.agreementEndsOn);
  return {
    agreement:
      p.recurringPayment.agreementCount === 0
        ? "Not uploaded"
        : end && end.state !== "active"
          ? agreementText(end, p.recurringPayment.agreementEndsOn!)
          : "On file",
    invoice: files(p.files.invoice),
    memo: files(p.files.memo),
    purchaseOrder: p.poReceivedAt
      ? `PO ${p.poNum} · Received ${format(new Date(p.poReceivedAt), "d MMM")}`
      : p.poNum
        ? `PO ${p.poNum} · Awaiting delivery`
        : undefined,
    pv: p.pvs.length
      ? `${p.pvs.length} PV${p.pvs.length === 1 ? "" : "s"}${posted ? ` · ${posted} posted` : " · not posted yet"}`
      : p.paymentRequest === "open"
        ? "Requested · waiting for a PV"
        : p.paymentRequest === "closed"
          ? "Closed without a PV"
          : undefined,
  };
}

export default RecurringPeriodPage;
