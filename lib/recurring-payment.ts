// Recurring payments — shared by the server, the register, the pages and
// the dashboard.
//
// A recurring payment repeats monthly or yearly; each period gets one payment
// that goes through the stages below (those that don't apply are left out).

import type { StageState } from "@/lib/procurement";

export type BillingFrequency = "MONTHLY" | "ANNUAL";

export const FREQUENCY_LABEL: Record<BillingFrequency, string> = {
  MONTHLY: "Monthly",
  ANNUAL: "Annual",
};

export const RECURRING_STAGES = [
  // The recurring payment's agreement: shown when it has one (switch).
  { key: "agreement", label: "Agreement" },
  { key: "invoice", label: "Invoice" },
  { key: "memo", label: "Internal memo" },
  { key: "purchaseOrder", label: "Purchase order" },
  { key: "pv", label: "Payment" },
] as const;

export type RecurringStageKey = (typeof RECURRING_STAGES)[number]["key"];

/** The files: the agreement on the recurring payment, the rest on a period. */
export const RECURRING_FILE_TYPES = {
  agreement: "recurring_agreement",
  invoice: "recurring_invoice",
  memo: "recurring_memo",
  po: "recurring_po",
} as const;

/** A period's own files (referenced by the period's id). */
export const PERIOD_FILE_TYPES = [
  RECURRING_FILE_TYPES.invoice,
  RECURRING_FILE_TYPES.memo,
  RECURRING_FILE_TYPES.po,
] as const;

// ----- Periods -----
// A period is identified by its first day (UTC): the 1st of the month, or
// 1 January. Its key is "2026-12" (monthly) or "2026" (annual).

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const MONTH_NAMES: readonly string[] = MONTHS;

const asDate = (d: Date | string) => (typeof d === "string" ? new Date(d) : d);

/** The period's first day; `month` is 1-12 (ignored for annual). */
export function periodStartFor(frequency: BillingFrequency, year: number, month?: number | null): Date {
  return new Date(Date.UTC(year, frequency === "MONTHLY" ? (month ?? 1) - 1 : 0, 1));
}

// Instants are read in Maldives time (UTC+5, no daylight saving), so a
// record made just after midnight on the 1st falls in the new month.
const MALDIVES_OFFSET_MS = 5 * 60 * 60 * 1000;

/** The start of the period containing `date` (an instant, or a period's start). */
export function periodContaining(frequency: BillingFrequency, date: Date | string): Date {
  const d = new Date(asDate(date).getTime() + MALDIVES_OFFSET_MS);
  return periodStartFor(frequency, d.getUTCFullYear(), d.getUTCMonth() + 1);
}

/** The period `n` periods after `start` (negative goes back). */
export function addPeriods(frequency: BillingFrequency, start: Date | string, n: number): Date {
  const d = asDate(start);
  return frequency === "MONTHLY"
    ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1))
    : new Date(Date.UTC(d.getUTCFullYear() + n, 0, 1));
}

/** "2026-12" or "2026". */
export function periodKey(frequency: BillingFrequency, start: Date | string): string {
  const d = asDate(start);
  const year = String(d.getUTCFullYear());
  return frequency === "MONTHLY" ? `${year}-${String(d.getUTCMonth() + 1).padStart(2, "0")}` : year;
}

/** The period a key names, or null if it isn't one of this frequency's keys. */
export function parsePeriodKey(frequency: BillingFrequency, key: string): Date | null {
  const m = frequency === "MONTHLY" ? /^(\d{4})-(\d{2})$/.exec(key) : /^(\d{4})$/.exec(key);
  if (!m) return null;
  const year = Number(m[1]);
  const month = m[2] ? Number(m[2]) : 1;
  if (month < 1 || month > 12) return null;
  return periodStartFor(frequency, year, month);
}

/** "December 2026" or "2026". */
export function periodLabel(frequency: BillingFrequency, start: Date | string): string {
  const d = asDate(start);
  return frequency === "MONTHLY" ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : String(d.getUTCFullYear());
}

/** "Dec 2026" or "2026". */
export function periodShortLabel(frequency: BillingFrequency, start: Date | string): string {
  const d = asDate(start);
  return frequency === "MONTHLY" ? `${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}` : String(d.getUTCFullYear());
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far ahead the next period counts as upcoming. */
export const UPCOMING_DAYS = 31;

/**
 * Periods with no payment yet: `missing` from the period the recurring
 * payment was created in (`since`) up to the current one (oldest first), and
 * `upcoming`, the next period if it starts within UPCOMING_DAYS.
 */
export function outstandingPeriods(
  frequency: BillingFrequency,
  since: Date | string,
  existingStarts: (Date | string)[],
  now: Date = new Date(),
): { missing: Date[]; upcoming: Date | null } {
  const have = new Set(existingStarts.map((d) => periodKey(frequency, d)));
  const current = periodContaining(frequency, now);
  const missing: Date[] = [];
  const first = periodContaining(frequency, since);
  for (let p = first; p <= current; p = addPeriods(frequency, p, 1)) {
    if (!have.has(periodKey(frequency, p))) missing.push(p);
  }
  const next = addPeriods(frequency, current, 1);
  const soon = next.getTime() - now.getTime() <= UPCOMING_DAYS * DAY_MS;
  const upcoming = soon && !have.has(periodKey(frequency, next)) ? next : null;
  return { missing, upcoming };
}

// ----- The agreement's end -----

/** How many days before its end an agreement is flagged as ending. */
export const AGREEMENT_WARN_DAYS = 30;

export type AgreementState = "active" | "ending" | "ended";

/**
 * Where the agreement stands on `now` (Maldives time): ended once its end
 * date has passed, ending within AGREEMENT_WARN_DAYS of it. Null without one.
 */
export function agreementStatus(
  endsOn: Date | string | null | undefined,
  now: Date = new Date(),
): { state: AgreementState; daysLeft: number } | null {
  if (!endsOn) return null;
  const local = new Date(now.getTime() + MALDIVES_OFFSET_MS);
  const today = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const end = asDate(endsOn);
  const daysLeft = Math.round((Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) - today) / DAY_MS);
  return { state: daysLeft < 0 ? "ended" : daysLeft <= AGREEMENT_WARN_DAYS ? "ending" : "active", daysLeft };
}

