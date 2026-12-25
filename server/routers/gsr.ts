import { router, protectedProcedure, permissionProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import type { PrismaClient } from "@prisma/client";
import { assertFormPdfAccess, assertGsrFitsProcurement, assertProcurementSlot, procurementBackLink } from "../lib/procurement";
import {
  createGsrSchema,
  updateGsrSchema,
  getGsrByNumSchema,
  gsrPdfPayloadSchema,
  deleteGsrSchema,
  gsrWorkflowActionSchema,
  rejectGsrSchema,
  type GsrItemInput,
} from "../schemas/gsr.schema";
import {
  assertActorHasSignature,
  getSignatureDataUrl,
} from "../lib/approval";
import { gsrIssueQuantities, issueGsrStock, reverseGsrStock } from "../lib/stock";
import { assertUnchangedSince } from "../lib/edit-guard";

// Common include for GSR queries with all relations. The approvalEvents
// array drives the timeline on the detail page.
const gsrInclude = {
  requestedBy: true,
  authorizedBy: true,
  receivedBy: true,
  rejectedBy: true,
  items: { include: { stockItem: { select: { id: true, name: true, quantity: true, reorderLevel: true } } } },
  approvalEvents: {
    include: {
      actor: { select: { id: true, name: true, designation: true } },
    },
    orderBy: { createdAt: "asc" },
  },
  procurement: procurementBackLink,
} as const;

// The lines as stored, checked against the requisition type: an Issue from
// stock line names a stock item (its particulars become the item's name)
// and can't issue more than requested; a Purchase for stock line may name
// one; a Standard line never does.
async function stockLines(db: PrismaClient, purpose: string, items: GsrItemInput[]) {
  const base = (item: GsrItemInput) => ({
    particulars: item.particulars,
    requestedQty: item.requestedQty,
    issuedQty: item.issuedQty ?? null,
    rqdDate: item.rqdDate ?? null,
    remarks: item.remarks ?? null,
  });
  if (purpose === "NONE") return items.map((item) => ({ ...base(item), stockItemId: null }));

  const ids = [...new Set(items.map((i) => i.stockItemId).filter((id): id is string => !!id))];
  const found = await db.stockItem.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const names = new Map(found.map((s) => [s.id, s.name]));
  if (names.size !== ids.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "A picked stock item no longer exists. Pick it again." });
  }
  return items.map((item, i) => {
    if (purpose === "ISSUE") {
      if (!item.stockItemId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Pick a stock item for line ${i + 1}.` });
      }
      if (item.issuedQty != null && item.issuedQty > item.requestedQty) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Line ${i + 1}: issued can't be more than requested.` });
      }
      return { ...base(item), particulars: names.get(item.stockItemId)!, stockItemId: item.stockItemId };
    }
    return { ...base(item), stockItemId: item.stockItemId ?? null };
  });
}

// What a completed Issue from stock GSR took out, per item, to compare edits against.
const issueSignature = (purpose: string, items: { stockItemId: string | null; requestedQty: number; issuedQty: number | null }[]) =>
  JSON.stringify([...gsrIssueQuantities({ stockPurpose: purpose as "ISSUE", items })].sort());

