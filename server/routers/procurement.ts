import { TRPCError } from "@trpc/server";
import { Prisma, type PrismaClient } from "@prisma/client";
import { router, permissionProcedure } from "../trpc";
import {
  createProcurementSchema,
  updateProcurementSchema,
  procurementIdSchema,
  linkCandidatesSchema,
  linkDocumentSchema,
  unlinkDocumentSchema,
} from "../schemas/procurement.schema";
import { assertGsrFitsProcurement, assertProcurementSlot, pvProcurementId, tidyPoNum } from "../lib/procurement";
import { procurementProgress, type ProcurementDocType } from "@/lib/procurement";
import { requirePermission } from "@/lib/permissions";
import { createForGsrSchema } from "../schemas/procurement.schema";
import { computeComparison, ratesByPosition } from "@/lib/price-eval";
import { formNumRange } from "@/lib/asset-creation";
import { peSource, resolveCea } from "@/lib/cea";
import { pvTotal } from "@/utils/currency";

// Enough of each linked document to show its row and work out progress.
const docsInclude = {
  createdBy: { select: { id: true, name: true } },
  gsrForm: {
    select: {
      id: true,
      gsrFormNum: true,
      status: true,
      section: true,
      date: true,
      stockPurpose: true,
      items: {
        select: {
          id: true,
          particulars: true,
          requestedQty: true,
          stockItemId: true,
          stockItem: { select: { name: true } },
        },
      },
    },
  },
  // A stock purchase's deliveries into stock.
  stockMovements: {
    where: { kind: "RECEIPT" },
    select: {
      id: true,
      date: true,
      quantity: true,
      reference: true,
      stockItemId: true,
      stockItem: { select: { name: true } },
      createdBy: { select: { name: true } },
    },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }] as Prisma.StockMovementOrderByWithRelationInput[],
  },
  priceEvaluation: {
    select: {
      id: true,
      evalNum: true,
      status: true,
      date: true,
      gstRate: true,
      selectedVendor: true,
      section: true,
      budgetBalance: true,
      glAccountId: true,
      glAccount: { select: { code: true, longTextEn: true } },
      vendors: { orderBy: { position: "asc" } },
      items: { orderBy: { position: "asc" }, include: { quotes: true } },
    },
  },
  capitalExpenditure: {
    select: {
      id: true,
      ceaNum: true,
      status: true,
      section: true,
      glAccountId: true,
      glAccount: { select: { code: true, longTextEn: true } },
      budgetBalance: true,
      items: { orderBy: { position: "asc" } },
    },
  },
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
  assets: {
    select: { id: true, assetNum: true, assetName: true, presentLocation: true, price: true },
    orderBy: { assetNum: "asc" },
  },
  assetCreations: {
    select: {
      id: true,
      status: true,
      description1: true,
      quantity: true,
      originalValue: true,
      forms: { select: { formNum: true }, orderBy: { position: "asc" } },
    },
    orderBy: { createdAt: "asc" },
  },
} as const;

type WithDocs = Prisma.ProcurementGetPayload<{ include: typeof docsInclude }>;

const joinNames = (names: string[]) =>
  names.map((n) => n.trim()).filter(Boolean).join(", ");

