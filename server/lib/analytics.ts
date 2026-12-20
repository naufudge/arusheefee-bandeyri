import type { Prisma } from "@prisma/client";
import type { ConsumptionStage } from "@/lib/analytics";
import { PC_ROLES } from "./approval";

/**
 * The PVs and petty cash records that count as budget consumed in a year
 * (by their `date`, as the registers do). Shared by the totals and the
 * drill-down lists so the two always agree.
 *
 * PVs that top up the petty cash float are left out: that spending is
 * counted from the petty cash records, and counting the top-up too would
 * double it.
 */
export function consumptionWhere(year: number, stage: ConsumptionStage) {
  const date = {
    gte: new Date(Date.UTC(year, 0, 1)),
    lt: new Date(Date.UTC(year + 1, 0, 1)),
  };

  const pv: Prisma.PVWhereInput = {
    date,
    isPettyCashReimbursement: false,
    status: stage === "posted" ? "POSTED" : { in: ["APPROVED", "POSTED"] },
  };

  // Fully approved: system approved on import, or every role assigned and
  // signed (`is` fails for an unassigned role).
  const pettyCash: Prisma.PettyCashWhereInput = {
    date,
    OR: [
      { systemApproved: true },
      {
        AND: PC_ROLES.map(
          (role) => ({ [role]: { is: { isApproved: true } } }) as Prisma.PettyCashWhereInput,
        ),
      },
    ],
    ...(stage === "posted" && { postingDate: { not: null } }),
  };

  // Salary has no approval or posting step: it's recorded once paid by
  // local transfer, so it counts in both views.
  const salary: Prisma.SalaryEntryWhereInput = { date };

  return { pv, pettyCash, salary };
}

/** MVR in whole laari, rounded once per line so sums are exact. */
export const toCents = (amount: number, exchangeRate = 1) =>
  Math.round(amount * exchangeRate * 100);

export const fromCents = (cents: number) => cents / 100;
