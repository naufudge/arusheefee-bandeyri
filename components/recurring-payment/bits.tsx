import React from "react";
import type { inferRouterOutputs } from "@trpc/server";
import { cn } from "@/lib/utils";
import { ProgressPill, StepTracker } from "@/components/procurement/StageTracker";
import {
  FREQUENCY_LABEL,
  agreementStatus,
  agreementText,
  periodStatusLabel,
  periodSteps,
  type BillingFrequency,
  type PeriodProgress,
} from "@/lib/recurring-payment";
import type { AppRouter } from "@/server/routers/_app";

type Outputs = inferRouterOutputs<AppRouter>["recurringPayment"];
export type RecurringListRow = Outputs["list"][number];
export type RecurringDetail = Outputs["getById"];
export type PeriodDetail = Outputs["getPeriod"];
export type PeriodSummary = RecurringDetail["periods"][number];

export const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
export const BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";

export function FrequencyBadge({ frequency, active = true }: { frequency: BillingFrequency; active?: boolean }) {
  return (
    <span className="rounded-full border px-2 py-0.5 text-[10.5px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
      {FREQUENCY_LABEL[frequency]}
      {active ? "" : " · stopped"}
    </span>
  );
}

/** What each payment needs, e.g. "Invoice · Internal memo · PO". */
export function RequirementChips({
  invoiceRequired,
  memoRequired,
  poRequired,
  hasAgreement,
}: {
  invoiceRequired: boolean;
  memoRequired: boolean;
  poRequired: boolean;
  hasAgreement?: boolean;
}) {
  const chips = [
    hasAgreement && "Agreement",
    invoiceRequired && "Invoice",
    memoRequired && "Internal memo",
    poRequired && "PO",
  ].filter((c): c is string => Boolean(c));
  if (chips.length === 0) return <span className="text-[11px] text-muted-foreground">No documents needed</span>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {chips.map((c) => (
        <span key={c} className="rounded border bg-background px-1.5 py-0.5 text-[10.5px] text-muted-foreground">
          {c}
        </span>
      ))}
    </span>
  );
}

/** "Completed", "Ongoing · Invoice" or "Not started". */
export function PeriodStatusPill({ progress }: { progress: PeriodProgress }) {
  return <ProgressPill label={periodStatusLabel(progress)} completed={progress.completed} started={Boolean(progress.currentStage)} />;
}

export function PeriodTracker({
  progress,
  detail,
  compact,
}: {
  progress: PeriodProgress;
  detail?: Partial<Record<string, React.ReactNode>>;
  compact?: boolean;
}) {
  return <StepTracker steps={periodSteps(progress)} label={periodStatusLabel(progress)} detail={detail} compact={compact} />;
}

/** The payment request's state in a few words. */
export function requestText(p: Pick<PeriodSummary, "paymentRequest" | "poRequired" | "poReceivedAt" | "missingDocs">): string {
  if (p.paymentRequest === "open") return "Payment requested · waiting for a PV";
  if (p.paymentRequest === "closed") return "Payment request closed without a PV";
  if (p.paymentRequest === "paid") return "PV raised";
  const waiting = [...p.missingDocs, ...(p.poRequired && !p.poReceivedAt ? ["PO receipt"] : [])];
  if (!waiting.length) return "Not requested yet";
  const list = waiting.length === 1 ? waiting[0] : `${waiting.slice(0, -1).join(", ")} and ${waiting[waiting.length - 1]}`;
  return `Waiting for the ${list}`;
}

/**
 * The agreement's end: amber within AGREEMENT_WARN_DAYS of it, red once it
 * has passed. `quiet` shows nothing while it isn't near (for lists).
 */
export function AgreementEndPill({ endsOn, quiet = false }: { endsOn: Date | string | null | undefined; quiet?: boolean }) {
  const status = agreementStatus(endsOn);
  if (!status || !endsOn || (quiet && status.state === "active")) return null;
  const text = agreementText(status, endsOn);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
        status.state === "ended" &&
          "border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-900/20 dark:text-red-300",
        status.state === "ending" &&
          "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-300",
        status.state === "active" && "border-border bg-muted/40 text-muted-foreground",
      )}
    >
      {/* In a list it needs its subject: "Agreement ends in 12 days (…)". */}
      {quiet ? `Agreement ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text}
    </span>
  );
}

export function Pill({ tone, children }: { tone: "done" | "active" | "idle"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "rounded-full border px-2 py-0.5 text-[11px] font-medium",
        tone === "done" &&
          "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-900/20 dark:text-emerald-300",
        tone === "active" &&
          "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-300",
        tone === "idle" && "border-border bg-muted/40 text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}