// The procurement with each document reduced to what its row shows, plus
// the derived progress.
function summarize(p: WithDocs) {
  const pe = p.priceEvaluation;
  let priceEvaluation = null;
  if (pe) {
    const items = pe.items.map((it) => ({
      qty: it.qty,
      rates: ratesByPosition(pe.vendors, it.quotes),
    }));
    const comparison = computeComparison(items, pe.vendors, pe.gstRate);
    const chosen = pe.selectedVendor;
    priceEvaluation = {
      id: pe.id,
      evalNum: pe.evalNum,
      status: pe.status,
      date: pe.date,
      itemsSummary: joinNames(pe.items.map((it) => it.name)),
      vendorName: chosen != null ? (pe.vendors[chosen]?.name ?? null) : null,
      total: chosen != null ? (comparison.vendors[chosen]?.total ?? null) : null,
    };
  }

  const docs = {
    gsrForm: p.gsrForm
      ? {
          id: p.gsrForm.id,
          gsrFormNum: p.gsrForm.gsrFormNum,
          status: p.gsrForm.status,
          section: p.gsrForm.section,
          date: p.gsrForm.date,
          stockPurpose: p.gsrForm.stockPurpose,
          itemsSummary: joinNames(p.gsrForm.items.map((it) => it.particulars)),
          items: p.gsrForm.items.map((it) => ({
            id: it.id,
            particulars: it.particulars,
            requestedQty: it.requestedQty,
            stockItemId: it.stockItemId,
            stockItemName: it.stockItem?.name ?? null,
          })),
        }
      : null,
    stockReceipts: p.stockMovements.map((m) => ({
      id: m.id,
      date: m.date,
      quantity: m.quantity,
      reference: m.reference,
      stockItemId: m.stockItemId,
      stockItemName: m.stockItem.name,
      receivedBy: m.createdBy?.name ?? null,
    })),
    priceEvaluation,
    assetCreations: p.assetCreations.map((ac) => {
      const formNums = ac.forms.map((f) => f.formNum);
      return {
        id: ac.id,
        status: ac.status,
        formNum: formNums[0] ?? "",
        formRange: formNumRange(formNums),
        formCount: formNums.length,
        description: ac.description1,
        // Every form carries the same value.
        totalValue: ac.originalValue != null ? ac.originalValue * formNums.length : null,
        formNums,
      };
    }),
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
    assets: p.assets,
    // A draft CEA's cost follows the price evaluation, as on its own page.
    capitalExpenditure: p.capitalExpenditure
      ? {
          id: p.capitalExpenditure.id,
          ceaNum: p.capitalExpenditure.ceaNum,
          status: p.capitalExpenditure.status,
          total: resolveCea(p.capitalExpenditure, pe ? peSource(pe) : null).total,
        }
      : null,
  };

  return {
    id: p.id,
    title: p.title,
    notes: p.notes,
    isAsset: p.isAsset,
    isStock: p.isStock,
    poNum: p.poNum,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    createdBy: p.createdBy,
    ...docs,
    progress: procurementProgress({ isAsset: p.isAsset, isStock: p.isStock, ...docs }),
  };
}

// An asset purchase or a stock purchase, not both (a CHECK backs this up).
function assertOneKind(input: { isAsset: boolean; isStock: boolean }) {
  if (input.isAsset && input.isStock) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "A procurement is an asset purchase or a purchase for stock, not both." });
  }
}

type Tx = Prisma.TransactionClient;

const listPvs = (nums: string[]) => (nums.length === 1 ? `PV ${nums[0]}` : `PVs ${nums.join(", ")}`);

// One procurement per PO number (the unique index backs this up).
async function assertPoFree(db: PrismaClient, po: string | null, id?: string) {
  if (!po) return;
  const other = await db.procurement.findUnique({ where: { poNum: po }, select: { id: true, title: true } });
  if (other && other.id !== id) {
    throw new TRPCError({ code: "CONFLICT", message: `PO ${po} is already on procurement "${other.title}".` });
  }
}

const poTaken = (e: unknown, po: string | null) => {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
    return new TRPCError({ code: "CONFLICT", message: `PO ${po} is already on another procurement.` });
  }
  return e;
};

// PVs carrying the PO number join the procurement; PVs already in it must
// carry the same one. Returns how many PVs joined.
async function linkPoPvs(tx: Tx, procurementId: string, po: string | null): Promise<number> {
  if (!po) return 0;
  const mismatched = await tx.pV.findMany({
    where: { procurementId, AND: [{ poNum: { not: null } }, { poNum: { notIn: [po, ""] } }] },
    select: { pvNum: true },
    orderBy: { pvNum: "asc" },
  });
  if (mismatched.length > 0) {
    const one = mismatched.length === 1;
    throw new TRPCError({
      code: "CONFLICT",
      message: `${listPvs(mismatched.map((r) => r.pvNum))} in this procurement ${one ? "has a different PO number" : "have different PO numbers"}. Correct ${one ? "it" : "them"} or unlink ${one ? "it" : "them"} before setting PO ${po}.`,
    });
  }
  const elsewhere = await tx.pV.findFirst({
    where: { poNum: po, AND: [{ procurementId: { not: null } }, { procurementId: { not: procurementId } }] },
    select: { pvNum: true, procurement: { select: { title: true } } },
  });
  if (elsewhere) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `PV ${elsewhere.pvNum} has PO ${po} but is in procurement "${elsewhere.procurement?.title}". Unlink it there first.`,
    });
  }
  const { count } = await tx.pV.updateMany({ where: { poNum: po, procurementId: null }, data: { procurementId } });
  return count;
}

