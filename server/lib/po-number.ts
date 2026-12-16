import { Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { periodLabel } from "@/lib/recurring-payment";

/** Who's taking the PO number: a procurement or a recurring payment period. */
export type PoOwner = { procurementId: string } | { periodId: string };

/**
 * In the caller's transaction: makes sure no other procurement or recurring
 * payment period holds `po`. PVs join by PO number, so it must be unique
 * across both tables. Each table's unique index covers its own rows; the
 * advisory lock serialises claims of the same number across the two.
 */
export async function claimPoNumber(tx: Prisma.TransactionClient, po: string, owner: PoOwner): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`po:${po}`}))`;
  const procurement = await tx.procurement.findUnique({ where: { poNum: po }, select: { id: true, title: true } });
  if (procurement && !("procurementId" in owner && owner.procurementId === procurement.id)) {
    throw new TRPCError({ code: "CONFLICT", message: `PO ${po} is already on procurement "${procurement.title}".` });
  }
  const period = await tx.recurringPaymentPeriod.findUnique({
    where: { poNum: po },
    select: { id: true, periodStart: true, recurringPayment: { select: { name: true, frequency: true } } },
  });
  if (period && !("periodId" in owner && owner.periodId === period.id)) {
    const label = `${period.recurringPayment.name} · ${periodLabel(period.recurringPayment.frequency, period.periodStart)}`;
    throw new TRPCError({ code: "CONFLICT", message: `PO ${po} is already on recurring payment ${label}.` });
  }
}

const listPvs = (nums: string[]) => (nums.length === 1 ? `PV ${nums[0]}` : `PVs ${nums.join(", ")}`);

/**
 * PVs carrying the PO number join its owner; PVs already there must carry
 * the same one, and a PV elsewhere is never moved. Returns how many joined.
 */
export async function joinPvsByPo(tx: Prisma.TransactionClient, po: string | null, owner: PoOwner): Promise<number> {
  if (!po) return 0;
  const isProcurement = "procurementId" in owner;
  const mine: Prisma.PVWhereInput = isProcurement
    ? { procurementId: owner.procurementId }
    : { recurringPaymentPeriodId: owner.periodId };
  const here = isProcurement ? "in this procurement" : "for this payment";

  const mismatched = await tx.pV.findMany({
    where: { ...mine, AND: [{ poNum: { not: null } }, { poNum: { notIn: [po, ""] } }] },
    select: { pvNum: true },
    orderBy: { pvNum: "asc" },
  });
  if (mismatched.length > 0) {
    const one = mismatched.length === 1;
    throw new TRPCError({
      code: "CONFLICT",
      message: `${listPvs(mismatched.map((r) => r.pvNum))} ${here} ${one ? "has a different PO number" : "have different PO numbers"}. Correct ${one ? "it" : "them"} or unlink ${one ? "it" : "them"} before setting PO ${po}.`,
    });
  }

  // In another procurement or recurring payment (explicit AND, not NOT, so
  // null links aren't skipped).
  const elsewhere = await tx.pV.findFirst({
    where: {
      poNum: po,
      OR: isProcurement
        ? [
            { AND: [{ procurementId: { not: null } }, { procurementId: { not: owner.procurementId } }] },
            { recurringPaymentPeriodId: { not: null } },
          ]
        : [
            { procurementId: { not: null } },
            { AND: [{ recurringPaymentPeriodId: { not: null } }, { recurringPaymentPeriodId: { not: owner.periodId } }] },
          ],
    },
    select: {
      pvNum: true,
      procurement: { select: { title: true } },
      recurringPaymentPeriod: { select: { periodStart: true, recurringPayment: { select: { name: true, frequency: true } } } },
    },
  });
  if (elsewhere) {
    const rp = elsewhere.recurringPaymentPeriod;
    const where = rp
      ? `pays recurring payment ${rp.recurringPayment.name} · ${periodLabel(rp.recurringPayment.frequency, rp.periodStart)}`
      : `is in procurement "${elsewhere.procurement?.title}"`;
    throw new TRPCError({
      code: "CONFLICT",
      message: `PV ${elsewhere.pvNum} has PO ${po} but ${where}. Unlink it there first.`,
    });
  }
  const { count } = await tx.pV.updateMany({
    where: { poNum: po, procurementId: null, recurringPaymentPeriodId: null },
    data: isProcurement ? { procurementId: owner.procurementId } : { recurringPaymentPeriodId: owner.periodId },
  });
  return count;
}

/** A unique-index clash on the PO number, reported plainly. */
export const poTakenError = (e: unknown, po: string | null) => {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
    return new TRPCError({ code: "CONFLICT", message: `PO ${po} is already in use.` });
  }
  return e;
};