/** "Ends 31 Mar 2027", "Ends in 12 days", "Ends today" or "Ended 3 days ago". */
export function agreementText(status: { state: AgreementState; daysLeft: number }, endsOn: Date | string): string {
  const d = asDate(endsOn);
  const date = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}`;
  const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
  if (status.state === "ended") return `Ended ${date} (${days(-status.daysLeft)} ago)`;
  if (status.state === "ending") return status.daysLeft === 0 ? `Ends today (${date})` : `Ends in ${days(status.daysLeft)} (${date})`;
  return `Ends ${date}`;
}

// ----- A period's stages -----

/** What a period's progress depends on. */
export interface PeriodLike {
  /** The recurring payment has an agreement (its switch)… */
  includesAgreement: boolean;
  /** …and it's uploaded. */
  hasAgreement: boolean;
  invoiceRequired: boolean;
  memoRequired: boolean;
  poRequired: boolean;
  files: { invoice: number; memo: number; po: number };
  poNum: string | null;
  poReceivedAt: Date | string | null;
  paymentRequestedAt: Date | string | null;
  pvs: { status: string }[];
}

/** The required documents still missing before the payment request can open. */
export function requiredDocsMissing(p: Pick<PeriodLike, "invoiceRequired" | "memoRequired" | "files">): string[] {
  const missing: string[] = [];
  if (p.invoiceRequired && p.files.invoice === 0) missing.push("invoice");
  if (p.memoRequired && p.files.memo === 0) missing.push("internal memo");
  return missing;
}

export interface PeriodProgress {
  stages: Partial<Record<RecurringStageKey, StageState>>;
  /** The stages shown for this period, in order. */
  stageKeys: RecurringStageKey[];
  /** Completed once a PV is posted. */
  completed: boolean;
  currentStage: RecurringStageKey | null;
}

export function periodProgress(p: PeriodLike): PeriodProgress {
  const all: Record<RecurringStageKey, StageState> = {
    agreement: p.hasAgreement ? "done" : "empty",
    invoice: p.files.invoice > 0 ? "done" : "empty",
    memo: p.files.memo > 0 ? "done" : "empty",
    purchaseOrder: p.poReceivedAt ? "done" : p.poNum || p.files.po > 0 ? "in-progress" : "empty",
    pv: p.pvs.some((x) => x.status === "POSTED")
      ? "done"
      : p.pvs.length > 0 || p.paymentRequestedAt
        ? "in-progress"
        : "empty",
  };
  const shown: Record<RecurringStageKey, boolean> = {
    agreement: p.includesAgreement,
    invoice: p.invoiceRequired,
    memo: p.memoRequired,
    purchaseOrder: p.poRequired,
    pv: true,
  };
  const stageKeys = RECURRING_STAGES.map((s) => s.key).filter((k) => shown[k]);
  const stages = Object.fromEntries(stageKeys.map((k) => [k, all[k]])) as PeriodProgress["stages"];
  // The agreement belongs to the recurring payment, so it doesn't start a period.
  const currentStage = [...stageKeys].reverse().find((k) => k !== "agreement" && stages[k] !== "empty") ?? null;
  return { stages, stageKeys, completed: all.pv === "done", currentStage };
}

/** "Completed", "Ongoing · Invoice" or "Not started". */
export function periodStatusLabel(progress: PeriodProgress): string {
  if (progress.completed) return "Completed";
  if (!progress.currentStage) return "Not started";
  return `Ongoing · ${RECURRING_STAGES.find((s) => s.key === progress.currentStage)?.label ?? ""}`;
}

/** The tracker's steps, in order. */
export const periodSteps = (progress: PeriodProgress) =>
  progress.stageKeys.map((key) => ({
    key,
    label: RECURRING_STAGES.find((s) => s.key === key)!.label,
    state: progress.stages[key] ?? ("empty" as StageState),
  }));

/** The payment page. */
export const periodHref = (recurringPaymentId: string, frequency: BillingFrequency, start: Date | string) =>
  `/recurring-payment/${encodeURIComponent(recurringPaymentId)}/${periodKey(frequency, start)}`;