async function findOr404(db: PrismaClient, id: string) {
  const p = await db.procurement.findUnique({ where: { id }, include: docsInclude });
  if (!p) throw new TRPCError({ code: "NOT_FOUND", message: "Procurement not found" });
  return p;
}

// The document's current procurement, or NOT_FOUND if it doesn't exist.
async function currentLink(
  db: PrismaClient,
  type: ProcurementDocType,
  docId: string,
): Promise<{ label: string; procurementId: string | null }> {
  const row = await findLinkable(db, type, docId);
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That document no longer exists." });
  return row;
}

async function findLinkable(
  db: PrismaClient,
  type: ProcurementDocType,
  docId: string,
): Promise<{ label: string; procurementId: string | null } | null> {
  const select = { procurementId: true } as const;
  switch (type) {
    case "gsr":
      return db.gSRForm
        .findUnique({ where: { id: docId }, select: { ...select, gsrFormNum: true } })
        .then((r) => r && { label: `GSR form ${r.gsrFormNum}`, procurementId: r.procurementId });
    case "priceEvaluation":
      return db.priceEvaluation
        .findUnique({ where: { id: docId }, select: { ...select, evalNum: true } })
        .then((r) => r && { label: `Price evaluation ${r.evalNum}`, procurementId: r.procurementId });
    case "cea":
      return db.capitalExpenditure
        .findUnique({ where: { id: docId }, select: { ...select, ceaNum: true } })
        .then((r) => r && { label: `CEA form ${r.ceaNum}`, procurementId: r.procurementId });
    case "assetCreation":
      return db.assetCreation
        .findUnique({
          where: { id: docId },
          select: { ...select, forms: { select: { formNum: true }, orderBy: { position: "asc" } } },
        })
        .then(
          (r) =>
            r && {
              label: `Asset creation form ${formNumRange(r.forms.map((f) => f.formNum))}`,
              procurementId: r.procurementId,
            },
        );
    case "asset":
      return db.asset
        .findUnique({ where: { id: docId }, select: { ...select, assetNum: true } })
        .then((r) => r && { label: `Asset ${r.assetNum}`, procurementId: r.procurementId });
    case "pv":
      return db.pV
        .findUnique({ where: { id: docId }, select: { ...select, pvNum: true } })
        .then((r) => r && { label: `PV ${r.pvNum}`, procurementId: r.procurementId });
  }
}

// Point a document at a procurement (or detach it with null).
async function setLink(
  db: PrismaClient,
  type: ProcurementDocType,
  docId: string,
  procurementId: string | null,
) {
  const data = { procurementId };
  const where = { id: docId };
  switch (type) {
    case "gsr":
      return void (await db.gSRForm.update({ where, data }));
    case "priceEvaluation":
      return void (await db.priceEvaluation.update({ where, data }));
    case "assetCreation":
      return void (await db.assetCreation.update({ where, data }));
    case "cea":
      return void (await db.capitalExpenditure.update({ where, data }));
    case "asset":
      return void (await db.asset.update({ where, data }));
    case "pv":
      return void (await db.pV.update({ where, data }));
  }
}

