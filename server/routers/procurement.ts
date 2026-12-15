import { TRPCError } from "@trpc/server";
import { Prisma, type PrismaClient, type StockMovementKind } from "@prisma/client";
import { router, permissionProcedure } from "../trpc";
import {
  createProcurementSchema,
  updateProcurementSchema,
  procurementIdSchema,
  linkCandidatesSchema,
  linkDocumentSchema,
  unlinkDocumentSchema,
  setPurchaseOrderSchema,
  receivePurchaseOrderSchema,
  procurementReasonSchema,
} from "../schemas/procurement.schema";
import {
  assertGsrFitsProcurement,
  assertProcurementSlot,
  openPaymentRequestWhere,
  pvProcurementId,
  tidyPoNum,
} from "../lib/procurement";
import { receiveIntoStock, reverseProcurementReceipts } from "../lib/stock";
import { lockPoReceived, registerReceivedSets } from "../lib/asset-register";
import {
  PO_FILE_TYPES,
  BANDEYRI_GSR_FILE_TYPE,
  paymentRequestState,
  procurementProgress,
  type ProcurementDocType,
} from "@/lib/procurement";
import { requirePermission } from "@/lib/permissions";
import { deleteFile } from "@/lib/sharepoint";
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
  // A stock purchase's deliveries into stock (and any receipt undone).
  stockMovements: {
    where: { kind: { in: ["RECEIPT", "RECEIPT_REVERSED"] as StockMovementKind[] } },
    select: {
      id: true,
      kind: true,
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
    select: { id: true, assetNum: true, assetName: true, presentLocation: true, price: true, assetCreationFormId: true },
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
      kind: m.kind,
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
    poReceivedAt: p.poReceivedAt,
    poReceivingDocNum: p.poReceivingDocNum,
    paymentRequestClosedAt: p.paymentRequestClosedAt,
    paymentRequest: paymentRequestState({ ...p, pvCount: p.pvs.length }),
    bandeyriGsrApprovedAt: p.bandeyriGsrApprovedAt,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    createdBy: p.createdBy,
    ...docs,
    progress: procurementProgress({
      isAsset: p.isAsset,
      poNum: p.poNum,
      poReceivedAt: p.poReceivedAt,
      bandeyriGsrApprovedAt: p.bandeyriGsrApprovedAt,
      ...docs,
    }),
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

// Receiving can create several stock items and movements.
const TX_OPTIONS = { timeout: 15_000 };

/** UTC midnight of the picked day, so a date can't shift across the timezone. */
const dayOnly = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

// "PO set to X", "PO changed from X to Y" or "PO X removed".
function poChange(from: string | null, to: string | null): string {
  if (!from) return `PO set to ${to}`;
  if (!to) return `PO ${from} removed`;
  return `PO changed from ${from} to ${to}`;
}

/** How many PO files and invoices the procurement has. */
async function poFileCounts(db: Pick<PrismaClient, "attachment">, id: string) {
  const rows = await db.attachment.groupBy({
    by: ["reference_type"],
    where: { reference_id: id, reference_type: { in: [PO_FILE_TYPES.po, PO_FILE_TYPES.invoice] } },
    _count: { _all: true },
  });
  const count = (type: string) => rows.find((r) => r.reference_type === type)?._count._all ?? 0;
  return { po: count(PO_FILE_TYPES.po), invoice: count(PO_FILE_TYPES.invoice) };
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

  // Also what the purchase order stage needs: its file counts and the
  // procurement's events (PO number changes, receipt, payment request).
  getById: permissionProcedure("procurement:read")
    .input(procurementIdSchema)
    .query(async ({ ctx, input }) => {
      const [p, files, events] = await Promise.all([
        findOr404(ctx.prisma, input.id),
        poFileCounts(ctx.prisma, input.id),
        ctx.prisma.approvalEvent.findMany({
          where: { procurementId: input.id },
          include: { actor: { select: { id: true, name: true, designation: true } } },
          orderBy: { createdAt: "asc" },
        }),
      ]);
      return { ...summarize(p), poFileCount: files.po, invoiceCount: files.invoice, events };
    }),

  create: permissionProcedure("procurement:create")
    .input(createProcurementSchema)
    .mutation(async ({ ctx, input }) => {
      assertOneKind(input);
      return ctx.prisma.procurement.create({
        data: {
          title: input.title,
          notes: input.notes?.trim() || null,
          isAsset: input.isAsset,
          isStock: input.isStock,
          createdById: ctx.session.user.id,
        },
        select: { id: true },
      });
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
      // A received PO received stock (or didn't): its kind is settled.
      if (p.poReceivedAt && p.isStock !== input.isStock) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `The purchase order has been received, so this ${p.isStock ? "stays" : "can't become"} a purchase for stock. Undo the receipt first.`,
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
      await ctx.prisma.procurement.update({
        where: { id: input.id },
        data: {
          title: input.title,
          notes: input.notes?.trim() || null,
          isAsset: input.isAsset,
          isStock: input.isStock,
        },
      });
      return { id: input.id };
    }),

  // The documents stay; their link is cleared (ON DELETE SET NULL). The PO
  // and invoice files go with it. A received PO must be undone first, so
  // its stock comes back out.
  delete: permissionProcedure("procurement:delete")
    .input(procurementIdSchema)
    .mutation(async ({ ctx, input }) => {
      await findOr404(ctx.prisma, input.id);
      const fileWhere = {
        reference_id: input.id,
        reference_type: { in: [PO_FILE_TYPES.po, PO_FILE_TYPES.invoice, BANDEYRI_GSR_FILE_TYPE] },
      };
      const files = await ctx.prisma.$transaction(async (tx) => {
        const rows = await tx.attachment.findMany({ where: fileWhere, select: { sharepointFileName: true } });
        await tx.attachment.deleteMany({ where: fileWhere });
        const { count } = await tx.procurement.deleteMany({ where: { id: input.id, poReceivedAt: null } });
        if (count === 0) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Its purchase order has been received. Undo the receipt before deleting the procurement.",
          });
        }
        return rows;
      });
      // After commit; a file left behind in SharePoint is harmless.
      await Promise.allSettled(
        files.flatMap((f) => (f.sharepointFileName ? [deleteFile(f.sharepointFileName)] : [])),
      );
      return { success: true };
    }),

  // ----- Purchase order -----

  // Sets, changes or clears the PO number. PVs carrying it join the
  // procurement. Fixed once the PO is received.
  setPurchaseOrder: permissionProcedure("procurement:purchase_order")
    .input(setPurchaseOrderSchema)
    .mutation(async ({ ctx, input }) => {
      const p = await ctx.prisma.procurement.findUnique({
        where: { id: input.id },
        select: { id: true, poNum: true, poReceivedAt: true },
      });
      if (!p) throw new TRPCError({ code: "NOT_FOUND", message: "Procurement not found" });
      if (p.poReceivedAt) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "The purchase order has been received, so its number is fixed. Undo the receipt to change it.",
        });
      }
      const po = tidyPoNum(input.poNum);
      if (po === p.poNum) return { linkedPvs: 0 };
      await assertPoFree(ctx.prisma, po, p.id);
      try {
        return await ctx.prisma.$transaction(async (tx) => {
          // Guarded: not received, and still the number read above.
          const { count } = await tx.procurement.updateMany({
            where: { id: p.id, poReceivedAt: null, poNum: p.poNum },
            data: { poNum: po },
          });
          if (count === 0) {
            throw new TRPCError({ code: "CONFLICT", message: "The purchase order changed meanwhile. Reload and try again." });
          }
          const linkedPvs = await linkPoPvs(tx, p.id, po);
          await tx.approvalEvent.create({
            data: { kind: "PO_NUMBER_CHANGED", procurementId: p.id, actorId: ctx.session.user.id, comment: poChange(p.poNum, po) },
          });
          return { linkedPvs };
        });
      } catch (e) {
        throw poTaken(e, po);
      }
    }),

  // Marks the PO received with its receiving document number, receiving a
  // stock purchase's lines into stock. This opens the payment request.
  receive: permissionProcedure("procurement:receive")
    .input(receivePurchaseOrderSchema)
    .mutation(async ({ ctx, input }) => {
      const p = await ctx.prisma.procurement.findUnique({
        where: { id: input.id },
        select: {
          id: true,
          title: true,
          isStock: true,
          poNum: true,
          poReceivedAt: true,
          gsrForm: { select: { gsrFormNum: true, items: { select: { id: true } } } },
        },
      });
      if (!p) throw new TRPCError({ code: "NOT_FOUND", message: "Procurement not found" });
      if (p.poReceivedAt) throw new TRPCError({ code: "CONFLICT", message: "This purchase order has already been received." });
      if (!p.poNum) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Set the PO number before receiving." });
      // A day of slack, so "today" is accepted whatever the timezone.
      if (input.date.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The receipt date can't be in the future." });
      }
      const lines = input.lines ?? [];
      if (p.isStock) {
        if (!p.gsrForm) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Add the requisition (GSR form) first: its lines are received into stock." });
        }
        if (lines.length === 0) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Enter what was delivered for at least one line." });
        }
        const lineIds = new Set(p.gsrForm.items.map((i) => i.id));
        if (lines.some((l) => !lineIds.has(l.gsrItemId))) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "The requisition has changed. Reload the page and try again." });
        }
      } else if (lines.length > 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `"${p.title}" isn't a purchase for stock, so nothing is received into stock.` });
      }
      const date = dayOnly(input.date);
      const docNum = input.receivingDocNum;

      try {
        return await ctx.prisma.$transaction(async (tx) => {
          // Guarded first: a second receive stops here, and the row stays
          // locked so the files can't be removed while this commits.
          const { count } = await tx.procurement.updateMany({
            where: { id: p.id, poReceivedAt: null, poNum: { not: null } },
            data: { poReceivedAt: date, poReceivingDocNum: docNum, paymentRequestClosedAt: null },
          });
          if (count === 0) {
            throw new TRPCError({ code: "CONFLICT", message: "This purchase order has just been received." });
          }
          const files = await poFileCounts(tx, p.id);
          if (files.po === 0 || files.invoice === 0) {
            throw new TRPCError({
              code: "PRECONDITION_FAILED",
              message: `Upload the ${files.po === 0 ? "PO" : ""}${files.po === 0 && files.invoice === 0 ? " and the " : ""}${files.invoice === 0 ? "invoice" : ""} before receiving.`,
            });
          }
          const received = p.isStock
            ? await receiveIntoStock(tx, { procurementId: p.id, lines, date, reference: docNum, actorId: ctx.session.user.id })
            : 0;
          // Completed asset creation forms get their register entries now.
          const registered = await registerReceivedSets(tx, p.id);
          const comment =
            `Receiving document ${docNum}` +
            (registered > 0 ? ` · ${registered} asset register ${registered === 1 ? "entry" : "entries"} added` : "");
          await tx.approvalEvent.create({
            data: { kind: "PO_RECEIVED", procurementId: p.id, actorId: ctx.session.user.id, comment },
          });
          return { received, registered };
        }, TX_OPTIONS);
      } catch (e) {
        // A stock item or asset number was taken meanwhile.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
          throw new TRPCError({ code: "CONFLICT", message: "A stock item or asset register entry was just added at the same moment. Try again." });
        }
        throw e;
      }
    }),

  // Undoes a receipt (e.g. the wrong document number), taking any stock it
  // received back out. Not once a PV has been raised for it, nor while asset
  // register entries made from its asset creation forms exist.
  undoReceive: permissionProcedure("procurement:receive")
    .input(procurementReasonSchema)
    .mutation(async ({ ctx, input }) => {
      const p = await ctx.prisma.procurement.findUnique({
        where: { id: input.id },
        select: { id: true, poNum: true, poReceivedAt: true, poReceivingDocNum: true, pvs: { select: { pvNum: true }, take: 1 } },
      });
      if (!p) throw new TRPCError({ code: "NOT_FOUND", message: "Procurement not found" });
      if (!p.poReceivedAt) throw new TRPCError({ code: "BAD_REQUEST", message: "This purchase order hasn't been received." });
      if (p.pvs.length > 0) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `PV ${p.pvs[0].pvNum} has been raised for this purchase order. Unlink or delete it before undoing the receipt.`,
        });
      }
      await ctx.prisma.$transaction(async (tx) => {
        const { count } = await tx.procurement.updateMany({
          where: { id: p.id, poReceivedAt: { not: null }, pvs: { none: {} } },
          data: { poReceivedAt: null, poReceivingDocNum: null, paymentRequestClosedAt: null },
        });
        if (count === 0) {
          throw new TRPCError({ code: "CONFLICT", message: "The purchase order changed meanwhile. Reload and try again." });
        }
        const registered = await tx.asset.count({ where: { procurementId: p.id, assetCreationFormId: { not: null } } });
        if (registered > 0) {
          throw new TRPCError({
            code: "CONFLICT",
            message: `${registered} asset register ${registered === 1 ? "entry was" : "entries were"} added from this purchase's asset creation forms. Delete ${registered === 1 ? "it" : "them"} from the asset register before undoing the receipt.`,
          });
        }
        await reverseProcurementReceipts(tx, {
          procurementId: p.id,
          reference: p.poReceivingDocNum ?? `PO ${p.poNum}`,
          note: `Receipt undone: ${input.reason}`,
          actorId: ctx.session.user.id,
        });
        await tx.approvalEvent.create({
          data: { kind: "PO_RECEIPT_UNDONE", procurementId: p.id, actorId: ctx.session.user.id, comment: input.reason },
        });
      }, TX_OPTIONS);
      return { success: true };
    }),

  // Budget staff close a payment request that won't get a PV (e.g. paid from
  // petty cash). A PV joining later is still fine.
  closePaymentRequest: permissionProcedure("pv:create")
    .input(procurementReasonSchema)
    .mutation(async ({ ctx, input }) => {
      await ctx.prisma.$transaction(async (tx) => {
        const { count } = await tx.procurement.updateMany({
          where: { id: input.id, ...openPaymentRequestWhere },
          data: { paymentRequestClosedAt: new Date() },
        });
        if (count === 0) {
          throw new TRPCError({ code: "CONFLICT", message: "This payment request is no longer open." });
        }
        await tx.approvalEvent.create({
          data: { kind: "PAYMENT_REQUEST_CLOSED", procurementId: input.id, actorId: ctx.session.user.id, comment: input.reason },
        });
      });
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
      if (input.type === "assetCreation") {
        // A completed set joining a received purchase is registered now.
        const registered = await ctx.prisma.$transaction(async (tx) => {
          await tx.assetCreation.update({ where: { id: input.docId }, data: { procurementId: input.procurementId } });
          return (await lockPoReceived(tx, input.procurementId)) ? registerReceivedSets(tx, input.procurementId) : 0;
        }, TX_OPTIONS);
        return { success: true, registered };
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
