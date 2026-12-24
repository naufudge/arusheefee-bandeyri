import { TRPCError } from "@trpc/server";
import { assertUnchangedSince } from "../lib/edit-guard";
import { Prisma, type PrismaClient } from "@prisma/client";
import { router, permissionProcedure } from "../trpc";
import {
  createPeriodSchema,
  createRecurringPaymentSchema,
  periodIdSchema,
  periodPvSchema,
  periodReasonSchema,
  receivePeriodPoSchema,
  recurringPaymentIdSchema,
  recurringPeriodRefSchema,
  setPeriodPoSchema,
  updateRecurringPaymentSchema,
  setAgreementEndSchema,
} from "../schemas/recurring-payment.schema";
import { resolvePvLink, tidyPoNum } from "../lib/procurement";
import { claimPoNumber, joinPvsByPo, poTakenError } from "../lib/po-number";
import { openRecurringRequestWhere, periodFileCounts } from "../lib/recurring-payment";
import { equalsCi } from "../lib/search";
import { paymentRequestState } from "@/lib/procurement";
import {
  PERIOD_FILE_TYPES,
  RECURRING_FILE_TYPES,
  addPeriods,
  agreementStatus,
  outstandingPeriods,
  parsePeriodKey,
  periodContaining,
  periodKey,
  periodLabel,
  periodProgress,
  periodStartFor,
  requiredDocsMissing,
  type BillingFrequency,
} from "@/lib/recurring-payment";
import { deleteFile } from "@/lib/sharepoint";
import { pvTotal } from "@/utils/currency";

type Db = PrismaClient | Prisma.TransactionClient;

// Enough of a period to show its row and work out its progress.
const periodSelect = {
  id: true,
  periodStart: true,
  invoiceRequired: true,
  memoRequired: true,
  poRequired: true,
  poNum: true,
  poReceivedAt: true,
  poReceivingDocNum: true,
  paymentRequestedAt: true,
  paymentRequestClosedAt: true,
  createdAt: true,
  pvs: {
    select: {
      id: true,
      pvNum: true,
      status: true,
      vendor: true,
      date: true,
      currency: true,
      exchangeRate: true,
      invoices: { select: { invoiceTotal: true } },
    },
    orderBy: { date: "asc" },
  },
} satisfies Prisma.RecurringPaymentPeriodSelect;

type PeriodRow = Prisma.RecurringPaymentPeriodGetPayload<{ select: typeof periodSelect }>;
type Files = { invoice: number; memo: number; po: number };