export const gsrRouter = router({
  // List all GSR forms with relations
  list: permissionProcedure("gsr:read").query(async ({ ctx }) => {
    return ctx.prisma.gSRForm.findMany({
      include: gsrInclude,
      orderBy: { createdAt: "desc" },
    });
  }),

  // Get a GSR form by its number
  getByNum: permissionProcedure("gsr:read")
    .input(getGsrByNumSchema)
    .query(async ({ ctx, input }) => {
      const gsr = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum: input.gsrFormNum },
        include: gsrInclude,
      });

      if (!gsr) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `GSR form ${input.gsrFormNum} not found`,
        });
      }

      // How much of each issued item has been returned to stock against it.
      const returned =
        gsr.stockPurpose === "ISSUE"
          ? await ctx.prisma.stockMovement.groupBy({
              by: ["stockItemId"],
              where: { gsrFormId: gsr.id, kind: "RETURN" },
              _sum: { quantity: true },
            })
          : [];
      return {
        ...gsr,
        stockReturned: Object.fromEntries(returned.map((r) => [r.stockItemId, r._sum.quantity ?? 0])) as Record<string, number>,
      };
    }),

  // Create a GSR form with nested line items. `gsrFormNum` is manual, so the
  // uniqueness check is load-bearing.
  create: permissionProcedure("gsr:create")
    .input(createGsrSchema)
    .mutation(async ({ ctx, input }) => {
      const { items, procurementId, ...gsrData } = input;

      const existing = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum: gsrData.gsrFormNum },
      });

      if (existing) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `GSR form ${gsrData.gsrFormNum} already exists`,
        });
      }
      await assertProcurementSlot(ctx.prisma, procurementId, "gsr", ctx.session.permissions);
      await assertGsrFitsProcurement(ctx.prisma, procurementId, gsrData.stockPurpose);
      const lines = await stockLines(ctx.prisma, gsrData.stockPurpose, items);

      return ctx.prisma.gSRForm.create({
        data: {
          ...gsrData,
          procurementId: procurementId ?? null,
          items: { create: lines },
        },
        include: gsrInclude,
      });
    }),

  // Update a GSR form (delete and recreate line items).
  // Locked unless the form is in DRAFT: post-rejection editing is unblocked
  // automatically because reject sets status back to DRAFT.
  update: permissionProcedure("gsr:update")
    .input(updateGsrSchema)
    .mutation(async ({ ctx, input }) => {
      const { items, gsrFormNum, loadedAt, ...gsrUpdateData } = input;

      const existing = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum },
        include: { items: { select: { stockItemId: true, requestedQty: true, issuedQty: true } } },
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `GSR form ${gsrFormNum} not found`,
        });
      }

      // `gsr:edit_locked` is an override that bypasses the DRAFT lock.
      // `gsr:update` (the procedure-level gate) is still required.
      if (
        existing.status !== "DRAFT" &&
        !ctx.session.permissions?.includes("gsr:edit_locked")
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "GSR form is locked: call it back to DRAFT before editing.",
        });
      }

      await assertGsrFitsProcurement(ctx.prisma, existing.procurementId, gsrUpdateData.stockPurpose);
      const lines = await stockLines(ctx.prisma, gsrUpdateData.stockPurpose, items);

      // A completed issue has already taken its items out of stock: its lines are final.
      if (
        existing.status === "COMPLETED" &&
        (existing.stockPurpose === "ISSUE" || gsrUpdateData.stockPurpose === "ISSUE") &&
        (existing.stockPurpose !== gsrUpdateData.stockPurpose ||
          issueSignature(existing.stockPurpose, existing.items) !== issueSignature(gsrUpdateData.stockPurpose, lines))
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "Stock has already been issued for this GSR, so its items and quantities can't change. Delete it (which returns the stock) and enter it again.",
        });
      }

      return ctx.prisma.$transaction(async (tx) => {
        await assertUnchangedSince(tx.gSRForm, { id: existing.id }, loadedAt, "GSR form");
        await tx.gSRItem.deleteMany({
          where: { gsrFormId: existing.id },
        });

        return tx.gSRForm.update({
          where: { gsrFormNum },
          data: {
            ...gsrUpdateData,
            items: { create: lines },
          },
          include: gsrInclude,
        });
      });
    }),

  // Delete a GSR form (cascade deletes line items).
  delete: permissionProcedure("gsr:delete")
    .input(deleteGsrSchema)
    .mutation(async ({ ctx, input }) => {
      const existing = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum: input.gsrFormNum },
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `GSR form ${input.gsrFormNum} not found`,
        });
      }

      // Anything this GSR issued goes back into stock with the delete.
      await ctx.prisma.$transaction(async (tx) => {
        await reverseGsrStock(tx, existing, ctx.session.user.id, "GSR deleted");
        await tx.gSRForm.delete({ where: { gsrFormNum: input.gsrFormNum } });
      });

      return { success: true };
    }),

  // ----- Approval workflow mutations -----

  // Move DRAFT → PENDING_AUTHORIZATION. Requires `gsr:update` and an
  // authoriser assigned (without one there's no possible next step).
  send: permissionProcedure("gsr:update")
    .input(gsrWorkflowActionSchema)
    .mutation(async ({ ctx, input }) => {
      const gsr = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum: input.gsrFormNum },
      });
      if (!gsr) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `GSR form ${input.gsrFormNum} not found`,
        });
      }
      if (gsr.status !== "DRAFT") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only DRAFT GSR forms can be sent for authorization.",
        });
      }
      if (!gsr.authorizedById) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Assign an authoriser before sending for authorization.",
        });
      }

      return ctx.prisma.$transaction(async (tx) => {
        await tx.approvalEvent.create({
          data: {
            kind: "GSR_SENT_FOR_AUTHORIZATION",
            gsrFormId: gsr.id,
            actorId: ctx.session.user.id,
          },
        });
        return tx.gSRForm.update({
          where: { id: gsr.id },
          data: { status: "PENDING_AUTHORIZATION" },
          include: gsrInclude,
        });
      });
    }),

  // Callback a PENDING_AUTHORIZATION form back to DRAFT. Only legal while the
  // authoriser hasn't acted yet.
  callback: permissionProcedure("gsr:update")
    .input(gsrWorkflowActionSchema)
    .mutation(async ({ ctx, input }) => {
      const gsr = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum: input.gsrFormNum },
      });
      if (!gsr) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `GSR form ${input.gsrFormNum} not found`,
        });
      }
      if (gsr.status !== "PENDING_AUTHORIZATION") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Callback is only allowed while awaiting authorization.",
        });
      }

      return ctx.prisma.$transaction(async (tx) => {
        await tx.approvalEvent.create({
          data: {
            kind: "GSR_CALLED_BACK",
            gsrFormId: gsr.id,
            actorId: ctx.session.user.id,
          },
        });
        return tx.gSRForm.update({
          where: { id: gsr.id },
          data: { status: "DRAFT" },
          include: gsrInclude,
        });
      });
    }),

  // Authoriser action. Strict assignee gate. Advances to the receipt stage if
  // a receiver is assigned; otherwise completes the form directly.
  authorize: protectedProcedure
    .input(gsrWorkflowActionSchema)
    .mutation(async ({ ctx, input }) => {
      const gsr = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum: input.gsrFormNum },
        include: { items: { select: { stockItemId: true, requestedQty: true, issuedQty: true } } },
      });
      if (!gsr) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `GSR form ${input.gsrFormNum} not found`,
        });
      }
      if (gsr.status !== "PENDING_AUTHORIZATION") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "GSR form is not awaiting authorization.",
        });
      }
      if (gsr.authorizedById !== ctx.session.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the assigned authoriser can authorize this form.",
        });
      }
      await assertActorHasSignature(ctx.prisma, ctx.session.user.id);

      // Form Received By is optional — with no receiver, authorising
      // completes the form.
      const nextStatus = gsr.receivedById ? "PENDING_RECEIPT" : "COMPLETED";

      return ctx.prisma.$transaction(async (tx) => {
        // Completing an Issue from stock GSR takes its items out of stock;
        // a shortfall stops the whole step.
        if (nextStatus === "COMPLETED") await issueGsrStock(tx, gsr, ctx.session.user.id);
        await tx.approvalEvent.create({
          data: {
            kind: "GSR_AUTHORIZED",
            gsrFormId: gsr.id,
            actorId: ctx.session.user.id,
          },
        });
        return tx.gSRForm.update({
          where: { id: gsr.id },
          data: {
            status: nextStatus,
            authorizedAt: new Date(),
          },
          include: gsrInclude,
        });
      });
    }),

  // Receiver action. Strict assignee gate. Final step → COMPLETED.
  receive: protectedProcedure
    .input(gsrWorkflowActionSchema)
    .mutation(async ({ ctx, input }) => {
      const gsr = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum: input.gsrFormNum },
        include: { items: { select: { stockItemId: true, requestedQty: true, issuedQty: true } } },
      });
      if (!gsr) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `GSR form ${input.gsrFormNum} not found`,
        });
      }
      if (gsr.status !== "PENDING_RECEIPT") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "GSR form is not awaiting receipt.",
        });
      }
      if (gsr.receivedById !== ctx.session.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the assigned receiver can acknowledge this form.",
        });
      }
      await assertActorHasSignature(ctx.prisma, ctx.session.user.id);

      return ctx.prisma.$transaction(async (tx) => {
        await issueGsrStock(tx, gsr, ctx.session.user.id);
        await tx.approvalEvent.create({
          data: {
            kind: "GSR_RECEIVED",
            gsrFormId: gsr.id,
            actorId: ctx.session.user.id,
          },
        });
        return tx.gSRForm.update({
          where: { id: gsr.id },
          data: {
            status: "COMPLETED",
            receivedAt: new Date(),
          },
          include: gsrInclude,
        });
      });
    }),

  // Reject from any pending stage. The current-stage assignee is the only one
  // allowed to reject. Drops the form back to DRAFT, clears the `*At` columns
  // so the PDF doesn't render stale signatures, and records the rejection.
  reject: protectedProcedure
    .input(rejectGsrSchema)
    .mutation(async ({ ctx, input }) => {
      const gsr = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum: input.gsrFormNum },
      });
      if (!gsr) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `GSR form ${input.gsrFormNum} not found`,
        });
      }

      const userId = ctx.session.user.id;
      let isAllowed = false;
      if (gsr.status === "PENDING_AUTHORIZATION") {
        isAllowed = gsr.authorizedById === userId;
      } else if (gsr.status === "PENDING_RECEIPT") {
        isAllowed = gsr.receivedById === userId;
      }

      if (!isAllowed) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "Only the assignee for the current stage can reject this form.",
        });
      }

      return ctx.prisma.$transaction(async (tx) => {
        await tx.approvalEvent.create({
          data: {
            kind: "GSR_REJECTED",
            gsrFormId: gsr.id,
            actorId: userId,
            comment: input.comment ?? null,
          },
        });
        return tx.gSRForm.update({
          where: { id: gsr.id },
          data: {
            status: "DRAFT",
            authorizedAt: null,
            receivedAt: null,
            rejectedAt: new Date(),
            rejectedById: userId,
            rejectionComment: input.comment ?? null,
          },
          include: gsrInclude,
        });
      });
    }),

  // PDF payload — same as getByNum plus a base64 signature map for each
  // signatory whose stage has been approved. Pre-fetching server-side keeps
  // SharePoint URLs out of the browser and avoids react-pdf doing blocking
  // HTTP during render.
  pdfPayload: protectedProcedure
    .input(gsrPdfPayloadSchema)
    .query(async ({ ctx, input }) => {
      await assertFormPdfAccess(ctx.prisma, ctx.session, "gsr:read", input.docsOf, { kind: "gsr", num: input.gsrFormNum });
      const gsr = await ctx.prisma.gSRForm.findUnique({
        where: { gsrFormNum: input.gsrFormNum },
        include: gsrInclude,
      });
      if (!gsr) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `GSR form ${input.gsrFormNum} not found`,
        });
      }

      // Requested-by has no `*At` column — gate on "past DRAFT" instead:
      // once the form has been sent, the requested-by signature is final.
      const includeRequested = gsr.status !== "DRAFT" && !!gsr.requestedById;

      const [requestedBy, authorizedBy, receivedBy] = await Promise.all([
        includeRequested
          ? getSignatureDataUrl(ctx.prisma, gsr.requestedById)
          : Promise.resolve(null),
        gsr.authorizedAt
          ? getSignatureDataUrl(ctx.prisma, gsr.authorizedById)
          : Promise.resolve(null),
        gsr.receivedAt
          ? getSignatureDataUrl(ctx.prisma, gsr.receivedById)
          : Promise.resolve(null),
      ]);

      return {
        ...gsr,
        signatures: {
          requestedBy,
          authorizedBy,
          receivedBy,
        },
      };
    }),
});
