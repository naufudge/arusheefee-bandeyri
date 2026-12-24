import { TRPCError } from "@trpc/server";
import { assertUnchangedSince } from "../lib/edit-guard";
import { Prisma } from "@prisma/client";
import { router, permissionProcedure, protectedProcedure } from "../trpc";
import {
  adjustStockSchema,
  createStockItemSchema,
  stockItemIdSchema,
  updateStockItemSchema,
} from "../schemas/stock.schema";
import { applyMovement, stockNameKey, tidyStockName } from "../lib/stock";

/** UTC midnight of the picked day, so a date can't shift across the timezone. */
const dayOnly = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

function nameTaken(name: string): never {
  throw new TRPCError({ code: "CONFLICT", message: `"${tidyStockName(name)}" is already a stock item.` });
}

export const stockRouter = router({
  // The register: every item with its quantity and when it last moved.
  list: permissionProcedure("stock:read").query(async ({ ctx }) => {
    const items = await ctx.prisma.stockItem.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        quantity: true,
        reorderLevel: true,
        updatedAt: true,
        movements: { select: { date: true, kind: true }, orderBy: { date: "desc" }, take: 1 },
      },
    });
    const lastCount = await ctx.prisma.stockMovement.findFirst({
      where: { kind: "STOCK_COUNT" },
      orderBy: { date: "desc" },
      select: { date: true },
    });
    return {
      items: items.map(({ movements, ...it }) => ({ ...it, lastMovedAt: movements[0]?.date ?? null })),
      lastCountedAt: lastCount?.date ?? null,
    };
  }),

  // Items for the GSR and receipt pickers. GSR authors and PO receivers need
  // them without the stock register itself.
  options: protectedProcedure.query(async ({ ctx }) => {
    const perms = ctx.session.permissions ?? [];
    if (!["stock:read", "gsr:create", "gsr:update", "procurement:receive"].some((p) => perms.includes(p))) {
      throw new TRPCError({ code: "FORBIDDEN", message: "You don't have access to the stock list." });
    }
    return ctx.prisma.stockItem.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, quantity: true, reorderLevel: true },
    });
  }),

  // One item and its ledger, oldest first (the page works out the running balance).
  get: permissionProcedure("stock:read")
    .input(stockItemIdSchema)
    .query(async ({ ctx, input }) => {
      const item = await ctx.prisma.stockItem.findUnique({
        where: { id: input.id },
        include: {
          movements: {
            orderBy: [{ date: "asc" }, { createdAt: "asc" }],
            include: {
              gsrForm: { select: { gsrFormNum: true } },
              procurement: { select: { id: true, title: true } },
              createdBy: { select: { name: true } },
            },
          },
          _count: { select: { gsrItems: true } },
        },
      });
      if (!item) throw new TRPCError({ code: "NOT_FOUND", message: "Stock item not found" });
      return item;
    }),

  create: permissionProcedure("stock:create")
    .input(createStockItemSchema)
    .mutation(async ({ ctx, input }) => {
      const name = tidyStockName(input.name);
      try {
        return await ctx.prisma.$transaction(async (tx) => {
          const item = await tx.stockItem.create({
            data: { name, nameKey: stockNameKey(name), reorderLevel: input.reorderLevel ?? null },
            select: { id: true },
          });
          if (input.openingQuantity) {
            await applyMovement(tx, {
              stockItemId: item.id,
              kind: "STOCK_COUNT",
              quantity: input.openingQuantity,
              date: dayOnly(input.date ?? new Date()),
              note: "Opening quantity",
              actorId: ctx.session.user.id,
            });
          }
          return item;
        });
      } catch (e) {
        if (isUniqueViolation(e)) nameTaken(name);
        throw e;
      }
    }),

  update: permissionProcedure("stock:update")
    .input(updateStockItemSchema)
    .mutation(async ({ ctx, input }) => {
      const name = tidyStockName(input.name);
      try {
        return await ctx.prisma.$transaction(async (tx) => {
          await assertUnchangedSince(tx.stockItem, { id: input.id }, input.loadedAt, "stock item");
          return tx.stockItem.update({
            where: { id: input.id },
            data: { name, nameKey: stockNameKey(name), reorderLevel: input.reorderLevel ?? null },
            select: { id: true },
          });
        });
      } catch (e) {
        if (isUniqueViolation(e)) nameTaken(name);
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") {
          throw new TRPCError({ code: "NOT_FOUND", message: "Stock item not found" });
        }
        throw e;
      }
    }),

  // Only an item nothing refers to: the ledger and GSR lines keep the rest.
  delete: permissionProcedure("stock:delete")
    .input(stockItemIdSchema)
    .mutation(async ({ ctx, input }) => {
      const item = await ctx.prisma.stockItem.findUnique({
        where: { id: input.id },
        select: { name: true, _count: { select: { movements: true, gsrItems: true } } },
      });
      if (!item) throw new TRPCError({ code: "NOT_FOUND", message: "Stock item not found" });
      if (item._count.movements > 0 || item._count.gsrItems > 0) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `${item.name} has stock movements or GSR lines, so it can't be deleted.`,
        });
      }
      await ctx.prisma.stockItem.delete({ where: { id: input.id } });
      return { success: true };
    }),

  // Sets an item to a counted quantity, recording the difference and why.
  adjust: permissionProcedure("stock:update")
    .input(adjustStockSchema)
    .mutation(async ({ ctx, input }) =>
      ctx.prisma.$transaction(async (tx) => {
        const item = await tx.stockItem.findUnique({ where: { id: input.id }, select: { name: true, quantity: true } });
        if (!item) throw new TRPCError({ code: "NOT_FOUND", message: "Stock item not found" });
        const diff = input.counted - item.quantity;
        if (diff === 0) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `${item.name} is already at ${item.quantity}.` });
        }
        await applyMovement(tx, {
          stockItemId: input.id,
          kind: "ADJUSTMENT",
          quantity: diff,
          date: dayOnly(input.date),
          note: input.reason,
          actorId: ctx.session.user.id,
        });
        return { quantity: input.counted };
      }),
    ),
});