const recurringSelect = {
  id: true,
  name: true,
  frequency: true,
  active: true,
  includesAgreement: true,
  agreementEndsOn: true,
  invoiceRequired: true,
  memoRequired: true,
  poRequired: true,
  pvTemplate: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.RecurringPaymentSelect;

/** File counts per period, and agreement counts per recurring payment, in one query each. */
async function fileCounts(db: Db, periodIds: string[], recurringIds: string[]) {
  const [periodRows, agreementRows] = await Promise.all([
    periodIds.length
      ? db.attachment.groupBy({
          by: ["reference_id", "reference_type"],
          where: { reference_id: { in: periodIds }, reference_type: { in: [...PERIOD_FILE_TYPES] } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    recurringIds.length
      ? db.attachment.groupBy({
          by: ["reference_id"],
          where: { reference_id: { in: recurringIds }, reference_type: RECURRING_FILE_TYPES.agreement },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);
  const files = (periodId: string): Files => {
    const n = (type: string) =>
      periodRows.find((r) => r.reference_id === periodId && r.reference_type === type)?._count._all ?? 0;
    return { invoice: n(RECURRING_FILE_TYPES.invoice), memo: n(RECURRING_FILE_TYPES.memo), po: n(RECURRING_FILE_TYPES.po) };
  };
  const agreements = (recurringId: string) => agreementRows.find((r) => r.reference_id === recurringId)?._count._all ?? 0;
  return { files, agreements };
}

type Agreement = { included: boolean; uploaded: boolean };

/** The agreement as every view shows it: nothing while it's switched off. */
const agreementView = (rp: { includesAgreement: boolean; agreementEndsOn: Date | null }, count: number) => ({
  agreementCount: rp.includesAgreement ? count : 0,
  agreementEndsOn: rp.includesAgreement ? rp.agreementEndsOn : null,
});

// A period with its derived state, as every view shows it.
function summarizePeriod(p: PeriodRow, frequency: BillingFrequency, agreement: Agreement, files: Files) {
  return {
    id: p.id,
    periodStart: p.periodStart,
    key: periodKey(frequency, p.periodStart),
    label: periodLabel(frequency, p.periodStart),
    invoiceRequired: p.invoiceRequired,
    memoRequired: p.memoRequired,
    poRequired: p.poRequired,
    poNum: p.poNum,
    poReceivedAt: p.poReceivedAt,
    poReceivingDocNum: p.poReceivingDocNum,
    paymentRequestedAt: p.paymentRequestedAt,
    paymentRequestClosedAt: p.paymentRequestClosedAt,
    paymentRequest: paymentRequestState({
      requestedAt: p.paymentRequestedAt,
      closedAt: p.paymentRequestClosedAt,
      pvCount: p.pvs.length,
    }),
    missingDocs: requiredDocsMissing({ ...p, files }),
    files,
    createdAt: p.createdAt,
    pvs: p.pvs.map((pv) => {
      const total = pvTotal(pv);
      return {
        id: pv.id,
        pvNum: pv.pvNum,
        status: pv.status,
        vendor: pv.vendor,
        date: pv.date,
        currency: pv.currency,
        total: total.doc,
        totalMvr: total.mvr,
      };
    }),
    progress: periodProgress({ ...p, includesAgreement: agreement.included, hasAgreement: agreement.uploaded, files }),
  };
}

/** Missing (since it was created) and upcoming periods, with their keys and labels. */
function outstanding(
  rp: { frequency: BillingFrequency; createdAt: Date; active: boolean },
  starts: Date[],
  now = new Date(),
) {
  if (!rp.active) return { missing: [], upcoming: null };
  const { missing, upcoming } = outstandingPeriods(rp.frequency, rp.createdAt, starts, now);
  const named = (d: Date) => ({ key: periodKey(rp.frequency, d), label: periodLabel(rp.frequency, d) });
  return { missing: missing.map(named), upcoming: upcoming ? named(upcoming) : null };
}

const notFound = () => new TRPCError({ code: "NOT_FOUND", message: "Recurring payment not found" });
const periodNotFound = () => new TRPCError({ code: "NOT_FOUND", message: "Payment not found" });

/** UTC midnight of the picked day, so a date can't shift across the timezone. */
const dayOnly = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

// "PO set to X", "PO changed from X to Y" or "PO X removed".
function poChange(from: string | null, to: string | null): string {
  if (!from) return `PO set to ${to}`;
  if (!to) return `PO ${from} removed`;
  return `PO changed from ${from} to ${to}`;
}

type RecurringInput = { name: string; pvTemplateId?: string | null };

/** Checks what create and update share. */
async function checkFields(db: PrismaClient, input: RecurringInput, id?: string): Promise<void> {
  // Names are unique whatever the case.
  const clash = await db.recurringPayment.findFirst({
    where: { name: equalsCi(input.name), ...(id ? { id: { not: id } } : {}) },
    select: { name: true },
  });
  if (clash) throw new TRPCError({ code: "CONFLICT", message: `There's already a recurring payment named "${clash.name}".` });
  if (input.pvTemplateId) {
    const tpl = await db.pvTemplate.findUnique({ where: { id: input.pvTemplateId }, select: { id: true } });
    if (!tpl) throw new TRPCError({ code: "BAD_REQUEST", message: "That PV template no longer exists." });
  }
}

const nameTaken = (e: unknown, name: string) => {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
    return new TRPCError({ code: "CONFLICT", message: `There's already a recurring payment named "${name}".` });
  }
  return e;
};

/** Removes SharePoint files after a commit; a file left behind is harmless. */
const dropFiles = (rows: { sharepointFileName: string | null }[]) =>
  Promise.allSettled(rows.flatMap((f) => (f.sharepointFileName ? [deleteFile(f.sharepointFileName)] : [])));

export const recurringPaymentRouter = router({
  // Each recurring payment with its current period and what's outstanding.
  list: permissionProcedure("recurringpayment:read").query(async ({ ctx }) => {
    const rows = await ctx.prisma.recurringPayment.findMany({
      select: { ...recurringSelect, periods: { select: periodSelect, orderBy: { periodStart: "desc" } } },
      orderBy: { name: "asc" },
    });
    const { files, agreements } = await fileCounts(
      ctx.prisma,
      rows.flatMap((r) => r.periods.map((p) => p.id)),
      rows.map((r) => r.id),
    );
    const now = new Date();
    return rows.map(({ periods, ...rp }) => {
      const agreement = { included: rp.includesAgreement, uploaded: agreements(rp.id) > 0 };
      const currentStart = periodContaining(rp.frequency, now);
      const current = periods.find((p) => p.periodStart.getTime() === currentStart.getTime());
      return {
        ...rp,
        ...agreementView(rp, agreements(rp.id)),
        paymentCount: periods.length,
        openRequests: periods.filter((p) => paymentRequestState({ requestedAt: p.paymentRequestedAt, closedAt: p.paymentRequestClosedAt, pvCount: p.pvs.length }) === "open").length,
        currentKey: periodKey(rp.frequency, currentStart),
        currentLabel: periodLabel(rp.frequency, currentStart),
        current: current ? summarizePeriod(current, rp.frequency, agreement, files(current.id)) : null,
        ...outstanding(rp, periods.map((p) => p.periodStart), now),
      };
    });
  }),

  // The dashboard's list: active recurring payments' missing and upcoming
  // periods, missing first and oldest first.
  outstanding: permissionProcedure("recurringpayment:read").query(async ({ ctx }) => {
    const rows = await ctx.prisma.recurringPayment.findMany({
      where: { active: true },
      select: {
        id: true,
        name: true,
        frequency: true,
        createdAt: true,
        active: true,
        includesAgreement: true,
        agreementEndsOn: true,
        periods: { select: { periodStart: true } },
      },
    });
    const now = new Date();
    const items = rows.flatMap((rp) => {
      const { missing, upcoming } = outstanding(rp, rp.periods.map((p) => p.periodStart), now);
      const base = { id: rp.id, name: rp.name, frequency: rp.frequency };
      return [
        ...missing.map((m) => ({ ...base, ...m, kind: "missing" as const })),
        ...(upcoming ? [{ ...base, ...upcoming, kind: "upcoming" as const }] : []),
      ];
    });
    // Keys of one frequency sort by date; across frequencies, by their start.
    const startOf = (i: (typeof items)[number]) => parsePeriodKey(i.frequency, i.key)!.getTime();
    items.sort((a, b) => (a.kind === b.kind ? startOf(a) - startOf(b) || a.name.localeCompare(b.name) : a.kind === "missing" ? -1 : 1));
    // Agreements ending soon or already ended, soonest first.
    const agreements = rows
      .flatMap((rp) => {
        const status = rp.includesAgreement ? agreementStatus(rp.agreementEndsOn, now) : null;
        return status && status.state !== "active" ? [{ id: rp.id, name: rp.name, endsOn: rp.agreementEndsOn!, ...status }] : [];
      })
      .sort((a, b) => a.daysLeft - b.daysLeft);
    return {
      items: items.slice(0, 20),
      missingTotal: items.filter((i) => i.kind === "missing").length,
      upcomingTotal: items.filter((i) => i.kind === "upcoming").length,
      agreements,
    };
  }),

  getById: permissionProcedure("recurringpayment:read")
    .input(recurringPaymentIdSchema)
    .query(async ({ ctx, input }) => {
      const rp = await ctx.prisma.recurringPayment.findUnique({
        where: { id: input.id },
        select: { ...recurringSelect, periods: { select: periodSelect, orderBy: { periodStart: "desc" } } },
      });
      if (!rp) throw notFound();
      const { periods, ...rest } = rp;
      const { files, agreements } = await fileCounts(ctx.prisma, periods.map((p) => p.id), [rp.id]);
      const agreement = { included: rp.includesAgreement, uploaded: agreements(rp.id) > 0 };
      const due = outstanding(rp, periods.map((p) => p.periodStart));
      // The New payment dialog's suggestion: the oldest missing period, the
      // upcoming one, else the first free one from this period on.
      const taken = new Set(periods.map((p) => periodKey(rp.frequency, p.periodStart)));
      let free = periodContaining(rp.frequency, new Date());
      while (taken.has(periodKey(rp.frequency, free))) free = addPeriods(rp.frequency, free, 1);
      return {
        ...rest,
        ...agreementView(rp, agreements(rp.id)),
        periods: periods.map((p) => summarizePeriod(p, rp.frequency, agreement, files(p.id))),
        ...due,
        suggestedKey: due.missing[0]?.key ?? due.upcoming?.key ?? periodKey(rp.frequency, free),
      };
    }),

  // A period's payment by its key, with its events.
  getPeriod: permissionProcedure("recurringpayment:read")
    .input(recurringPeriodRefSchema)
    .query(async ({ ctx, input }) => {
      const rp = await ctx.prisma.recurringPayment.findUnique({ where: { id: input.id }, select: recurringSelect });
      if (!rp) throw notFound();
      const start = parsePeriodKey(rp.frequency, input.period);
      if (!start) throw periodNotFound();
      const period = await ctx.prisma.recurringPaymentPeriod.findUnique({
        where: { recurringPaymentId_periodStart: { recurringPaymentId: rp.id, periodStart: start } },
        select: periodSelect,
      });
      if (!period) throw periodNotFound();
      const [files, agreementCount, events] = await Promise.all([
        periodFileCounts(ctx.prisma, period.id),
        ctx.prisma.attachment.count({ where: { reference_id: rp.id, reference_type: RECURRING_FILE_TYPES.agreement } }),
        ctx.prisma.approvalEvent.findMany({
          where: { recurringPaymentPeriodId: period.id },
          include: { actor: { select: { id: true, name: true, designation: true } } },
          orderBy: { createdAt: "asc" },
        }),
      ]);
      return {
        recurringPayment: { ...rp, ...agreementView(rp, agreementCount) },
        ...summarizePeriod(period, rp.frequency, { included: rp.includesAgreement, uploaded: agreementCount > 0 }, files),
        events,
      };
    }),

  create: permissionProcedure("recurringpayment:create")
    .input(createRecurringPaymentSchema)
    .mutation(async ({ ctx, input }) => {
      await checkFields(ctx.prisma, input);
      try {
        return await ctx.prisma.recurringPayment.create({
          data: {
            name: input.name,
            frequency: input.frequency,
            active: input.active,
            includesAgreement: input.includesAgreement,
            invoiceRequired: input.invoiceRequired,
            memoRequired: input.memoRequired,
            poRequired: input.poRequired,
            pvTemplateId: input.pvTemplateId ?? null,
            createdById: ctx.session.user.id,
          },
          select: { id: true },
        });
      } catch (e) {
        throw nameTaken(e, input.name);
      }
    }),

  // The requirement switches apply to payments created from now on; the
  // frequency is fixed once a payment exists.
  update: permissionProcedure("recurringpayment:update")
    .input(updateRecurringPaymentSchema)
    .mutation(async ({ ctx, input }) => {
      await checkFields(ctx.prisma, input, input.id);
      try {
        await ctx.prisma.$transaction(async (tx) => {
          // Locked first (so a payment can't be created in between), and
          // refused if someone saved it after this dialog opened.
          await assertUnchangedSince(tx.recurringPayment, { id: input.id }, input.loadedAt, "recurring payment");
          const rp = await tx.recurringPayment.findUniqueOrThrow({
            where: { id: input.id },
            select: { frequency: true, _count: { select: { periods: true } } },
          });
          if (rp.frequency !== input.frequency && rp._count.periods > 0) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "It has payments, so its billing frequency is fixed. Delete its payments first to change it.",
            });
          }
          await tx.recurringPayment.update({
            where: { id: input.id },
            data: {
              name: input.name,
              frequency: input.frequency,
              active: input.active,
              includesAgreement: input.includesAgreement,
              invoiceRequired: input.invoiceRequired,
              memoRequired: input.memoRequired,
              poRequired: input.poRequired,
              pvTemplateId: input.pvTemplateId ?? null,
            },
          });
        });
      } catch (e) {
        throw nameTaken(e, input.name);
      }
      return { id: input.id };
    }),

  // Only once it has no payments. Its agreement files go with it.
  delete: permissionProcedure("recurringpayment:delete")
    .input(recurringPaymentIdSchema)
    .mutation(async ({ ctx, input }) => {
      const fileWhere = { reference_id: input.id, reference_type: RECURRING_FILE_TYPES.agreement };
      const files = await ctx.prisma.$transaction(async (tx) => {
        const { count } = await tx.recurringPayment.updateMany({ where: { id: input.id }, data: { updatedAt: new Date() } });
        if (count === 0) throw notFound();
        const periods = await tx.recurringPaymentPeriod.count({ where: { recurringPaymentId: input.id } });
        if (periods > 0) {
          throw new TRPCError({
            code: "CONFLICT",
            message: `It has ${periods} payment${periods === 1 ? "" : "s"}. Delete ${periods === 1 ? "it" : "them"} first, or switch it off instead.`,
          });
        }
        const rows = await tx.attachment.findMany({ where: fileWhere, select: { sharepointFileName: true } });
        await tx.attachment.deleteMany({ where: fileWhere });
        await tx.recurringPayment.delete({ where: { id: input.id } });
        return rows;
      });
      await dropFiles(files);
      return { success: true };
    }),

  // The agreement's end date: only while it's switched on and uploaded
  // (removing the last one clears it, server/lib/recurring-payment.ts).
  setAgreementEnd: permissionProcedure("recurringpayment:update")
    .input(setAgreementEndSchema)
    .mutation(async ({ ctx, input }) => {
      await ctx.prisma.$transaction(async (tx) => {
        // Locked first, so the agreement can't be removed in between.
        const { count } = await tx.recurringPayment.updateMany({ where: { id: input.id }, data: { updatedAt: new Date() } });
        if (count === 0) throw notFound();
        if (input.endsOn) {
          const rp = await tx.recurringPayment.findUniqueOrThrow({ where: { id: input.id }, select: { includesAgreement: true } });
          if (!rp.includesAgreement) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Switch on the agreement for this recurring payment first." });
          }
          const files = await tx.attachment.count({
            where: { reference_id: input.id, reference_type: RECURRING_FILE_TYPES.agreement },
          });
          if (files === 0) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Upload the agreement before adding its end date." });
          }
        }
        const endsOn = input.endsOn
          ? new Date(Date.UTC(input.endsOn.getUTCFullYear(), input.endsOn.getUTCMonth(), input.endsOn.getUTCDate()))
          : null;
        await tx.recurringPayment.update({ where: { id: input.id }, data: { agreementEndsOn: endsOn } });
      });
      return { success: true };
    }),

  // ----- Period payments -----

  // One per month (or year). A payment needing nothing is requested at once.
  createPeriod: permissionProcedure("recurringpayment:create")
    .input(createPeriodSchema)
    .mutation(async ({ ctx, input }) => {
      if (input.year > new Date().getUTCFullYear() + 1) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A payment can be created at most a year ahead." });
      }
      try {
        return await ctx.prisma.$transaction(async (tx) => {
          // Locked, so the frequency and switches can't change meanwhile. A
          // row lock, not an edit: an open edit dialog stays valid.
          const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "recurring_payments" WHERE "id" = ${input.id} FOR UPDATE`;
          if (locked.length === 0) throw notFound();
          const rp = await tx.recurringPayment.findUniqueOrThrow({
            where: { id: input.id },
            select: { frequency: true, invoiceRequired: true, memoRequired: true, poRequired: true },
          });
          if (rp.frequency === "MONTHLY" && !input.month) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Pick the month." });
          }
          if (rp.frequency === "ANNUAL" && input.month) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "An annual payment is for a year, not a month." });
          }
          const periodStart = periodStartFor(rp.frequency, input.year, input.month);
          const needsNothing = !rp.invoiceRequired && !rp.memoRequired && !rp.poRequired;
          const period = await tx.recurringPaymentPeriod.create({
            data: {
              recurringPaymentId: input.id,
              periodStart,
              invoiceRequired: rp.invoiceRequired,
              memoRequired: rp.memoRequired,
              poRequired: rp.poRequired,
              paymentRequestedAt: needsNothing ? new Date() : null,
              createdById: ctx.session.user.id,
            },
            select: { id: true },
          });
          if (needsNothing) {
            await tx.approvalEvent.create({
              data: {
                kind: "PAYMENT_REQUESTED",
                recurringPaymentPeriodId: period.id,
                actorId: ctx.session.user.id,
                comment: "Needs no invoice, internal memo or PO",
              },
            });
          }
          return { id: period.id, key: periodKey(rp.frequency, periodStart), requested: needsNothing };
        });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
          throw new TRPCError({ code: "CONFLICT", message: "That period already has a payment." });
        }
        throw e;
      }
    }),

  // Not once its PO is received or a PV has joined. Its files go with it.
  deletePeriod: permissionProcedure("recurringpayment:delete")
    .input(periodIdSchema)
    .mutation(async ({ ctx, input }) => {
      const fileWhere = { reference_id: input.periodId, reference_type: { in: [...PERIOD_FILE_TYPES] } };
      const files = await ctx.prisma.$transaction(async (tx) => {
        const rows = await tx.attachment.findMany({ where: fileWhere, select: { sharepointFileName: true } });
        await tx.attachment.deleteMany({ where: fileWhere });
        const { count } = await tx.recurringPaymentPeriod.deleteMany({
          where: { id: input.periodId, poReceivedAt: null, pvs: { none: {} } },
        });
        if (count === 0) {
          const exists = await tx.recurringPaymentPeriod.count({ where: { id: input.periodId } });
          if (!exists) throw periodNotFound();
          throw new TRPCError({
            code: "CONFLICT",
            message: "Its PO has been received or a PV has been raised for it. Undo the receipt or remove the PV first.",
          });
        }
        return rows;
      });
      await dropFiles(files);
      return { success: true };
    }),

  // ----- Purchase order -----

  // Sets, changes or clears the PO number; PVs carrying it join the payment.
  // Fixed once received.
  setPurchaseOrder: permissionProcedure("recurringpayment:purchase_order")
    .input(setPeriodPoSchema)
    .mutation(async ({ ctx, input }) => {
      const p = await ctx.prisma.recurringPaymentPeriod.findUnique({
        where: { id: input.periodId },
        select: { id: true, poNum: true, poReceivedAt: true, poRequired: true },
      });
      if (!p) throw periodNotFound();
      if (!p.poRequired) throw new TRPCError({ code: "BAD_REQUEST", message: "This payment doesn't need a PO." });
      if (p.poReceivedAt) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "The PO has been received, so its number is fixed. Undo the receipt to change it.",
        });
      }
      const po = tidyPoNum(input.poNum);
      if (po === p.poNum) return { linkedPvs: 0 };
      try {
        return await ctx.prisma.$transaction(async (tx) => {
          // Not on another payment or procurement.
          if (po) await claimPoNumber(tx, po, { periodId: p.id });
          const { count } = await tx.recurringPaymentPeriod.updateMany({
            where: { id: p.id, poReceivedAt: null, poNum: p.poNum },
            data: { poNum: po },
          });
          if (count === 0) {
            throw new TRPCError({ code: "CONFLICT", message: "The PO changed meanwhile. Reload and try again." });
          }
          const linkedPvs = await joinPvsByPo(tx, po, { periodId: p.id });
          await tx.approvalEvent.create({
            data: { kind: "PO_NUMBER_CHANGED", recurringPaymentPeriodId: p.id, actorId: ctx.session.user.id, comment: poChange(p.poNum, po) },
          });
          return { linkedPvs };
        });
      } catch (e) {
        throw poTakenError(e, po);
      }
    }),

  // Marks the PO received, which raises the payment request. Needs the PO
  // file and the required invoice and internal memo.
  receive: permissionProcedure("recurringpayment:receive")
    .input(receivePeriodPoSchema)
    .mutation(async ({ ctx, input }) => {
      const p = await ctx.prisma.recurringPaymentPeriod.findUnique({
        where: { id: input.periodId },
        select: { id: true, poNum: true, poReceivedAt: true, poRequired: true, invoiceRequired: true, memoRequired: true },
      });
      if (!p) throw periodNotFound();
      if (!p.poRequired) throw new TRPCError({ code: "BAD_REQUEST", message: "This payment doesn't need a PO." });
      if (p.poReceivedAt) throw new TRPCError({ code: "CONFLICT", message: "This PO has already been received." });
      if (!p.poNum) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Set the PO number before receiving." });
      // A day of slack, so "today" is accepted whatever the timezone.
      if (input.date.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The receipt date can't be in the future." });
      }
      const docNum = input.receivingDocNum;
      await ctx.prisma.$transaction(async (tx) => {
        // Guarded first: a second receive stops here, and the row stays
        // locked so the files can't be removed while this commits.
        const { count } = await tx.recurringPaymentPeriod.updateMany({
          where: { id: p.id, poReceivedAt: null, poNum: { not: null } },
          data: {
            poReceivedAt: dayOnly(input.date),
            poReceivingDocNum: docNum,
            paymentRequestedAt: new Date(),
            paymentRequestClosedAt: null,
          },
        });
        if (count === 0) throw new TRPCError({ code: "CONFLICT", message: "This PO has just been received." });
        const files = await periodFileCounts(tx, p.id);
        const missing = [...(files.po === 0 ? ["PO"] : []), ...requiredDocsMissing({ ...p, files })];
        if (missing.length > 0) {
          const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: `Upload the ${list} before receiving.` });
        }
        await tx.approvalEvent.create({
          data: {
            kind: "PO_RECEIVED",
            recurringPaymentPeriodId: p.id,
            actorId: ctx.session.user.id,
            comment: `Receiving document ${docNum}`,
          },
        });
      });
      return { success: true };
    }),

  // Undoes a receipt (e.g. the wrong document number), withdrawing the
  // payment request. Not once a PV has been raised for it.
  undoReceive: permissionProcedure("recurringpayment:receive")
    .input(periodReasonSchema)
    .mutation(async ({ ctx, input }) => {
      const p = await ctx.prisma.recurringPaymentPeriod.findUnique({
        where: { id: input.periodId },
        select: { id: true, poReceivedAt: true, pvs: { select: { pvNum: true }, take: 1 } },
      });
      if (!p) throw periodNotFound();
      if (!p.poReceivedAt) throw new TRPCError({ code: "BAD_REQUEST", message: "This PO hasn't been received." });
      if (p.pvs.length > 0) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `PV ${p.pvs[0].pvNum} has been raised for this payment. Delete it before undoing the receipt.`,
        });
      }
      await ctx.prisma.$transaction(async (tx) => {
        const { count } = await tx.recurringPaymentPeriod.updateMany({
          where: { id: p.id, poReceivedAt: { not: null }, pvs: { none: {} } },
          data: { poReceivedAt: null, poReceivingDocNum: null, paymentRequestedAt: null, paymentRequestClosedAt: null },
        });
        if (count === 0) {
          throw new TRPCError({ code: "CONFLICT", message: "The payment changed meanwhile. Reload and try again." });
        }
        await tx.approvalEvent.create({
          data: { kind: "PO_RECEIPT_UNDONE", recurringPaymentPeriodId: p.id, actorId: ctx.session.user.id, comment: input.reason },
        });
      });
      return { success: true };
    }),

  // Budget staff close a payment request that won't get a PV. A PV joining
  // later is still fine.
  closePaymentRequest: permissionProcedure("pv:create")
    .input(periodReasonSchema)
    .mutation(async ({ ctx, input }) => {
      await ctx.prisma.$transaction(async (tx) => {
        const { count } = await tx.recurringPaymentPeriod.updateMany({
          where: { id: input.periodId, ...openRecurringRequestWhere },
          data: { paymentRequestClosedAt: new Date() },
        });
        if (count === 0) throw new TRPCError({ code: "CONFLICT", message: "This payment request is no longer open." });
        await tx.approvalEvent.create({
          data: {
            kind: "PAYMENT_REQUEST_CLOSED",
            recurringPaymentPeriodId: input.periodId,
            actorId: ctx.session.user.id,
            comment: input.reason,
          },
        });
      });
      return { success: true };
    }),

  // ----- Linking existing PVs (as a procurement does) -----

  // PVs in no procurement and no recurring payment, for the "Link existing" picker.
  pvLinkCandidates: permissionProcedure("recurringpayment:update").query(async ({ ctx }) => {
    const rows = await ctx.prisma.pV.findMany({
      where: { procurementId: null, recurringPaymentPeriodId: null },
      select: { id: true, pvNum: true, vendor: true, poNum: true },
      orderBy: { date: "desc" },
    });
    return rows.map((r) => ({ id: r.id, label: r.pvNum, hint: r.poNum ? `${r.vendor} · PO ${r.poNum}` : r.vendor }));
  }),

  linkPv: permissionProcedure("recurringpayment:update")
    .input(periodPvSchema)
    .mutation(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { id: input.pvId },
        select: {
          pvNum: true,
          poNum: true,
          recurringPaymentPeriodId: true,
          recurringPaymentPeriod: { select: { periodStart: true, recurringPayment: { select: { name: true, frequency: true } } } },
          procurement: { select: { title: true } },
        },
      });
      if (!pv) throw new TRPCError({ code: "NOT_FOUND", message: "That PV no longer exists." });
      if (pv.recurringPaymentPeriodId === input.periodId) return { success: true };
      const other = pv.recurringPaymentPeriod;
      if (other) {
        const name = `${other.recurringPayment.name} · ${periodLabel(other.recurringPayment.frequency, other.periodStart)}`;
        throw new TRPCError({ code: "CONFLICT", message: `PV ${pv.pvNum} already pays ${name}. Unlink it there first.` });
      }
      if (pv.procurement) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `PV ${pv.pvNum} is part of procurement "${pv.procurement.title}". Unlink it there first.`,
        });
      }
      // Its PO number must agree with this payment's (and not be another's).
      await resolvePvLink(ctx.prisma, pv.poNum, { recurringPaymentPeriodId: input.periodId });
      // Guarded, in case it was linked elsewhere meanwhile.
      const { count } = await ctx.prisma.pV.updateMany({
        where: { id: input.pvId, procurementId: null, recurringPaymentPeriodId: null },
        data: { recurringPaymentPeriodId: input.periodId },
      });
      if (count === 0) {
        throw new TRPCError({ code: "CONFLICT", message: `PV ${pv.pvNum} was just linked elsewhere. Reload and try again.` });
      }
      return { success: true };
    }),

  unlinkPv: permissionProcedure("recurringpayment:update")
    .input(periodPvSchema)
    .mutation(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { id: input.pvId },
        select: { pvNum: true, poNum: true, recurringPaymentPeriodId: true, recurringPaymentPeriod: { select: { poNum: true } } },
      });
      if (!pv || pv.recurringPaymentPeriodId !== input.periodId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "That PV isn't linked to this payment." });
      }
      // PVs join a payment by its PO number, so this one would come straight back.
      const po = tidyPoNum(pv.poNum);
      if (po && po === pv.recurringPaymentPeriod?.poNum) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `PV ${pv.pvNum} carries this payment's PO ${po}, so it would be linked again. Change the PV's PO number instead.`,
        });
      }
      await ctx.prisma.pV.updateMany({
        where: { id: input.pvId, recurringPaymentPeriodId: input.periodId },
        data: { recurringPaymentPeriodId: null },
      });
      return { success: true };
    }),
});
