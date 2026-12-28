import { router, protectedProcedure, permissionProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import type { Prisma } from "@prisma/client";
import { assertUnchangedSince } from "../lib/edit-guard";
import {
  createPvSchema,
  updatePvSchema,
  updatePvTrackingSchema,
  getPvByNumSchema,
  deletePvSchema,
  yearFilterSchema,
  pvWorkflowActionSchema,
  rejectPvSchema,
  unpostPvSchema,
  setPvSignatorySchema,
  pvProcurementPrefillSchema,
  pvRecurringPrefillSchema,
  docsSourceSchema,
  type PvSignatoryRole,
  type GLDetailInput,
} from "../schemas/pv.schema";
import {
  assertActorHasSignature,
  getSignatureDataUrl,
} from "../lib/approval";
import { resolveGlAccountIds } from "../lib/glAccounts";
import {
  assertProcurementSlot,
  procurementBackLink,
  pvBundleDocs,
  pvPrefillFrom,
  resolvePvLink,
  sourceBundleDocs,
  tidyPoNum,
} from "../lib/procurement";
import { assertPeriodPayable, pvRecurringPrefill } from "../lib/recurring-payment";
import { canTrack, hasDocumentNum, maldivesDay, readyToPost } from "@/lib/pv-tracking";
import { toMvr } from "@/utils/currency";

// GL lines as stored: the form sends each line's GL code; the line keeps the
// account's id. `glIds` comes from resolveGlAccountIds, so every code is in it.
const glLineCreates = (glDetails: GLDetailInput[], glIds: Map<number, number>) =>
  glDetails.map((gl) => ({
    glAccountId: glIds.get(gl.code)!,
    fund: gl.fund,
    amount: gl.amount,
  }));

// The account's code (and name) travel with each GL line on reads.
const glDetailsWithAccount = {
  include: { glAccount: { select: { code: true, longTextEn: true } } },
} as const;

// Which stage each signatory role owns, for reassignment. `stampField` is
// the column the workflow writes when that role signs; `rollbackTo` is the
// status the PV returns to when an already-signed role is reassigned, and
// `clears` lists that stage's stamp plus every downstream one.
//
// Rollback is not optional polish: `verify` / `authoriseOne` / `authoriseTwo`
// each guard on an exact status, so clearing a stamp without moving `status`
// back would strand the PV — the new signatory could never sign, and the card
// would read "Awaiting" next to an APPROVED voucher.
//
// `preparedBy` has no stamp column and no procedure to re-run (`send` is
// gated on pv:update, not on preparedById), so reassigning it is a plain FK
// swap at any status. The visible effect is that `pdfPayload` stamps the new
// preparer's signature, since it keys off `status !== "DRAFT"`.
const SIGNATORY_STAGES: Record<
  PvSignatoryRole,
  {
    fkField: "preparedById" | "verifiedById" | "authorisedByOneId" | "authorisedByTwoId";
    label: string;
    stampField: "verifiedAt" | "authorisedByOneAt" | "authorisedByTwoAt" | null;
    rollbackTo: "PENDING_VERIFICATION" | "PENDING_AUTHORISATION_ONE" | "PENDING_AUTHORISATION_TWO" | null;
    /** How `rollbackTo` reads in the timeline comment. */
    rollbackLabel: string | null;
    clears: ("verifiedAt" | "authorisedByOneAt" | "authorisedByTwoAt")[];
  }
> = {
  preparedBy: {
    fkField: "preparedById",
    label: "Prepared by",
    stampField: null,
    rollbackTo: null,
    rollbackLabel: null,
    clears: [],
  },
  verifiedBy: {
    fkField: "verifiedById",
    label: "Verified by",
    stampField: "verifiedAt",
    rollbackTo: "PENDING_VERIFICATION",
    rollbackLabel: "pending verification",
    clears: ["verifiedAt", "authorisedByOneAt", "authorisedByTwoAt"],
  },
  authorisedByOne: {
    fkField: "authorisedByOneId",
    label: "Authorised by (1)",
    stampField: "authorisedByOneAt",
    rollbackTo: "PENDING_AUTHORISATION_ONE",
    rollbackLabel: "pending authorisation (1)",
    clears: ["authorisedByOneAt", "authorisedByTwoAt"],
  },
  authorisedByTwo: {
    fkField: "authorisedByTwoId",
    label: "Authorised by (2)",
    stampField: "authorisedByTwoAt",
    rollbackTo: "PENDING_AUTHORISATION_TWO",
    rollbackLabel: "pending authorisation (2)",
    clears: ["authorisedByTwoAt"],
  },
};

// "28 Dec 2026", as the timeline shows dates.
const readableDay = (d: Date) =>
  new Date(maldivesDay(d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// As entered. Without it, saving one invoice's document number can move it.
const INVOICE_ORDER: Prisma.InvoiceOrderByWithRelationInput[] = [{ createdAt: "asc" }, { id: "asc" }];

// Common include for PV queries with all relations. The approvalEvents
// array drives the timeline on the detail page.
const pvInclude = {
  preparedBy: true,
  verifiedBy: true,
  authorisedByOne: true,
  authorisedByTwo: true,
  rejectedBy: true,
  postedBy: true,
  invoices: {
    orderBy: INVOICE_ORDER,
    include: {
      glDetails: glDetailsWithAccount,
    },
  },
  approvalEvents: {
    include: {
      actor: { select: { id: true, name: true, designation: true } },
    },
    orderBy: { createdAt: "asc" },
  },
  procurement: procurementBackLink,
  recurringPaymentPeriod: {
    select: {
      id: true,
      periodStart: true,
      recurringPayment: { select: { id: true, name: true, frequency: true } },
    },
  },
} as const;

export const pvRouter = router({
  // GET /pvs - List all PVs with relations
  list: permissionProcedure("pv:read").query(async ({ ctx }) => {
    return ctx.prisma.pV.findMany({
      include: pvInclude,
      orderBy: { createdAt: "desc" },
    });
  }),

  // GET /pvs/{pvNum} - Get PV by number
  getByNum: permissionProcedure("pv:read")
    .input(getPvByNumSchema)
    .query(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
        include: pvInclude,
      });

      if (!pv) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `PV ${input.pvNum} not found`,
        });
      }

      return pv;
    }),

  // GET /pv/latest - Get most recent PV
  latest: permissionProcedure("pv:read").query(async ({ ctx }) => {
    const pv = await ctx.prisma.pV.findFirst({
      orderBy: { createdAt: "desc" },
      include: pvInclude,
    });

    if (!pv) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "No PVs found",
      });
    }

    return pv;
  }),

  // GET /pv/year/{year} - Get PVs by fiscal year (PV.date within [year-01-01, year+1-01-01))
  byYear: permissionProcedure("pv:read")
    .input(yearFilterSchema)
    .query(async ({ ctx, input }) => {
      const yearNum = Number(input.year);
      return ctx.prisma.pV.findMany({
        where: {
          date: {
            gte: new Date(Date.UTC(yearNum, 0, 1)),
            lt: new Date(Date.UTC(yearNum + 1, 0, 1)),
          },
        },
        include: pvInclude,
        orderBy: { date: "desc" },
      });
    }),

  // GET /pv/gl/{year} - Aggregate GL totals by code for the fiscal year
  glTotalsByYear: permissionProcedure("pv:read")
    .input(yearFilterSchema)
    .query(async ({ ctx, input }) => {
      const yearNum = Number(input.year);
      const pvs = await ctx.prisma.pV.findMany({
        where: {
          date: {
            gte: new Date(Date.UTC(yearNum, 0, 1)),
            lt: new Date(Date.UTC(yearNum + 1, 0, 1)),
          },
        },
        include: {
          invoices: {
            include: {
              glDetails: { include: { glAccount: { select: { code: true } } } },
            },
          },
        },
      });

      // Aggregate GL totals by code, in MVR — GL amounts are stored in the
      // PV's document currency, and the chart reports a single currency.
      const glTotals: Record<number, number> = {};

      for (const pv of pvs) {
        for (const invoice of pv.invoices) {
          for (const gl of invoice.glDetails) {
            const code = gl.glAccount.code;
            if (glTotals[code] === undefined) {
              glTotals[code] = 0;
            }
            glTotals[code] += toMvr(gl.amount, pv.exchangeRate);
          }
        }
      }

      // Round to 2 decimal places
      for (const code in glTotals) {
        glTotals[code] = Math.round(glTotals[code] * 100) / 100;
      }

      return glTotals;
    }),

  // POST /pvs - Create PV with nested invoices/GL details
  create: permissionProcedure("pv:create")
    .input(createPvSchema)
    .mutation(async ({ ctx, input }) => {
      const { invoices, procurementId, recurringPaymentPeriodId, ...pvData } = input;

      // Check if pvNum already exists
      const existing = await ctx.prisma.pV.findUnique({
        where: { pvNum: pvData.pvNum },
      });

      if (existing) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `PV ${pvData.pvNum} already exists`,
        });
      }

      const glIds = await resolveGlAccountIds(
        ctx.prisma,
        invoices.flatMap((inv) => inv.glDetails.map((gl) => gl.code)),
      );
      if (procurementId && recurringPaymentPeriodId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A PV pays a procurement or a recurring payment, not both." });
      }
      await assertProcurementSlot(ctx.prisma, procurementId, "pv", ctx.session.permissions);
      // Straight into a recurring payment: only from its raised payment request.
      if (recurringPaymentPeriodId) await assertPeriodPayable(ctx.prisma, recurringPaymentPeriodId);
      // A PO number that matches a procurement or a recurring payment puts the PV in it.
      const link = await resolvePvLink(ctx.prisma, pvData.poNum, { procurementId, recurringPaymentPeriodId });

      // Use nested create for PV with invoices and GL details
      return ctx.prisma.pV.create({
        data: {
          ...pvData,
          poNum: tidyPoNum(pvData.poNum),
          procurementId: link.procurementId,
          recurringPaymentPeriodId: link.recurringPaymentPeriodId,
          invoices: {
            create: invoices.map((invoice) => ({
              comments: invoice.comments,
              invoiceNumber: invoice.invoiceNumber,
              invoiceDate: invoice.invoiceDate,
              invoiceTotal: invoice.invoiceTotal,
              glDetails: {
                create: glLineCreates(invoice.glDetails, glIds),
              },
            })),
          },
        },
        include: pvInclude,
      });
    }),

  // PUT /pvs - Update PV (delete and recreate invoices/GL).
  // Locked unless the PV is in DRAFT: post-rejection editing is unblocked
  // automatically because reject sets status back to DRAFT.
  update: permissionProcedure("pv:update")
    .input(updatePvSchema)
    .mutation(async ({ ctx, input }) => {
      const { invoices, pvNum, loadedAt, ...pvUpdateData } = input;

      const existing = await ctx.prisma.pV.findUnique({
        where: { pvNum },
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `PV ${pvNum} not found`,
        });
      }

      // `pv:edit_locked` is an override that bypasses the DRAFT lock.
      // `pv:update` (the procedure-level gate) is still required; this
      // just relaxes the workflow check on top.
      if (
        existing.status !== "DRAFT" &&
        !ctx.session.permissions?.includes("pv:edit_locked")
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "PV is locked: callback it back to DRAFT before editing.",
        });
      }

      // Signatory assignments are frozen once a PV leaves DRAFT. The workflow
      // writes the signature *dates* (verifiedAt/authorisedByOneAt/...) against
      // these FKs, so overwriting or nulling them here (reachable via the
      // pv:edit_locked override) desyncs the person from the date and surfaces
      // as "UNASSIGNED" next to a "Signed on" date. To change signatories,
      // callback the PV to DRAFT first.
      if (existing.status !== "DRAFT") {
        delete pvUpdateData.preparedById;
        delete pvUpdateData.verifiedById;
        delete pvUpdateData.authorisedByOneId;
        delete pvUpdateData.authorisedByTwoId;
      }

      const glIds = await resolveGlAccountIds(
        ctx.prisma,
        invoices.flatMap((inv) => inv.glDetails.map((gl) => gl.code)),
      );
      // Left out, the PO number stays as it is.
      const poNum = pvUpdateData.poNum === undefined ? existing.poNum : tidyPoNum(pvUpdateData.poNum);
      const link = await resolvePvLink(ctx.prisma, poNum, existing);

      // Use transaction to handle nested updates atomically
      await ctx.prisma.$transaction(async (tx) => {
        await assertUnchangedSince(tx.pV, { id: existing.id }, loadedAt, "PV");
        // The lines are rewritten, so each one's document number is carried over.
        const before = await tx.invoice.findMany({ where: { pvId: existing.id }, select: { id: true, documentNum: true } });
        const documentNums = new Map(before.map((i) => [i.id, i.documentNum]));
        // A new line has no number yet, so an approved PV is no longer parked.
        const unpark =
          existing.status === "APPROVED" &&
          existing.parkedDate !== null &&
          invoices.some((i) => !i.id || !documentNums.has(i.id));
        if (unpark) {
          await tx.approvalEvent.create({
            data: {
              kind: "UNPARKED",
              pvId: existing.id,
              actorId: ctx.session.user.id,
              comment: "An invoice was added, and it needs a document number.",
            },
          });
        }
        // Delete existing invoices (cascade deletes GL details)
        await tx.invoice.deleteMany({
          where: { pvId: existing.id },
        });

        // Update PV and recreate invoices
        await tx.pV.update({
          where: { pvNum },
          data: {
            ...pvUpdateData,
            poNum,
            ...(unpark && { parkedDate: null }),
            procurementId: link.procurementId,
            recurringPaymentPeriodId: link.recurringPaymentPeriodId,
            invoices: {
              create: invoices.map((invoice) => ({
                comments: invoice.comments,
                documentNum: invoice.id ? documentNums.get(invoice.id) : null,
                invoiceNumber: invoice.invoiceNumber,
                invoiceDate: invoice.invoiceDate,
                invoiceTotal: invoice.invoiceTotal,
                glDetails: {
                  create: glLineCreates(invoice.glDetails, glIds),
                },
              })),
            },
          },
        });
      });

      // Read the result back after commit: the full include is many round
      // trips, and keeping it out of the transaction keeps that well inside
      // Prisma's interactive-transaction timeout.
      return ctx.prisma.pV.findUniqueOrThrow({
        where: { pvNum },
        include: pvInclude,
      });
    }),

  // Parking & clearing: document numbers, parking date, clearing document and
  // transfer number, once the PV is approved. Needs no `pv:edit_locked`, since
  // it can't change what was approved.
  updateTracking: permissionProcedure("pv:update")
    .input(updatePvTrackingSchema)
    .mutation(async ({ ctx, input }) => {
      const target = await ctx.prisma.pV.findUnique({ where: { pvNum: input.pvNum }, select: { id: true } });
      if (!target) {
        throw new TRPCError({ code: "NOT_FOUND", message: `PV ${input.pvNum} not found` });
      }

      await ctx.prisma.$transaction(async (tx) => {
        await assertUnchangedSince(tx.pV, { id: target.id }, input.loadedAt, "PV");
        const pv = await tx.pV.findUniqueOrThrow({
          where: { id: target.id },
          select: { status: true, parkedDate: true, clearingDocDate: true, invoices: { select: { id: true, documentNum: true } } },
        });
        if (!canTrack(pv.status)) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Parking and clearing details can be entered once the PV is approved." });
        }

        const sent = new Map(input.invoices.map((i) => [i.id, i.documentNum]));
        if (sent.size !== input.invoices.length || sent.size !== pv.invoices.length || pv.invoices.some((i) => !sent.has(i.id))) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "The invoices don't match this PV. Reload the page and try again." });
        }

        // An older PV parked without its numbers may stay so, but none can be
        // taken off a parked one.
        const blank = pv.invoices.filter((i) => !sent.get(i.id));
        if (input.parkedDate && blank.length > 0 && (pv.parkedDate === null || blank.some(hasDocumentNum))) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Every invoice needs a document number for the PV to be parked.",
          });
        }
        if (pv.status === "POSTED" && pv.parkedDate && !input.parkedDate) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "A posted PV can't be unparked. Unpost it first." });
        }

        for (const i of pv.invoices) {
          const documentNum = sent.get(i.id) ?? null;
          if (documentNum !== i.documentNum) await tx.invoice.update({ where: { id: i.id }, data: { documentNum } });
        }

        // The same day keeps the stored value, so nothing is logged for it.
        const sameDay = (a: Date | null, b: Date | null) => (a && maldivesDay(a)) === (b && maldivesDay(b));
        const parkingChanged = !sameDay(input.parkedDate, pv.parkedDate);
        await tx.pV.update({
          where: { id: target.id },
          data: {
            clearingDocNum: input.clearingDocNum,
            transferNum: input.transferNum,
            ...(!sameDay(input.clearingDocDate, pv.clearingDocDate) && { clearingDocDate: input.clearingDocDate }),
            ...(parkingChanged && { parkedDate: input.parkedDate }),
          },
        });
        if (parkingChanged) {
          await tx.approvalEvent.create({
            data: {
              kind: input.parkedDate ? "PARKED" : "UNPARKED",
              pvId: target.id,
              actorId: ctx.session.user.id,
              comment: input.parkedDate
                ? pv.parkedDate
                  ? `Parking date changed: ${readableDay(pv.parkedDate)} → ${readableDay(input.parkedDate)}`
                  : `Parking date: ${readableDay(input.parkedDate)}`
                : null,
            },
          });
        }
      });

      return ctx.prisma.pV.findUniqueOrThrow({ where: { id: target.id }, include: pvInclude });
    }),

  // Reassign a single signatory from the PV detail page. Deliberately
  // narrow: it never touches invoices, unlike `update` which rewrites
  // every invoice and GL row and strips signatory FKs on live PVs.
  setSignatory: permissionProcedure("pv:update")
    .input(setPvSignatorySchema)
    .mutation(async ({ ctx, input }) => {
      const stage = SIGNATORY_STAGES[input.role];

      const existing = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
        include: {
          preparedBy: { select: { name: true } },
          verifiedBy: { select: { name: true } },
          authorisedByOne: { select: { name: true } },
          authorisedByTwo: { select: { name: true } },
        },
      });
      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `PV ${input.pvNum} not found`,
        });
      }

      // Same rule as `update`: `pv:edit_locked` is an additive override
      // that relaxes the DRAFT lock, not a replacement for `pv:update`.
      if (
        existing.status !== "DRAFT" &&
        !ctx.session.permissions?.includes("pv:edit_locked")
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "PV is locked: callback it back to DRAFT before editing.",
        });
      }

      // Only the second authoriser is optional — the workflow skips that
      // stage when it is unset. Blanking any other role would leave a PV
      // nobody can move forward.
      if (input.staffId === null && input.role !== "authorisedByTwo") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `${stage.label} cannot be left unassigned.`,
        });
      }

      let newName = "Unassigned";
      if (input.staffId !== null) {
        const staff = await ctx.prisma.staff.findUnique({
          where: { id: input.staffId },
          select: { name: true },
        });
        if (!staff) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "That staff member no longer exists.",
          });
        }
        newName = staff.name;
      }

      const currentId = existing[stage.fkField];
      if (currentId === input.staffId) return existing;

      const previousName = existing[input.role]?.name ?? "Unassigned";

      // Rollback only bites when this role had actually signed. An
      // unsigned role (or preparedBy, which has no stamp) is a plain swap.
      const hadSigned =
        stage.stampField !== null && existing[stage.stampField] !== null;

      const data: Record<string, unknown> = { [stage.fkField]: input.staffId };
      if (hadSigned && stage.rollbackTo) {
        for (const field of stage.clears) data[field] = null;
        data.status = stage.rollbackTo;
        // A posted voucher that loses an approval is no longer posted.
        data.postedAt = null;
        data.postedById = null;
      }

      const comment = hadSigned
        ? `${stage.label}: ${previousName} → ${newName}. Signed stages from this point were cleared; the PV returns to ${stage.rollbackLabel}.`
        : `${stage.label}: ${previousName} → ${newName}`;

      return ctx.prisma.$transaction(async (tx) => {
        await tx.approvalEvent.create({
          data: {
            kind: "PV_SIGNATORY_CHANGED",
            pvId: existing.id,
            actorId: ctx.session.user.id,
            comment,
          },
        });
        return tx.pV.update({
          where: { id: existing.id },
          data,
          include: pvInclude,
        });
      });
    }),

  // DELETE /pvs/{pvNum} - Delete PV
  delete: permissionProcedure("pv:delete")
    .input(deletePvSchema)
    .mutation(async ({ ctx, input }) => {
      const existing = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `PV ${input.pvNum} not found`,
        });
      }

      // Cascade delete handles invoices and glDetails
      await ctx.prisma.pV.delete({
        where: { pvNum: input.pvNum },
      });

      return { success: true };
    }),

  // ----- Approval workflow mutations -----

  // Move DRAFT → PENDING_VERIFICATION. Requires `pv:update` and a verifier
  // assigned (without one there's no possible next step).
  send: permissionProcedure("pv:update")
    .input(pvWorkflowActionSchema)
    .mutation(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
      });
      if (!pv) {
        throw new TRPCError({ code: "NOT_FOUND", message: `PV ${input.pvNum} not found` });
      }
      if (pv.status !== "DRAFT") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only DRAFT PVs can be sent for verification.",
        });
      }
      if (!pv.verifiedById) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Assign a verifier before sending for verification.",
        });
      }
      // Without a first authoriser the PV would wait, once verified, at a
      // stage nobody is assigned to (and show in no one's inbox).
      if (!pv.authorisedByOneId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Assign the first authoriser before sending for verification.",
        });
      }

      return ctx.prisma.$transaction(async (tx) => {
        await tx.approvalEvent.create({
          data: {
            kind: "SENT_FOR_VERIFICATION",
            pvId: pv.id,
            actorId: ctx.session.user.id,
          },
        });
        return tx.pV.update({
          where: { id: pv.id },
          data: { status: "PENDING_VERIFICATION" },
          include: pvInclude,
        });
      });
    }),

  // Callback a PENDING_VERIFICATION PV back to DRAFT. Only legal while the
  // verifier hasn't acted yet — once verified, the flow is past callback.
  callback: permissionProcedure("pv:update")
    .input(pvWorkflowActionSchema)
    .mutation(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
      });
      if (!pv) {
        throw new TRPCError({ code: "NOT_FOUND", message: `PV ${input.pvNum} not found` });
      }
      if (pv.status !== "PENDING_VERIFICATION") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Callback is only allowed while awaiting verification.",
        });
      }

      return ctx.prisma.$transaction(async (tx) => {
        await tx.approvalEvent.create({
          data: {
            kind: "CALLED_BACK",
            pvId: pv.id,
            actorId: ctx.session.user.id,
          },
        });
        return tx.pV.update({
          where: { id: pv.id },
          data: { status: "DRAFT" },
          include: pvInclude,
        });
      });
    }),

  // Verifier action. Strict assignee gate. Advances to authorisation stage.
  verify: protectedProcedure
    .input(pvWorkflowActionSchema)
    .mutation(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
      });
      if (!pv) {
        throw new TRPCError({ code: "NOT_FOUND", message: `PV ${input.pvNum} not found` });
      }
      if (pv.status !== "PENDING_VERIFICATION") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "PV is not awaiting verification.",
        });
      }
      if (pv.verifiedById !== ctx.session.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the assigned verifier can verify this PV.",
        });
      }
      await assertActorHasSignature(ctx.prisma, ctx.session.user.id);

      return ctx.prisma.$transaction(async (tx) => {
        await tx.approvalEvent.create({
          data: {
            kind: "VERIFIED",
            pvId: pv.id,
            actorId: ctx.session.user.id,
          },
        });
        return tx.pV.update({
          where: { id: pv.id },
          data: {
            status: "PENDING_AUTHORISATION_ONE",
            verifiedAt: new Date(),
          },
          include: pvInclude,
        });
      });
    }),

  // Authoriser stage 1. Advances to stage 2 if a second authoriser is
  // assigned; otherwise jumps straight to APPROVED.
  authoriseOne: protectedProcedure
    .input(pvWorkflowActionSchema)
    .mutation(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
      });
      if (!pv) {
        throw new TRPCError({ code: "NOT_FOUND", message: `PV ${input.pvNum} not found` });
      }
      if (pv.status !== "PENDING_AUTHORISATION_ONE") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "PV is not awaiting first authorisation.",
        });
      }
      if (pv.authorisedByOneId !== ctx.session.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the assigned first authoriser can authorise this PV.",
        });
      }
      await assertActorHasSignature(ctx.prisma, ctx.session.user.id);

      const nextStatus = pv.authorisedByTwoId
        ? "PENDING_AUTHORISATION_TWO"
        : "APPROVED";

      return ctx.prisma.$transaction(async (tx) => {
        await tx.approvalEvent.create({
          data: {
            kind: "AUTHORISED_ONE",
            pvId: pv.id,
            actorId: ctx.session.user.id,
          },
        });
        return tx.pV.update({
          where: { id: pv.id },
          data: {
            status: nextStatus,
            authorisedByOneAt: new Date(),
          },
          include: pvInclude,
        });
      });
    }),

  // Authoriser stage 2. Final step → APPROVED.
  authoriseTwo: protectedProcedure
    .input(pvWorkflowActionSchema)
    .mutation(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
      });
      if (!pv) {
        throw new TRPCError({ code: "NOT_FOUND", message: `PV ${input.pvNum} not found` });
      }
      if (pv.status !== "PENDING_AUTHORISATION_TWO") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "PV is not awaiting second authorisation.",
        });
      }
      if (pv.authorisedByTwoId !== ctx.session.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the assigned second authoriser can authorise this PV.",
        });
      }
      await assertActorHasSignature(ctx.prisma, ctx.session.user.id);

      return ctx.prisma.$transaction(async (tx) => {
        await tx.approvalEvent.create({
          data: {
            kind: "AUTHORISED_TWO",
            pvId: pv.id,
            actorId: ctx.session.user.id,
          },
        });
        return tx.pV.update({
          where: { id: pv.id },
          data: {
            status: "APPROVED",
            authorisedByTwoAt: new Date(),
          },
          include: pvInclude,
        });
      });
    }),

  // Post an APPROVED, parked PV. Permission-gated (`pv:post`) rather than
  // assignee-gated — any holder can post. Requires the actor to have a
  // signature on file (stamped onto the PDF). POSTED until unposted.
  post: permissionProcedure("pv:post")
    .input(pvWorkflowActionSchema)
    .mutation(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
        include: { invoices: { select: { documentNum: true } } },
      });
      if (!pv) {
        throw new TRPCError({ code: "NOT_FOUND", message: `PV ${input.pvNum} not found` });
      }
      if (pv.status !== "APPROVED") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only an approved PV can be posted.",
        });
      }
      if (!readyToPost(pv)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Park the PV before posting it: every invoice needs a document number, and the PV a parking date.",
        });
      }
      await assertActorHasSignature(ctx.prisma, ctx.session.user.id);

      const now = new Date();
      return ctx.prisma.$transaction(async (tx) => {
        // Guarded on the version checked above, so it can't be unparked meanwhile.
        const { count } = await tx.pV.updateMany({
          where: { id: pv.id, updatedAt: pv.updatedAt },
          data: {
            status: "POSTED",
            postedAt: now,
            postedById: ctx.session.user.id,
            // Mirror onto the legacy `postingDate` column so existing
            // display/exports (e.g. the lifecycle "Posted" step) reflect it.
            postingDate: now,
          },
        });
        if (count === 0) {
          throw new TRPCError({ code: "CONFLICT", message: "This PV was just changed. Reload and try again." });
        }
        await tx.approvalEvent.create({
          data: {
            kind: "POSTED",
            pvId: pv.id,
            actorId: ctx.session.user.id,
          },
        });
        return tx.pV.findUniqueOrThrow({ where: { id: pv.id }, include: pvInclude });
      });
    }),

  // Undo a posting: back to APPROVED, ready to post again. Same gate as
  // posting. Clears the posting stamp (and its signature on the PDF), and
  // records the step on the timeline with the optional reason.
  unpost: permissionProcedure("pv:post")
    .input(unpostPvSchema)
    .mutation(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
      });
      if (!pv) {
        throw new TRPCError({ code: "NOT_FOUND", message: `PV ${input.pvNum} not found` });
      }
      if (pv.status !== "POSTED") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only a posted PV can be unposted.",
        });
      }

      // The posting date goes only if posting set it; one typed in by hand
      // (or imported) stays.
      const postingDateFromPost =
        pv.postingDate !== null &&
        pv.postedAt !== null &&
        pv.postingDate.getTime() === pv.postedAt.getTime();

      return ctx.prisma.$transaction(async (tx) => {
        // Guarded on POSTED, so two people unposting at once can't both log it.
        const { count } = await tx.pV.updateMany({
          where: { id: pv.id, status: "POSTED" },
          data: {
            status: "APPROVED",
            postedAt: null,
            postedById: null,
            ...(postingDateFromPost && { postingDate: null }),
          },
        });
        if (count === 0) {
          throw new TRPCError({ code: "CONFLICT", message: "This PV was just changed. Reload and try again." });
        }
        await tx.approvalEvent.create({
          data: {
            kind: "UNPOSTED",
            pvId: pv.id,
            actorId: ctx.session.user.id,
            comment: input.comment || null,
          },
        });
        return tx.pV.findUniqueOrThrow({ where: { id: pv.id }, include: pvInclude });
      });
    }),

  // Reject from any pending stage. The current-stage assignee is the only
  // one allowed to reject. Drops the PV back to DRAFT, clears the `*At`
  // columns so the PDF doesn't render stale signatures, and records the
  // rejection with optional comment.
  reject: protectedProcedure
    .input(rejectPvSchema)
    .mutation(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
      });
      if (!pv) {
        throw new TRPCError({ code: "NOT_FOUND", message: `PV ${input.pvNum} not found` });
      }

      const userId = ctx.session.user.id;
      let isAllowed = false;
      if (pv.status === "PENDING_VERIFICATION") {
        isAllowed = pv.verifiedById === userId;
      } else if (pv.status === "PENDING_AUTHORISATION_ONE") {
        isAllowed = pv.authorisedByOneId === userId;
      } else if (pv.status === "PENDING_AUTHORISATION_TWO") {
        isAllowed = pv.authorisedByTwoId === userId;
      }

      if (!isAllowed) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "Only the assignee for the current stage can reject this PV.",
        });
      }

      return ctx.prisma.$transaction(async (tx) => {
        await tx.approvalEvent.create({
          data: {
            kind: "REJECTED",
            pvId: pv.id,
            actorId: userId,
            comment: input.comment ?? null,
          },
        });
        return tx.pV.update({
          where: { id: pv.id },
          data: {
            status: "DRAFT",
            verifiedAt: null,
            authorisedByOneAt: null,
            authorisedByTwoAt: null,
            rejectedAt: new Date(),
            rejectedById: userId,
            rejectionComment: input.comment ?? null,
          },
          include: pvInclude,
        });
      });
    }),

  // Reference documents, in print order, all of them: a saved procurement or
  // recurring payment PV's (pv:read), or a raised payment request's while its
  // PV is being created (pv:create). Checked in sourceBundleDocs. Null when
  // there are none (or the PV has attachments of its own).
  referenceDocs: protectedProcedure
    .input(docsSourceSchema)
    .query(async ({ ctx, input }) => {
      const bundle = await sourceBundleDocs(ctx.prisma, ctx.session, input);
      return bundle && { docs: bundle.docs };
    }),

  // What a new PV takes from a recurring payment period: its PV template,
  // PO number, notes and invoice lines. Null until the payment is requested.
  recurringPrefill: permissionProcedure("pv:create")
    .input(pvRecurringPrefillSchema)
    .query(({ ctx, input }) => pvRecurringPrefill(ctx.prisma, input.periodId)),

  // What a new PV takes from a received PO's procurement forms (vendor, GL,
  // total, invoice lines…). Null before the PO is received: the same point
  // Budget staff can open its invoices.
  procurementPrefill: permissionProcedure("pv:create")
    .input(pvProcurementPrefillSchema)
    .query(({ ctx, input }) => pvPrefillFrom(ctx.prisma, input)),

  // PDF payload — same as getByNum plus a base64 signature map for each
  // signatory whose stage has been approved. Pre-fetching server-side
  // keeps SharePoint URLs out of the browser and avoids react-pdf doing
  // blocking HTTP during render.
  pdfPayload: permissionProcedure("pv:read")
    .input(getPvByNumSchema)
    .query(async ({ ctx, input }) => {
      const pv = await ctx.prisma.pV.findUnique({
        where: { pvNum: input.pvNum },
        include: pvInclude,
      });
      if (!pv) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `PV ${input.pvNum} not found`,
        });
      }

      // Prepared-by has no `*At` column — gate on "past DRAFT" instead:
      // once a PV has been sent, the prepared-by signature is final.
      const includePrepared = pv.status !== "DRAFT" && !!pv.preparedById;

      const [preparedBy, verifiedBy, authorisedByOne, authorisedByTwo, postedBy] =
        await Promise.all([
          includePrepared
            ? getSignatureDataUrl(ctx.prisma, pv.preparedById)
            : Promise.resolve(null),
          pv.verifiedAt
            ? getSignatureDataUrl(ctx.prisma, pv.verifiedById)
            : Promise.resolve(null),
          pv.authorisedByOneAt
            ? getSignatureDataUrl(ctx.prisma, pv.authorisedByOneId)
            : Promise.resolve(null),
          pv.authorisedByTwoAt
            ? getSignatureDataUrl(ctx.prisma, pv.authorisedByTwoId)
            : Promise.resolve(null),
          pv.postedAt
            ? getSignatureDataUrl(ctx.prisma, pv.postedById)
            : Promise.resolve(null),
        ]);

      // A procurement's or recurring payment's PV prints with its documents
      // after it, unless it has attachments of its own.
      const found = await pvBundleDocs(ctx.prisma, pv);
      const bundle = found && { docs: found.docs };

      return {
        ...pv,
        signatures: {
          preparedBy,
          verifiedBy,
          authorisedByOne,
          authorisedByTwo,
          postedBy,
        },
        bundle,
      };
    }),
});