export const procurementRouter = router({
  list: permissionProcedure("procurement:read").query(async ({ ctx }) => {
    const rows = await ctx.prisma.procurement.findMany({
      include: docsInclude,
      orderBy: { createdAt: "desc" },
    });
    return rows.map(summarize);
  }),

  getById: permissionProcedure("procurement:read")
    .input(procurementIdSchema)
    .query(async ({ ctx, input }) => summarize(await findOr404(ctx.prisma, input.id))),

  create: permissionProcedure("procurement:create")
    .input(createProcurementSchema)
    .mutation(async ({ ctx, input }) => {
      assertOneKind(input);
      const po = tidyPoNum(input.poNum);
      await assertPoFree(ctx.prisma, po);
      try {
        return await ctx.prisma.$transaction(async (tx) => {
          const p = await tx.procurement.create({
            data: {
              title: input.title,
              notes: input.notes?.trim() || null,
              isAsset: input.isAsset,
              isStock: input.isStock,
              poNum: po,
              createdById: ctx.session.user.id,
            },
            select: { id: true },
          });
          return { id: p.id, linkedPvs: await linkPoPvs(tx, p.id, po) };
        });
      } catch (e) {
        throw poTaken(e, po);
      }
    }),

  // Starts a stock purchase for a Purchase for stock GSR and links the GSR
  // to it, together. Adding a document to a procurement needs
  // `procurement:update`, as on the procurement page.
  createForGsr: permissionProcedure("procurement:create")
    .input(createForGsrSchema)
    .mutation(async ({ ctx, input }) => {
      requirePermission(ctx.session, "procurement:update");
      const gsr = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum: input.gsrFormNum },
        select: { id: true, gsrFormNum: true, stockPurpose: true, procurementId: true, items: { select: { particulars: true } } },
      });
      if (!gsr) throw new TRPCError({ code: "NOT_FOUND", message: `GSR form ${input.gsrFormNum} not found` });
      if (gsr.stockPurpose !== "PURCHASE") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Only a Purchase for stock GSR starts a stock procurement." });
      }
      if (gsr.procurementId) {
        throw new TRPCError({ code: "CONFLICT", message: `GSR form ${gsr.gsrFormNum} is already part of a procurement.` });
      }
      const items = joinNames(gsr.items.map((i) => i.particulars));
      const title = `Stock purchase: ${items}`.slice(0, 200);
      return ctx.prisma.$transaction(async (tx) => {
        const p = await tx.procurement.create({
          data: { title, isStock: true, createdById: ctx.session.user.id },
          select: { id: true },
        });
        // Guarded on procurementId: another request can't have linked it meanwhile.
        const { count } = await tx.gSRForm.updateMany({
          where: { id: gsr.id, procurementId: null },
          data: { procurementId: p.id },
        });
        if (count === 0) {
          throw new TRPCError({ code: "CONFLICT", message: `GSR form ${gsr.gsrFormNum} was just added to a procurement.` });
        }
        return p;
      });
    }),

  update: permissionProcedure("procurement:update")
    .input(updateProcurementSchema)
    .mutation(async ({ ctx, input }) => {
      assertOneKind(input);
      const p = await findOr404(ctx.prisma, input.id);
      // The asset stages hold documents: they can't just disappear.
      const assetDocs = p.assetCreations.length > 0 || p.assets.length > 0 || p.capitalExpenditure !== null;
      if (p.isAsset && !input.isAsset && assetDocs) {
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "This procurement has asset creation forms, a CEA form or assets. Unlink them before marking it as not an asset purchase.",
        });
      }
      // Received stock stays received.
      if (p.isStock && !input.isStock && p.stockMovements.length > 0) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "Stock has been received for this procurement, so it stays a purchase for stock.",
        });
      }
      if (p.gsrForm && p.isStock !== input.isStock) {
        const fits = input.isStock === (p.gsrForm.stockPurpose === "PURCHASE");
        if (!fits) {
          throw new TRPCError({
            code: "CONFLICT",
            message: input.isStock
              ? `Its GSR form ${p.gsrForm.gsrFormNum} isn't a Purchase for stock. Change its requisition type first.`
              : `Its GSR form ${p.gsrForm.gsrFormNum} is a Purchase for stock, so this stays a purchase for stock.`,
          });
        }
      }
      // Left out, the PO number stays as it is.
      const po = input.poNum === undefined ? p.poNum : tidyPoNum(input.poNum);
      await assertPoFree(ctx.prisma, po, input.id);
      try {
        return await ctx.prisma.$transaction(async (tx) => {
          await tx.procurement.update({
            where: { id: input.id },
            data: {
              title: input.title,
              notes: input.notes?.trim() || null,
              isAsset: input.isAsset,
              isStock: input.isStock,
              poNum: po,
            },
          });
          // Only a new PO number brings in PVs; PVs saved later join on their own.
          const linkedPvs = po !== p.poNum ? await linkPoPvs(tx, input.id, po) : 0;
          return { id: input.id, linkedPvs };
        });
      } catch (e) {
        throw poTaken(e, po);
      }
    }),

  // The documents stay; their link is cleared (ON DELETE SET NULL).
  delete: permissionProcedure("procurement:delete")
    .input(procurementIdSchema)
    .mutation(async ({ ctx, input }) => {
      await findOr404(ctx.prisma, input.id);
      await ctx.prisma.procurement.delete({ where: { id: input.id } });
      return { success: true };
    }),

  // Documents of a type that aren't in any procurement yet, for the
  // "Link existing" picker.
  linkCandidates: permissionProcedure("procurement:update")
    .input(linkCandidatesSchema)
    .query(async ({ ctx, input }) => {
      const where = { procurementId: null };
      switch (input.type) {
        case "gsr": {
          const rows = await ctx.prisma.gSRForm.findMany({
            where,
            select: { id: true, gsrFormNum: true, items: { select: { particulars: true } } },
            orderBy: { createdAt: "desc" },
          });
          return rows.map((r) => ({ id: r.id, label: r.gsrFormNum, hint: joinNames(r.items.map((i) => i.particulars)) }));
        }
        case "priceEvaluation": {
          const rows = await ctx.prisma.priceEvaluation.findMany({
            where,
            select: { id: true, evalNum: true, items: { select: { name: true }, orderBy: { position: "asc" } } },
            orderBy: { createdAt: "desc" },
          });
          return rows.map((r) => ({ id: r.id, label: r.evalNum, hint: joinNames(r.items.map((i) => i.name)) }));
        }
        case "pv": {
          const rows = await ctx.prisma.pV.findMany({
            where,
            select: { id: true, pvNum: true, vendor: true, poNum: true },
            orderBy: { date: "desc" },
          });
          return rows.map((r) => ({ id: r.id, label: r.pvNum, hint: r.poNum ? `${r.vendor} · PO ${r.poNum}` : r.vendor }));
        }
        case "cea": {
          const rows = await ctx.prisma.capitalExpenditure.findMany({
            where,
            select: { id: true, ceaNum: true, items: { select: { description: true }, orderBy: { position: "asc" } } },
            orderBy: { createdAt: "desc" },
          });
          return rows.map((r) => ({
            id: r.id,
            label: r.ceaNum,
            hint: joinNames(r.items.map((i) => i.description ?? "")),
          }));
        }
        case "assetCreation": {
          const rows = await ctx.prisma.assetCreation.findMany({
            where,
            select: {
              id: true,
              description1: true,
              forms: { select: { formNum: true }, orderBy: { position: "asc" } },
            },
            orderBy: { createdAt: "desc" },
          });
          return rows.map((r) => ({
            id: r.id,
            label: formNumRange(r.forms.map((f) => f.formNum)),
            hint: r.description1,
          }));
        }
        case "asset": {
          const rows = await ctx.prisma.asset.findMany({
            where,
            select: { id: true, assetNum: true, assetName: true },
            orderBy: { assetNum: "asc" },
          });
          return rows.map((r) => ({ id: r.id, label: r.assetNum, hint: r.assetName }));
        }
      }
    }),

  link: permissionProcedure("procurement:update")
    .input(linkDocumentSchema)
    .mutation(async ({ ctx, input }) => {
      const doc = await currentLink(ctx.prisma, input.type, input.docId);
      if (doc.procurementId === input.procurementId) return { success: true };
      if (doc.procurementId) {
        const other = await ctx.prisma.procurement.findUnique({
          where: { id: doc.procurementId },
          select: { title: true },
        });
        throw new TRPCError({
          code: "CONFLICT",
          message: `${doc.label} is already part of "${other?.title ?? "another procurement"}". Unlink it there first.`,
        });
      }
      await assertProcurementSlot(ctx.prisma, input.procurementId, input.type);
      if (input.type === "gsr") {
        const gsr = await ctx.prisma.gSRForm.findUnique({ where: { id: input.docId }, select: { stockPurpose: true } });
        await assertGsrFitsProcurement(ctx.prisma, input.procurementId, gsr?.stockPurpose ?? "NONE");
      }
      // A PV's PO number must agree with the procurement's.
      if (input.type === "pv") {
        const pv = await ctx.prisma.pV.findUnique({ where: { id: input.docId }, select: { poNum: true } });
        await pvProcurementId(ctx.prisma, pv?.poNum, input.procurementId);
      }
      await setLink(ctx.prisma, input.type, input.docId, input.procurementId);
      return { success: true };
    }),

  unlink: permissionProcedure("procurement:update")
    .input(unlinkDocumentSchema)
    .mutation(async ({ ctx, input }) => {
      await currentLink(ctx.prisma, input.type, input.docId);
      await setLink(ctx.prisma, input.type, input.docId, null);
      return { success: true };
    }),
});
