import type { Prisma, PrismaClient } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import {
  PERIOD_FILE_TYPES,
  RECURRING_FILE_TYPES,
  periodLabel,
  requiredDocsMissing,
} from "@/lib/recurring-payment";
import type { PvBundleDoc } from "./procurement";

type Tx = Prisma.TransactionClient;
type FileCountDb = Pick<PrismaClient, "attachment"> | Tx;

/**
 * A period's payment request that's still open: raised, no PV has joined,
 * and Budget staff haven't closed it. Mirrors paymentRequestState.
 */
export const openRecurringRequestWhere = {
  paymentRequestedAt: { not: null },
  paymentRequestClosedAt: null,
  pvs: { none: {} },
} satisfies Prisma.RecurringPaymentPeriodWhereInput;

/** How many invoice, memo and PO files a period has. */
export async function periodFileCounts(db: FileCountDb, periodId: string) {
  const rows = await db.attachment.groupBy({
    by: ["reference_type"],
    where: { reference_id: periodId, reference_type: { in: [...PERIOD_FILE_TYPES] } },
    _count: { _all: true },
  });
  const count = (type: string) => rows.find((r) => r.reference_type === type)?._count._all ?? 0;
  return {
    invoice: count(RECURRING_FILE_TYPES.invoice),
    memo: count(RECURRING_FILE_TYPES.memo),
    po: count(RECURRING_FILE_TYPES.po),
  };
}

/** "Internet · December 2026". */
export const periodName = (p: { periodStart: Date; recurringPayment: { name: string; frequency: "MONTHLY" | "ANNUAL" } }) =>
  `${p.recurringPayment.name} · ${periodLabel(p.recurringPayment.frequency, p.periodStart)}`;

/** Thrown inside a period file's transaction when the period can't take it. */
export class PeriodFileRefusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

// Unconditional, so it always takes the row lock; the caller then reads
// current state.
const lockPeriod = (tx: Tx, id: string) =>
  tx.recurringPaymentPeriod.updateMany({ where: { id }, data: { updatedAt: new Date() } });

/**
 * A payment without a PO is requested once its required documents are all
 * uploaded, and withdrawn if one is removed (files are fixed once a PV has
 * joined, so this never withdraws a paid one). Call with the row locked.
 */
async function syncAutoRequest(tx: Tx, periodId: string, actorId: string, label: string) {
  const p = await tx.recurringPaymentPeriod.findUnique({
    where: { id: periodId },
    select: { poRequired: true, invoiceRequired: true, memoRequired: true, paymentRequestedAt: true },
  });
  if (!p || p.poRequired) return;
  const missing = requiredDocsMissing({ ...p, files: await periodFileCounts(tx, periodId) });
  if (!p.paymentRequestedAt && missing.length === 0) {
    await tx.recurringPaymentPeriod.update({
      where: { id: periodId },
      data: { paymentRequestedAt: new Date(), paymentRequestClosedAt: null },
    });
    await tx.approvalEvent.create({
      data: { kind: "PAYMENT_REQUESTED", recurringPaymentPeriodId: periodId, actorId, comment: `${label} uploaded` },
    });
  } else if (p.paymentRequestedAt && missing.length > 0) {
    await tx.recurringPaymentPeriod.update({
      where: { id: periodId },
      data: { paymentRequestedAt: null, paymentRequestClosedAt: null },
    });
    await tx.approvalEvent.create({
      data: { kind: "PAYMENT_REQUEST_WITHDRAWN", recurringPaymentPeriodId: periodId, actorId, comment: `${label} removed` },
    });
  }
}

/** In the upload's transaction, after the row is created. */
export async function periodFileAdded(tx: Tx, type: string, periodId: string, actorId: string, label: string) {
  await lockPeriod(tx, periodId);
  const p = await tx.recurringPaymentPeriod.findUnique({ where: { id: periodId }, select: { poRequired: true } });
  if (!p) throw new PeriodFileRefusal(404, "Payment not found");
  if (type === RECURRING_FILE_TYPES.po && !p.poRequired) {
    throw new PeriodFileRefusal(409, "This payment doesn't need a PO.");
  }
  await syncAutoRequest(tx, periodId, actorId, label);
}

/**
 * In the delete's transaction, after the row is removed: refuses once the
 * files are fixed (a PO payment once received; one without a PO once a PV
 * has joined), else withdraws an automatic request a missing document undoes.
 */
export async function periodFileRemoved(tx: Tx, periodId: string, actorId: string, label: string) {
  await lockPeriod(tx, periodId);
  const p = await tx.recurringPaymentPeriod.findUnique({
    where: { id: periodId },
    select: { poRequired: true, poReceivedAt: true, pvs: { select: { pvNum: true }, take: 1 } },
  });
  if (!p) return;
  if (p.poRequired && p.poReceivedAt) {
    throw new PeriodFileRefusal(409, "The PO has been received, so this payment's files are kept. Undo the receipt to remove one.");
  }
  if (!p.poRequired && p.pvs.length > 0) {
    throw new PeriodFileRefusal(409, `PV ${p.pvs[0].pvNum} has been raised for this payment, so its files are kept.`);
  }
  await syncAutoRequest(tx, periodId, actorId, label);
}

/**
 * A PV may be created straight into a period (from its payment request)
 * once the payment request has been raised.
 */
