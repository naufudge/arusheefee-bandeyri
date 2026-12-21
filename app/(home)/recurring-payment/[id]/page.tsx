"use client";

import React, { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, CalendarClock, CalendarPlus, ChevronLeft, FileSignature, ListChecks, Pencil, Trash2 } from "lucide-react";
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
import { AttachmentSection } from "@/components/attachments/AttachmentSection";
import { RecurringPaymentDialog } from "@/components/recurring-payment/RecurringPaymentDialog";
import { NewPaymentDialog } from "@/components/recurring-payment/NewPaymentDialog";
import { AgreementEndDialog } from "@/components/recurring-payment/AgreementEndDialog";
import {
  AgreementEndPill,
  BUTTON,
  FrequencyBadge,
  LABEL,
  PeriodStatusPill,
  PeriodTracker,
  RequirementChips,
  requestText,
} from "@/components/recurring-payment/bits";
import { useHasPermission } from "@/hooks/use-permissions";
import { useToast } from "@/hooks/use-toast";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { RECURRING_FILE_TYPES, parsePeriodKey } from "@/lib/recurring-payment";

const RecurringPaymentPage = ({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ new?: string }>;
}) => {
  const { id } = use(params);
  // From the dashboard: open New payment on that period.
  const { new: newKey } = use(searchParams);
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const hasAccess = useHasPermission(PERMISSIONS.RECURRING_READ);
  const canCreate = useHasPermission(PERMISSIONS.RECURRING_CREATE);
  const canUpdate = useHasPermission(PERMISSIONS.RECURRING_UPDATE);
  const canDelete = useHasPermission(PERMISSIONS.RECURRING_DELETE);

  const { data: rp, isLoading, error } = useQuery({
    ...trpc.recurringPayment.getById.queryOptions({ id }),
    enabled: hasAccess,
  });

  const deleteMutation = useMutation(
    trpc.recurringPayment.delete.mutationOptions({
      onSuccess: () => {
        toast({ title: "Recurring payment deleted" });
        queryClient.invalidateQueries({ queryKey: trpc.recurringPayment.pathKey() });
        router.push("/recurring-payment-register");
      },
      onError: (err) => toast({ title: "Could not delete", description: err.message }),
    }),
  );

  if (!hasAccess) return <NoAccessCard />;

  const existingKeys = rp?.periods.map((p) => p.key) ?? [];
  const askedKey = rp && newKey && parsePeriodKey(rp.frequency, newKey) && !existingKeys.includes(newKey) ? newKey : null;

  return (
    <div className="font-poppins h-full">
      <header className="border-b pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            <Link href="/recurring-payment-register" className="transition hover:text-foreground">
              Recurring payments
            </Link>
            <span>/</span>
            <span className="truncate normal-case tracking-normal text-foreground">{rp?.name ?? "…"}</span>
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
            {rp && canUpdate && (
              <RecurringPaymentDialog
                recurring={{ ...rp, paymentCount: rp.periods.length }}
                trigger={
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
                  >
                    <Pencil className="size-4" />
                    Edit
                  </button>
                }
              />
            )}
            {rp && canDelete && rp.periods.length === 0 && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <button
                    type="button"
                    aria-label="Delete recurring payment"
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-red-600"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </AlertDialogTrigger>
                <AlertDialogContent className="bg-card">
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete “{rp.name}”?</AlertDialogTitle>
                    <AlertDialogDescription>It&apos;s removed with its agreement files. It has no payments.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter className="gap-2">
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => deleteMutation.mutate({ id: rp.id })} className="bg-red-700 hover:bg-red-800">
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </div>

        <div className="mt-3 min-w-0 sm:mt-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Recurring payment</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            {rp ? rp.name : <Skeleton className="inline-block h-8 w-64" />}
          </h1>
        </div>

        {rp && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground sm:mt-4">
            <FrequencyBadge frequency={rp.frequency} active={rp.active} />
            <RequirementChips {...rp} hasAgreement={rp.includesAgreement} />
            <AgreementEndPill endsOn={rp.agreementEndsOn} quiet />
            <span>PV template: {rp.pvTemplate ? <span className="font-medium text-foreground">{rp.pvTemplate.name}</span> : "none"}</span>
            <span>
              Set up {format(new Date(rp.createdAt), "d MMM yyyy")}
              {rp.createdBy ? ` by ${rp.createdBy.name}` : ""}
            </span>
          </div>
        )}
      </header>

      <div className="mx-auto mt-6 max-w-5xl space-y-6 pb-16 sm:mt-8">
        {isLoading ? (
          <>
            <Skeleton className="h-[140px] w-full rounded-md" />
            <Skeleton className="h-[320px] w-full rounded-md" />
          </>
        ) : !rp ? (
          <div className="rounded-md border bg-card p-12 text-center">
            <AlertCircle className="mx-auto size-10 text-muted-foreground/60" />
            <h2 className="mt-4 text-base font-semibold">Could not load this recurring payment</h2>
            <p className="mt-1 text-sm text-muted-foreground">{error?.message || "It may have been deleted."}</p>
            <Link
              href="/recurring-payment-register"
              className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
            >
              <ChevronLeft className="size-4" />
              Back to recurring payments
            </Link>
          </div>
        ) : (
          <>
            <section className="rounded-md border bg-card">
              <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
                <ListChecks className="size-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold">Payments</h2>
                {rp.periods.length > 0 && (
                  <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">{rp.periods.length}</span>
                )}
                {canCreate && (
                  <div className="ml-auto">
                    <NewPaymentDialog
                      recurring={rp}
                      existingKeys={existingKeys}
                      defaultKey={askedKey ?? rp.suggestedKey}
                      defaultOpen={Boolean(askedKey)}
                      trigger={
                        <button
                          type="button"
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-foreground bg-foreground px-2.5 text-xs font-medium text-background transition hover:bg-foreground/90"
                        >
                          <CalendarPlus className="size-3.5" />
                          New payment
                        </button>
                      }
                    />
                  </div>
                )}
              </header>
              {(rp.missing.length > 0 || rp.upcoming) && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b bg-amber-50/50 px-4 py-2.5 text-xs dark:bg-amber-900/10 sm:px-5">
                  <AlertTriangle className="size-3.5 text-amber-600" />
                  {rp.missing.length > 0 && (
                    <span>
                      Missing: <span className="font-medium">{rp.missing.map((m) => m.label).join(", ")}</span>
                    </span>
                  )}
                  {rp.upcoming && (
                    <span className="text-muted-foreground">
                      {rp.missing.length > 0 ? "· " : ""}Upcoming: {rp.upcoming.label}
                    </span>
                  )}
                </div>
              )}
              {rp.periods.length === 0 ? (
                <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">
                  No payments yet. Create one for each {rp.frequency === "MONTHLY" ? "month" : "year"}.
                </p>
              ) : (
                <ul className="divide-y">
                  {rp.periods.map((p) => (
                    <li key={p.id}>
                      <Link
                        href={`/recurring-payment/${encodeURIComponent(rp.id)}/${p.key}`}
                        className="flex min-w-0 flex-col gap-2 px-4 py-3 transition hover:bg-muted/30 sm:flex-row sm:items-center sm:gap-5 sm:px-5"
                      >
                        <span className="w-[150px] shrink-0 text-sm font-medium">{p.label}</span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <PeriodStatusPill progress={p.progress} />
                            {p.poNum && <span className="font-mono text-[11px] text-muted-foreground">PO {p.poNum}</span>}
                            {p.pvs.map((pv) => (
                              <span key={pv.id} className="font-mono text-[11px] text-muted-foreground">
                                PV {pv.pvNum}
                              </span>
                            ))}
                          </span>
                          <span className="mt-1 block truncate text-[11px] text-muted-foreground">{requestText(p)}</span>
                        </span>
                        <PeriodTracker progress={p.progress} compact />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Only when it has an agreement (switched on under Edit). */}
            {rp.includesAgreement && (
              <section className="rounded-md border bg-card">
                <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
                  <FileSignature className="size-4 text-muted-foreground" />
                  <h2 className="text-sm font-semibold">Agreement</h2>
                  <span className="text-[11px] text-muted-foreground">
                    Each payment shows it as its first stage and its PV carries it.
                  </span>
                </header>
                {rp.agreementCount > 0 ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3 sm:px-5">
                    <span className={LABEL}>Ends</span>
                    {rp.agreementEndsOn ? (
                      <AgreementEndPill endsOn={rp.agreementEndsOn} />
                    ) : (
                      <span className="text-xs text-muted-foreground">No end date yet</span>
                    )}
                    {canUpdate && (
                      <AgreementEndDialog
                        recurringPaymentId={rp.id}
                        endsOn={rp.agreementEndsOn}
                        trigger={
                          <button type="button" className={`${BUTTON} ml-auto`}>
                            <CalendarClock className="size-3.5" />
                            {rp.agreementEndsOn ? "Change end date" : "Add end date"}
                          </button>
                        }
                      />
                    )}
                  </div>
                ) : (
                  canUpdate && (
                    <p className="border-b px-4 py-3 text-xs text-muted-foreground sm:px-5">
                      Upload the agreement, then add the date it ends to be warned before it does.
                    </p>
                  )
                )}
                <div className="p-4 sm:p-5">
                  <AttachmentSection
                    referenceType={RECURRING_FILE_TYPES.agreement}
                    referenceId={rp.id}
                    title="Agreement"
                    accept="application/pdf,image/png,image/jpeg"
                    descriptionPlaceholder="Description (optional)"
                    canAdd={canUpdate}
                    canDelete={canUpdate}
                    onChange={() => queryClient.invalidateQueries({ queryKey: trpc.recurringPayment.pathKey() })}
                  />
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default RecurringPaymentPage;
