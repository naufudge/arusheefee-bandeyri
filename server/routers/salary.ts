import { TRPCError } from "@trpc/server";
import { assertUnchangedSince } from "../lib/edit-guard";
import type { PrismaClient } from "@prisma/client";
import { router, permissionProcedure } from "../trpc";
import {
  salaryByPeriodSchema,
  salaryEntrySchema,
  salaryYearSchema,
  updateSalarySchema,
  type SalaryEntryInput,
} from "../schemas/salary.schema";
import { resolveGlAccountIds } from "../lib/glAccounts";
import { parseSalaryPeriod, salaryMonthStarted, salaryPeriodLabel, salaryPeriodOf } from "@/lib/salary";

/** UTC midnight of the day the client picked, so the date can't shift. */
const dayOnly = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

const cents = (amount: number) => Math.round(amount * 100);

function isUniqueViolation(e: unknown) {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}

// Lines as stored: in the order entered, amounts rounded to laari.
async function lineRows(db: Pick<PrismaClient, "glAccount">, lines: SalaryEntryInput["lines"]) {
  const ids = await resolveGlAccountIds(db, lines.map((l) => l.code));
  return lines.map((l, position) => ({
    position,
    amount: cents(l.amount) / 100,
    glAccountId: ids.get(l.code)!,
  }));
}

const entryDetail = {
  id: true,
  period: true,
  date: true,
  ltNumber: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, name: true } },
  lines: {
    orderBy: { position: "asc" },
    select: {
      amount: true,
      glAccount: { select: { code: true, longTextEn: true } },
    },
  },
} as const;

export const salaryRouter = router({
  // A year's entries, for the month calendar.
  list: permissionProcedure("salary:read")
    .input(salaryYearSchema)
    .query(async ({ ctx, input }) => {
      const rows = await ctx.prisma.salaryEntry.findMany({
        where: { period: { startsWith: `${input.year}-` } },
        select: { period: true, date: true, ltNumber: true, lines: { select: { amount: true } } },
        orderBy: { period: "asc" },
      });
      return rows.map((r) => ({
        period: r.period,
        date: r.date,
        ltNumber: r.ltNumber,
        lineCount: r.lines.length,
        total: r.lines.reduce((sum, l) => sum + cents(l.amount), 0) / 100,
      }));
    }),

  getByPeriod: permissionProcedure("salary:read")
    .input(salaryByPeriodSchema)
    .query(async ({ ctx, input }) => {
      const entry = await ctx.prisma.salaryEntry.findUnique({
        where: { period: input.period },
        select: entryDetail,
      });
      if (!entry) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `No salary recorded for ${salaryPeriodLabel(input.period)}`,
        });
      }
      return entry;
    }),

  // The newest month's codes and amounts, to start the next month from.
  latest: permissionProcedure("salary:create").query(async ({ ctx }) => {
    return ctx.prisma.salaryEntry.findFirst({
      orderBy: { period: "desc" },
      select: {
        period: true,
        lines: {
          orderBy: { position: "asc" },
          select: { amount: true, glAccount: { select: { code: true } } },
        },
      },
    });
  }),

  create: permissionProcedure("salary:create")
    .input(salaryEntrySchema)
    .mutation(async ({ ctx, input }) => {
      const date = dayOnly(input.date);
      const period = salaryPeriodOf(date);
      if (!salaryMonthStarted(parseSalaryPeriod(period)!)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `${salaryPeriodLabel(period)} hasn't started yet, so its salary can't be recorded.`,
        });
      }
      const lines = await lineRows(ctx.prisma, input.lines);
      try {
        // One nested create, so the entry and its lines land together.
        return await ctx.prisma.salaryEntry.create({
          data: {
            period,
            date,
            ltNumber: input.ltNumber,
            createdById: ctx.session.user.id,
            lines: { create: lines },
          },
          select: { period: true },
        });
      } catch (e) {
        if (isUniqueViolation(e)) {
          throw new TRPCError({
            code: "CONFLICT",
            message: `${salaryPeriodLabel(period)} already has a salary entry.`,
          });
        }
        throw e;
      }
    }),

  update: permissionProcedure("salary:update")
    .input(updateSalarySchema)
    .mutation(async ({ ctx, input }) => {
      const existing = await ctx.prisma.salaryEntry.findUnique({
        where: { period: input.period },
        select: { id: true },
      });
      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `No salary recorded for ${salaryPeriodLabel(input.period)}`,
        });
      }

      // The month is the entry's identity; the date may move within it.
      const date = dayOnly(input.date);
      if (salaryPeriodOf(date) !== input.period) {
        const label = salaryPeriodLabel(input.period);
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `The date must stay in ${label}. To move it, delete this entry and record that month.`,
        });
      }

      const lines = await lineRows(ctx.prisma, input.lines);
      // The old lines go first (a code may be re-added), all in one transaction.
      return ctx.prisma.$transaction(async (tx) => {
        await assertUnchangedSince(tx.salaryEntry, { id: existing.id }, input.loadedAt, "salary entry");
        await tx.salaryLine.deleteMany({ where: { salaryEntryId: existing.id } });
        return tx.salaryEntry.update({
          where: { id: existing.id },
          data: { date, ltNumber: input.ltNumber, lines: { create: lines } },
          select: { period: true },
        });
      });
    }),

  delete: permissionProcedure("salary:delete")
    .input(salaryByPeriodSchema)
    .mutation(async ({ ctx, input }) => {
      const { count } = await ctx.prisma.salaryEntry.deleteMany({ where: { period: input.period } });
      if (count === 0) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `No salary recorded for ${salaryPeriodLabel(input.period)}`,
        });
      }
      return { period: input.period };
    }),
});