export async function assertPeriodPayable(db: Pick<PrismaClient, "recurringPaymentPeriod">, periodId: string) {
  const p = await db.recurringPaymentPeriod.findUnique({
    where: { id: periodId },
    select: { paymentRequestedAt: true, periodStart: true, recurringPayment: { select: { name: true, frequency: true } } },
  });
  if (!p) throw new TRPCError({ code: "BAD_REQUEST", message: "That recurring payment no longer exists." });
  if (!p.paymentRequestedAt) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `${periodName(p)} hasn't been sent for payment yet.`,
    });
  }
}

/** What a new PV takes from its period (see pvRecurringPrefill). */
export type RecurringPrefill = {
  periodId: string;
  label: string;
  poNum: string | null;
  notes: string;
  /** One per uploaded invoice (at least one line). */
  invoices: { invoiceNumber: string | null; comments: string }[];
  /** The recurring payment's PV template, applied first. */
  template: { id: string; name: string } | null;
};

/**
 * The values a new PV for a period starts with: its PV template, then its PO
 * number, "<name> – <period>" as notes and invoice comments, and an invoice
 * line per uploaded invoice. Null until the payment request is raised.
 */
export async function pvRecurringPrefill(
  db: Pick<PrismaClient, "recurringPaymentPeriod" | "attachment">,
  periodId: string,
): Promise<RecurringPrefill | null> {
  const p = await db.recurringPaymentPeriod.findUnique({
    where: { id: periodId },
    select: {
      id: true,
      periodStart: true,
      poNum: true,
      paymentRequestedAt: true,
      recurringPayment: { select: { name: true, frequency: true, pvTemplate: { select: { id: true, name: true } } } },
    },
  });
  if (!p?.paymentRequestedAt) return null;
  const label = periodLabel(p.recurringPayment.frequency, p.periodStart);
  const notes = `${p.recurringPayment.name} – ${label}`;
  // Its number is what was typed at upload; without one the description is
  // just the file name.
  const files = await db.attachment.findMany({
    where: { reference_id: p.id, reference_type: RECURRING_FILE_TYPES.invoice },
    select: { description: true, originalName: true },
    orderBy: { id: "asc" },
  });
  const invoices = (files.length ? files : [null]).map((f) => {
    const typed = f?.description.trim();
    return { invoiceNumber: typed && typed !== f?.originalName ? typed : null, comments: notes };
  });
  return {
    periodId: p.id,
    label: `${p.recurringPayment.name} · ${label}`,
    poNum: p.poNum,
    notes,
    invoices,
    template: p.recurringPayment.pvTemplate,
  };
}

type BundleFile = { id: number; mimeType: string | null; originalName: string | null; description: string };

/**
 * A recurring payment PV's reference documents, in print order: invoices,
 * the PO, the internal memo, the agreement. Only what the user may read is
 * listed (the attachment rules); the rest are named in `withheld`.
 */
export async function recurringBundleDocs(
  db: Pick<PrismaClient, "recurringPaymentPeriod" | "attachment">,
  periodId: string,
  // The attachment read rule (passed in: attachment-policy imports this file).
  canRead: (type: string, referenceId: string) => Promise<boolean>,
): Promise<{ docs: PvBundleDoc[]; withheld: string[] } | null> {
  const period = await db.recurringPaymentPeriod.findUnique({
    where: { id: periodId },
    select: { id: true, recurringPaymentId: true },
  });
  if (!period) return null;
  const files = await db.attachment.findMany({
    where: {
      OR: [
        { reference_id: period.id, reference_type: { in: [...PERIOD_FILE_TYPES] } },
        { reference_id: period.recurringPaymentId, reference_type: RECURRING_FILE_TYPES.agreement },
      ],
    },
    select: { id: true, mimeType: true, originalName: true, description: true, reference_type: true },
    orderBy: { id: "asc" },
  });
  const has = (type: string) => files.some((f) => f.reference_type === type);
  const periodOk =
    PERIOD_FILE_TYPES.some(has) && (await canRead(RECURRING_FILE_TYPES.invoice, period.id));
  const agreementOk =
    has(RECURRING_FILE_TYPES.agreement) && (await canRead(RECURRING_FILE_TYPES.agreement, period.recurringPaymentId));

  const docs: PvBundleDoc[] = [];
  const withheld: string[] = [];
  const group = (type: string, label: string, ok: boolean) => {
    const rows: BundleFile[] = files
      .filter((f) => f.reference_type === type)
      .map(({ id, mimeType, originalName, description }) => ({ id, mimeType, originalName, description }));
    if (!rows.length) return;
    if (ok) docs.push({ kind: "files", label, files: rows });
    else withheld.push(label);
  };
  group(RECURRING_FILE_TYPES.invoice, "Invoice", periodOk);
  group(RECURRING_FILE_TYPES.po, "Purchase order", periodOk);
  group(RECURRING_FILE_TYPES.memo, "Internal memo", periodOk);
  group(RECURRING_FILE_TYPES.agreement, "Agreement", agreementOk);
  return { docs, withheld };
}

/**
 * In an agreement delete's transaction, after the row is removed: with the
 * last agreement gone, its end date goes too (a new one gets its own).
 */
export async function agreementFileRemoved(tx: Tx, recurringPaymentId: string) {
  await tx.recurringPayment.updateMany({ where: { id: recurringPaymentId }, data: { updatedAt: new Date() } });
  const left = await tx.attachment.count({
    where: { reference_id: recurringPaymentId, reference_type: RECURRING_FILE_TYPES.agreement },
  });
  if (left === 0) {
    await tx.recurringPayment.updateMany({ where: { id: recurringPaymentId }, data: { agreementEndsOn: null } });
  }
}
