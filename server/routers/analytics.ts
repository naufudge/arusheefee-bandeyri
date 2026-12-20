import { router, permissionProcedure } from "../trpc";
import { hasPermission } from "@/lib/permissions";
import { consumptionWhere, fromCents, toCents } from "../lib/analytics";
import {
  glConsumptionSchema,
  glEntriesSchema,
} from "../schemas/analytics.schema";

type AccountTotals = {
  code: number;
  name: string;
  // Laari per month, Jan–Dec.
  pv: number[];
  pettyCash: number[];
  salary: number[];
  pvIds: Set<string>;
  pettyCashCount: number;
  salaryCount: number;
};

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const glAccount = { select: { code: true, longTextEn: true } } as const;

export const analyticsRouter = router({
  // Budget consumed per GL account and month, in MVR. Aggregates only, so
  // it's open to anyone who can see the dashboard.
  glConsumption: permissionProcedure("dashboard:read")
    .input(glConsumptionSchema)
    .query(async ({ ctx, input }) => {
      const where = consumptionWhere(Number(input.year), input.stage);

      const [lines, pettyCash, salaryLines] = await Promise.all([
        ctx.prisma.gLDetail.findMany({
          where: { invoice: { pv: where.pv } },
          select: {
            amount: true,
            glAccount,
            invoice: {
              select: {
                pv: { select: { id: true, date: true, exchangeRate: true } },
              },
            },
          },
        }),
        ctx.prisma.pettyCash.findMany({
          where: where.pettyCash,
          select: { date: true, totalRequiredAmount: true, glAccount },
        }),
        ctx.prisma.salaryLine.findMany({
          where: { salaryEntry: where.salary },
          select: { amount: true, glAccount, salaryEntry: { select: { date: true } } },
        }),
      ]);

      const byCode = new Map<number, AccountTotals>();
      const accountFor = (gl: { code: number; longTextEn: string }) => {
        let account = byCode.get(gl.code);
        if (!account) {
          account = {
            code: gl.code,
            name: gl.longTextEn,
            pv: Array<number>(12).fill(0),
            pettyCash: Array<number>(12).fill(0),
            salary: Array<number>(12).fill(0),
            pvIds: new Set(),
            pettyCashCount: 0,
            salaryCount: 0,
          };
          byCode.set(gl.code, account);
        }
        return account;
      };

      for (const line of lines) {
        const { pv } = line.invoice;
        const account = accountFor(line.glAccount);
        account.pv[pv.date.getUTCMonth()] += toCents(line.amount, pv.exchangeRate);
        account.pvIds.add(pv.id);
      }
      for (const record of pettyCash) {
        const account = accountFor(record.glAccount);
        account.pettyCash[record.date.getUTCMonth()] += toCents(record.totalRequiredAmount);
        account.pettyCashCount += 1;
      }
      // An account appears once per month's salary, so each line is a month.
      for (const line of salaryLines) {
        const account = accountFor(line.glAccount);
        account.salary[line.salaryEntry.date.getUTCMonth()] += toCents(line.amount);
        account.salaryCount += 1;
      }

      const total = (a: AccountTotals) => sum(a.pv) + sum(a.pettyCash) + sum(a.salary);
      return {
        accounts: [...byCode.values()]
          // Zero-amount lines alone don't make an account consumed.
          .filter((a) => a.pv.some(Boolean) || a.pettyCash.some(Boolean) || a.salary.some(Boolean))
          .sort((a, b) => total(b) - total(a) || a.code - b.code)
          .map((a) => ({
            code: a.code,
            name: a.name,
            pv: a.pv.map(fromCents),
            pettyCash: a.pettyCash.map(fromCents),
            salary: a.salary.map(fromCents),
            pvCount: a.pvIds.size,
            pettyCashCount: a.pettyCashCount,
            salaryCount: a.salaryCount,
          })),
      };
    }),

  // The PVs, petty cash records and salary months behind one account's
  // figure. Each list needs its module's read permission, checked before
  // it's queried; a list the user can't read comes back null.
  glEntries: permissionProcedure("dashboard:read")
    .input(glEntriesSchema)
    .query(async ({ ctx, input }) => {
      const where = consumptionWhere(Number(input.year), input.stage);
      const onAccount = { glAccount: { code: input.code } };

      const [pvs, pettyCash, salary] = await Promise.all([
        hasPermission(ctx.session, "pv:read")
          ? ctx.prisma.pV.findMany({
              where: {
                ...where.pv,
                invoices: { some: { glDetails: { some: onAccount } } },
              },
              select: {
                pvNum: true,
                date: true,
                vendor: true,
                status: true,
                exchangeRate: true,
                invoices: {
                  select: {
                    glDetails: { where: onAccount, select: { amount: true } },
                  },
                },
              },
              orderBy: [{ date: "desc" }, { pvNum: "desc" }],
            })
          : null,
        hasPermission(ctx.session, "pettycash:read")
          ? ctx.prisma.pettyCash.findMany({
              where: { ...where.pettyCash, ...onAccount },
              select: {
                pettyCashNum: true,
                date: true,
                sectionUnit: true,
                totalRequiredAmount: true,
                postingDate: true,
              },
              orderBy: [{ date: "desc" }, { pettyCashNum: "desc" }],
            })
          : null,
        hasPermission(ctx.session, "salary:read")
          ? ctx.prisma.salaryLine.findMany({
              where: { ...onAccount, salaryEntry: where.salary },
              select: {
                amount: true,
                salaryEntry: { select: { period: true, date: true, ltNumber: true } },
              },
              orderBy: { salaryEntry: { period: "desc" } },
            })
          : null,
      ]);

      return {
        pvs:
          pvs?.map((pv) => ({
            pvNum: pv.pvNum,
            date: pv.date,
            vendor: pv.vendor,
            status: pv.status,
            amount: fromCents(
              sum(
                pv.invoices.flatMap((inv) =>
                  inv.glDetails.map((gl) => toCents(gl.amount, pv.exchangeRate)),
                ),
              ),
            ),
          })) ?? null,
        pettyCash:
          pettyCash?.map((pc) => ({
            pettyCashNum: pc.pettyCashNum,
            date: pc.date,
            sectionUnit: pc.sectionUnit,
            amount: fromCents(toCents(pc.totalRequiredAmount)),
            posted: pc.postingDate !== null,
          })) ?? null,
        salary:
          salary?.map((line) => ({
            period: line.salaryEntry.period,
            date: line.salaryEntry.date,
            ltNumber: line.salaryEntry.ltNumber,
            amount: fromCents(toCents(line.amount)),
          })) ?? null,
      };
    }),
});
