import { router, protectedProcedure, permissionProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import { assertUnchangedSince } from "../lib/edit-guard";
import type {
  Prisma,
  PrismaClient,
  AssetCreationStatus,
  ApprovalEventKind,
} from "@prisma/client";
import {
  createAssetCreationSchema,
  updateAssetCreationSchema,
  assetCreationByNumSchema,
  assetCreationPdfPayloadSchema,
  nextFormNumsSchema,
  sapUpdateSchema,
  rejectAssetCreationSchema,
  procurementSetsSchema,
  bulkUpdateAssetCreationSchema,
  bulkSignSchema,
  bulkSapUpdateSchema,
} from "../schemas/assetCreation.schema";
import { createSetsFromEvaluation } from "../lib/asset-creation-sets";
import { assertActorHasSignature, getSignatureDataUrl } from "../lib/approval";
import { resolveGlAccountIds } from "../lib/glAccounts";
import { getAssetCoding } from "../lib/settings";
import { assertFormPdfAccess, assertProcurementSlot, procurementBackLink } from "../lib/procurement";
import { caseVariants } from "../lib/search";
import { addRegisterEntries, lockPoReceived, registerPrefix, REGISTER_CATEGORY_INCOMPLETE } from "../lib/asset-register";
import {
  STAGE_ROLE,
  isPendingStatus,
  nextFormNums,
  sapNumKey,
  sendProblem,
  type AcRole,
} from "@/lib/asset-creation";
import { assetClassByCode, lvaProblem } from "@/lib/asset-classes";

const staffSelect = {
  select: { id: true, name: true, designation: true, idCardNo: true },
} as const;

const baseInclude = {
  glAccount: { select: { code: true, longTextEn: true } },
  requestedBy: staffSelect,
  authorizedBy: staffSelect,
  sapUpdatedBy: staffSelect,
  rejectedBy: staffSelect,
  forms: {
    orderBy: { position: "asc" },
    include: {
      // Register entries made from the form once the set was completed.
      // Disposed entries stay listed, marked by isDeleted.
      assets: { select: { id: true, assetNum: true, isDeleted: true }, orderBy: { assetNum: "asc" } },
    },
  },
  // With the receipt: a Create set's register entries wait for it.
  procurement: { select: { ...procurementBackLink.select, poReceivedAt: true } },
} as const;

const fullInclude = {
  ...baseInclude,
  approvalEvents: {
    include: {
      actor: { select: { id: true, name: true, designation: true } },
    },
    orderBy: { createdAt: "asc" },
  },
} as const;

const roleField = {
  requestedBy: "requestedById",
  authorizedBy: "authorizedById",
  sapUpdatedBy: "sapUpdatedById",
} as const satisfies Record<AcRole, string>;

// Register entries for a large set are one bulk insert; the headroom covers a
// slow link.
const TX_OPTIONS = { timeout: 15000 } as const;

export const assetCreationRouter = router({
  list: permissionProcedure("assetcreation:read").query(async ({ ctx }) => {
    return ctx.prisma.assetCreation.findMany({
      include: baseInclude,
      orderBy: { createdAt: "desc" },
    });
  }),

  // Any of the set's form numbers finds it.
  getByNum: permissionProcedure("assetcreation:read")
    .input(assetCreationByNumSchema)
    .query(async ({ ctx, input }) => {
      const ac = await ctx.prisma.assetCreation.findFirst({
        where: { forms: { some: { formNum: input.formNum } } },
        include: fullInclude,
      });
      if (!ac) throw notFound(input.formNum);
      return ac;
    }),

  // The next free form numbers for this year, for the create form. Editable
  // there.
  nextNumbers: permissionProcedure("assetcreation:create")
    .input(nextFormNumsSchema)
    .query(async ({ ctx, input }) => {
      const { businessArea } = await getAssetCoding(ctx.prisma);
      const year = new Date().getFullYear();
      const rows = await ctx.prisma.assetCreationForm.findMany({
        where: { formNum: { startsWith: `${businessArea}/${year}/` } },
        select: { formNum: true },
      });
      return nextFormNums(
        businessArea,
        year,
        rows.map((r) => r.formNum),
        input.count,
      );
    }),

  create: permissionProcedure("assetcreation:create")
    .input(createAssetCreationSchema)
    .mutation(async ({ ctx, input }) => {
      const { forms, procurementId, ...fields } = input;

      await assertFormNumsFree(ctx.prisma, forms.map((f) => f.formNum));
      const glAccountId = await glAccountForClass(ctx.prisma, fields.requestedAssetClass);
      await assertProcurementSlot(
        ctx.prisma,
        procurementId,
        "assetCreation",
        ctx.session.permissions,
      );

      const ac = await ctx.prisma.$transaction(async (tx) => {
        if (fields.requestType === "CREATE") {
          await assertSapNumsFree(tx, forms.map((f) => ({ formNum: f.formNum, sapAssetNum: f.sapAssetNum ?? "" })));
        }
        return tx.assetCreation.create({
          data: {
            ...fields,
            glAccountId,
            procurementId: procurementId ?? null,
            forms: {
              create: forms.map((f, position) => ({
                position,
                formNum: f.formNum,
                sapAssetNum: f.sapAssetNum || null,
              })),
            },
          },
          select: { id: true },
        });
      }, TX_OPTIONS);
      return { id: ac.id, formNum: forms[0].formNum };
    }),

  // Only drafts, unless the editor holds the edit_locked override. Forms are
  // matched by position, so a completed set's register entries stay linked
  // to their forms.
  update: permissionProcedure("assetcreation:update")
    .input(updateAssetCreationSchema)
    .mutation(async ({ ctx, input }) => {
      const { id, forms, loadedAt, ...fields } = input;

      const existing = await ctx.prisma.assetCreation.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          requestType: true,
          forms: { select: { id: true, position: true, formNum: true, sapAssetNum: true } },
        },
      });
      if (!existing) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Asset creation form not found" });
      }
      if (
        existing.status !== "DRAFT" &&
        !ctx.session.permissions?.includes("assetcreation:edit_locked")
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "This set has been sent: call it back to draft before editing.",
        });
      }

      await assertFormNumsFree(ctx.prisma, forms.map((f) => f.formNum), id);
      const glAccountId = await glAccountForClass(ctx.prisma, fields.requestedAssetClass);

      await ctx.prisma.$transaction(async (tx) => {
        await assertUnchangedSince(tx.assetCreation, { id: existing.id }, loadedAt, "asset creation form");
        const byPosition = new Map(existing.forms.map((f) => [f.position, f]));
        if (fields.requestType === "CREATE") {
          // A number the form already had was checked when it was entered.
          await assertSapNumsFree(
            tx,
            forms.map((f, position) => ({
              formNum: f.formNum,
              sapAssetNum: f.sapAssetNum ?? "",
              changed:
                existing.requestType !== "CREATE" ||
                sapNumKey(byPosition.get(position)?.sapAssetNum ?? "") !== sapNumKey(f.sapAssetNum ?? ""),
            })),
            id,
          );
        }
        await tx.assetCreationForm.deleteMany({
          where: { assetCreationId: id, position: { gte: forms.length } },
        });
        // Park renumbered forms on a placeholder first, so swapping two
        // numbers doesn't trip the unique index.
        const renumbered = forms
          .map((f, position) => ({ f, row: byPosition.get(position) }))
          .filter(({ f, row }) => row && row.formNum !== f.formNum);
        for (const { row } of renumbered) {
          await tx.assetCreationForm.update({
            where: { id: row!.id },
            data: { formNum: `~${row!.id}` },
          });
        }
        for (const [position, f] of forms.entries()) {
          const row = byPosition.get(position);
          const data = { formNum: f.formNum, sapAssetNum: f.sapAssetNum || null };
          if (row) {
            await tx.assetCreationForm.update({ where: { id: row.id }, data });
          } else {
            await tx.assetCreationForm.create({
              data: { ...data, position, assetCreationId: id },
            });
          }
        }
        await tx.assetCreation.update({
          where: { id },
          data: { ...fields, glAccountId },
        });
      }, TX_OPTIONS);

      return { formNum: forms[0].formNum };
    }),

  // Register entries made from the set are kept (their link is cleared).
  delete: permissionProcedure("assetcreation:delete")
    .input(assetCreationByNumSchema)
    .mutation(async ({ ctx, input }) => {
      const ac = await findOr404(ctx.prisma, input.formNum);
      await ctx.prisma.assetCreation.delete({ where: { id: ac.id } });
      return { success: true };
    }),

  // DRAFT → PENDING_AUTHORIZATION. Sending is the requester's signature, so
  // only the assigned requester can do it.
  send: protectedProcedure
    .input(assetCreationByNumSchema)
    .mutation(async ({ ctx, input }) => {
      const ac = await findOr404(ctx.prisma, input.formNum);
      const userId = ctx.session.user.id;

      if (ac.status !== "DRAFT") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only a draft set can be sent.",
        });
      }
      if (!ac.requestedById) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Choose who is requesting this before sending it.",
        });
      }
      if (ac.requestedById !== userId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the requester can send this set.",
        });
      }

      const problem = sendProblem(ac);
      if (problem) throw new TRPCError({ code: "BAD_REQUEST", message: problem });

      await assertActorHasSignature(ctx.prisma, userId);

      return transition(ctx.prisma, ac.id, userId, "AC_SENT", {
        status: "PENDING_AUTHORIZATION",
        sentAt: new Date(),
        rejectedAt: null,
        rejectedById: null,
        rejectionComment: null,
      });
    }),

  // Any pending stage → DRAFT. The requester, or anyone who may edit.
  callback: protectedProcedure
    .input(assetCreationByNumSchema)
    .mutation(async ({ ctx, input }) => {
      const ac = await findOr404(ctx.prisma, input.formNum);
      const userId = ctx.session.user.id;

      if (!isPendingStatus(ac.status)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only a set that is awaiting a signature can be called back.",
        });
      }
      const canEdit = ctx.session.permissions?.includes("assetcreation:update");
      if (ac.requestedById !== userId && !canEdit) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the requester can call this set back.",
        });
      }

      return transition(ctx.prisma, ac.id, userId, "AC_CALLED_BACK", {
        status: "DRAFT",
        ...CLEARED_STAMPS,
      });
    }),

  // Authoriser. → PENDING_SAP_UPDATE.
  authorize: protectedProcedure
    .input(assetCreationByNumSchema)
    .mutation(async ({ ctx, input }) => {
      const ac = await assertStage(ctx, input.formNum, "PENDING_AUTHORIZATION");
      return transition(ctx.prisma, ac.id, ctx.session.user.id, "AC_AUTHORIZED", {
        status: "PENDING_SAP_UPDATE",
        authorizedAt: new Date(),
      });
    }),

  // SAP updater: records each form's SAP asset number and the confirmed asset
  // class, then signs. Final step → COMPLETED. A Create set also adds its
  // register entries (one per piece) if its procurement's PO is already received.
  sapUpdate: protectedProcedure
    .input(sapUpdateSchema)
    .mutation(async ({ ctx, input }) => {
      const ac = await assertStage(ctx, input.formNum, "PENDING_SAP_UPDATE");
      const forms = await ctx.prisma.assetCreationForm.findMany({
        where: { assetCreationId: ac.id },
        orderBy: { position: "asc" },
      });

      const sapNums = new Map(input.sapAssetNums.map((s) => [s.formId, s.sapAssetNum]));
      const problem = sapUpdateProblem(ac, forms, sapNums, input.assetClass);
      if (problem) throw new TRPCError({ code: "BAD_REQUEST", message: problem });

      const register = await ctx.prisma.$transaction(
        (tx) => completeSapUpdate(tx, ac, forms, sapNums, input.assetClass, ctx.session.user.id),
        TX_OPTIONS,
      );
      return { status: "COMPLETED" as const, registered: register.entries, register: register.state };
    }),

  // ----- A procurement's sets, worked on together -----

  // Every set on a procurement, for the page that edits and signs them together.
  procurementSets: permissionProcedure("assetcreation:read")
    .input(procurementSetsSchema)
    .query(async ({ ctx, input }) => {
      const procurement = await ctx.prisma.procurement.findUnique({
        where: { id: input.procurementId },
        select: {
          id: true,
          title: true,
          isAsset: true,
          poReceivedAt: true,
          priceEvaluation: { select: { evalNum: true, status: true } },
        },
      });
      if (!procurement) {
        throw new TRPCError({ code: "NOT_FOUND", message: "That procurement no longer exists." });
      }
      const sets = await ctx.prisma.assetCreation.findMany({
        where: { procurementId: input.procurementId },
        include: baseInclude,
      });
      // In form-number order, which is the evaluation's item order.
      sets.sort((a, b) => (a.forms[0]?.formNum ?? "").localeCompare(b.forms[0]?.formNum ?? "", undefined, { numeric: true }));
      return { procurement, sets };
    }),

  // Every set on a procurement as pdfPayload gives one, for downloading
  // them together (one PDF, or a .zip of one PDF per set).
  procurementPdfPayloads: permissionProcedure("assetcreation:read")
    .input(procurementSetsSchema)
    .query(async ({ ctx, input }) => {
      const procurement = await ctx.prisma.procurement.findUnique({
        where: { id: input.procurementId },
        select: { id: true, title: true },
      });
      if (!procurement) {
        throw new TRPCError({ code: "NOT_FOUND", message: "That procurement no longer exists." });
      }
      const sets = await ctx.prisma.assetCreation.findMany({
        where: { procurementId: input.procurementId },
        include: baseInclude,
      });
      sets.sort((a, b) => (a.forms[0]?.formNum ?? "").localeCompare(b.forms[0]?.formNum ?? "", undefined, { numeric: true }));

      // The same few people sign every set: fetch each signature once.
      const cache = new Map<string, Promise<string | null>>();
      const signed = (at: Date | null, staffId: string | null) => {
        if (!at || !staffId) return Promise.resolve(null);
        if (!cache.has(staffId)) cache.set(staffId, getSignatureDataUrl(ctx.prisma, staffId));
        return cache.get(staffId)!;
      };
      const payloads = await Promise.all(
        sets.map(async (ac) => {
          const [requestedBy, authorizedBy, sapUpdatedBy] = await Promise.all([
            signed(ac.sentAt, ac.requestedById),
            signed(ac.authorizedAt, ac.authorizedById),
            signed(ac.sapUpdatedAt, ac.sapUpdatedById),
          ]);
          return { ...ac, signatures: { requestedBy, authorizedBy, sapUpdatedBy } };
        }),
      );
      return { procurement, sets: payloads };
    }),

  // Makes the draft sets from the approved price evaluation, for when that
  // didn't happen by itself (e.g. marked an asset purchase afterwards). The
  // Bandeyri GSR approval is needed here too.
  fromEvaluation: permissionProcedure("assetcreation:create")
    .input(procurementSetsSchema)
    .mutation(async ({ ctx, input }) => {
      await assertProcurementSlot(ctx.prisma, input.procurementId, "assetCreation", ctx.session.permissions);
      const made = await createSetsFromEvaluation(ctx.prisma, input.procurementId);
      if ("skipped" in made) throw new TRPCError({ code: "BAD_REQUEST", message: made.skipped });
      return made;
    }),

  // Shared fields onto every chosen set, and each item's own description and
  // value. Drafts only, unless the editor holds the edit_locked override.
  bulkUpdate: permissionProcedure("assetcreation:update")
    .input(bulkUpdateAssetCreationSchema)
    .mutation(async ({ ctx, input }) => {
      const ids = [...new Set(input.ids)];
      const sets = await ctx.prisma.assetCreation.findMany({
        where: { id: { in: ids }, procurementId: input.procurementId },
        select: { id: true, status: true, forms: { select: { formNum: true }, orderBy: { position: "asc" }, take: 1 } },
      });
      if (sets.length !== ids.length) throw staleSelection();

      const editLocked = ctx.session.permissions?.includes("assetcreation:edit_locked") ?? false;
      const sent = sets.filter((s) => s.status !== "DRAFT");
      if (sent.length > 0 && !editLocked) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: `${setLabels(sent)} ${sent.length === 1 ? "has" : "have"} been sent: call ${sent.length === 1 ? "it" : "them"} back to draft before editing.`,
        });
      }

      const rows = new Map(input.rows.map((r) => [r.id, r]));
      if ([...rows.keys()].some((id) => !ids.includes(id))) throw staleSelection();
      const versions = new Map(input.versions.map((v) => [v.id, v.loadedAt]));
      if (ids.some((id) => !versions.has(id))) throw staleSelection();
      const labelOf = new Map(sets.map((s) => [s.id, s.forms[0]?.formNum ?? "set"]));

      // Only the fields given; blank text clears.
      const shared = Object.fromEntries(
        Object.entries(input.shared)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, v === "" ? null : v]),
      ) as Prisma.AssetCreationUncheckedUpdateInput;
      if (input.shared.requestedAssetClass) {
        shared.glAccountId = await glAccountForClass(ctx.prisma, input.shared.requestedAssetClass);
      }

      await ctx.prisma.$transaction(async (tx) => {
        for (const id of ids) {
          const row = rows.get(id);
          await assertUnchangedSince(tx.assetCreation, { id }, versions.get(id)!, `asset creation form ${labelOf.get(id)}`);
          // Guarded, so a set sent meanwhile isn't changed under its signers.
          const { count } = await tx.assetCreation.updateMany({
            where: { id, ...(editLocked ? {} : { status: "DRAFT" }) },
            data: {
              ...shared,
              ...(row && {
                description1: row.description1,
                description2: row.description2 || null,
                originalValue: row.originalValue,
              }),
            },
          });
          if (count === 0) throw staleSelection();
        }
      }, TX_OPTIONS);
      return { updated: ids.length };
    }),

  // The requester sends all their chosen drafts at once; each is checked as
  // a single send would be. All or none.
  sendMany: protectedProcedure
    .input(bulkSignSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const sets = await setsAwaiting(ctx, input.procurementId, input.ids, "DRAFT", "requestedBy");
      const problems = sets.flatMap((s) => {
        const p = sendProblem(s);
        return p ? [`${s.forms[0]?.formNum}: ${p}`] : [];
      });
      if (problems.length > 0) throw fixFirst("sending", problems);
      await assertActorHasSignature(ctx.prisma, userId);

      const now = new Date();
      await ctx.prisma.$transaction(async (tx) => {
        for (const s of sets) {
          await signStep(tx, s.id, "DRAFT", userId, "AC_SENT", {
            status: "PENDING_AUTHORIZATION",
            sentAt: now,
            rejectedAt: null,
            rejectedById: null,
            rejectionComment: null,
          });
        }
      }, TX_OPTIONS);
      return { count: sets.length };
    }),

  // The authoriser signs all their chosen sets at once.
  authorizeMany: protectedProcedure
    .input(bulkSignSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const sets = await setsAwaiting(ctx, input.procurementId, input.ids, "PENDING_AUTHORIZATION", "authorizedBy");
      await assertActorHasSignature(ctx.prisma, userId);

      const now = new Date();
      await ctx.prisma.$transaction(async (tx) => {
        for (const s of sets) {
          await signStep(tx, s.id, "PENDING_AUTHORIZATION", userId, "AC_AUTHORIZED", {
            status: "PENDING_SAP_UPDATE",
            authorizedAt: now,
          });
        }
      }, TX_OPTIONS);
      return { count: sets.length };
    }),

  // The SAP updater completes all their chosen sets at once, each with its
  // own SAP numbers and confirmed class. All or none.
  sapUpdateMany: protectedProcedure
    .input(bulkSapUpdateSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const byId = new Map(input.sets.map((s) => [s.id, s]));
      const sets = await setsAwaiting(ctx, input.procurementId, [...byId.keys()], "PENDING_SAP_UPDATE", "sapUpdatedBy");

      const plans = sets.map((s) => {
        const given = byId.get(s.id)!;
        const sapNums = new Map(given.sapAssetNums.map((n) => [n.formId, n.sapAssetNum]));
        return { set: s, sapNums, assetClass: given.assetClass };
      });
      const problems = plans.flatMap(({ set, sapNums, assetClass }) => {
        const p = sapUpdateProblem(set, set.forms, sapNums, assetClass);
        return p ? [`${set.forms[0]?.formNum}: ${p}`] : [];
      });
      if (problems.length > 0) throw fixFirst("completing the SAP update", problems);
      await assertActorHasSignature(ctx.prisma, userId);

      const results = await ctx.prisma.$transaction(async (tx) => {
        const out = [];
        for (const { set, sapNums, assetClass } of plans) {
          out.push(await completeSapUpdate(tx, set, set.forms, sapNums, assetClass, userId));
        }
        return out;
      }, BULK_TX_OPTIONS);

      return {
        count: sets.length,
        registered: results.reduce((n, r) => n + r.entries, 0),
        awaitingPo: results.filter((r) => r.state === "awaiting_po").length,
      };
    }),

  // The current stage's assignee sends it back to DRAFT with a comment.
  reject: protectedProcedure
    .input(rejectAssetCreationSchema)
    .mutation(async ({ ctx, input }) => {
      const ac = await findOr404(ctx.prisma, input.formNum);
      const userId = ctx.session.user.id;

      const role = isPendingStatus(ac.status) ? STAGE_ROLE[ac.status] : null;
      if (!role || ac[roleField[role]] !== userId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the person whose signature is awaited can reject this set.",
        });
      }

      return transition(
        ctx.prisma,
        ac.id,
        userId,
        "AC_REJECTED",
        {
          status: "DRAFT",
          ...CLEARED_STAMPS,
          rejectedAt: new Date(),
          rejectedById: userId,
          rejectionComment: input.comment ?? null,
        },
        input.comment ?? null,
      );
    }),

  // The set plus each signatory's signature, included only once they've
  // signed.
  pdfPayload: protectedProcedure
    .input(assetCreationPdfPayloadSchema)
    .query(async ({ ctx, input }) => {
      await assertFormPdfAccess(ctx.prisma, ctx.session, "assetcreation:read", input.docsOf, {
        kind: "assetCreation",
        num: input.formNum,
      });
      const ac = await ctx.prisma.assetCreation.findFirst({
        where: { forms: { some: { formNum: input.formNum } } },
        include: baseInclude,
      });
      if (!ac) throw notFound(input.formNum);

      const signed = (at: Date | null, staffId: string | null) =>
        at && staffId ? getSignatureDataUrl(ctx.prisma, staffId) : Promise.resolve(null);
      const [requestedBy, authorizedBy, sapUpdatedBy] = await Promise.all([
        signed(ac.sentAt, ac.requestedById),
        signed(ac.authorizedAt, ac.authorizedById),
        signed(ac.sapUpdatedAt, ac.sapUpdatedById),
      ]);

      return { ...ac, signatures: { requestedBy, authorizedBy, sapUpdatedBy } };
    }),
});

// ----- helpers -----

type Db = PrismaClient;
type AssetCreationRow = NonNullable<Awaited<ReturnType<Db["assetCreation"]["findFirst"]>>>;

// Back to draft: every signature is cleared.
const CLEARED_STAMPS = {
  sentAt: null,
  authorizedAt: null,
  sapUpdatedAt: null,
} as const;

const notFound = (formNum: string) =>
  new TRPCError({
    code: "NOT_FOUND",
    message: `Asset creation form ${formNum} not found`,
  });

async function findOr404(db: Db, formNum: string) {
  const ac = await db.assetCreation.findFirst({
    where: { forms: { some: { formNum } } },
  });
  if (!ac) throw notFound(formNum);
  return ac;
}

// Every number must be unused by other sets.
async function assertFormNumsFree(db: Db, formNums: string[], exceptSetId?: string) {
  const taken = await db.assetCreationForm.findMany({
    where: {
      formNum: { in: formNums },
      ...(exceptSetId ? { assetCreationId: { not: exceptSetId } } : {}),
    },
    select: { formNum: true },
  });
  if (taken.length > 0) {
    throw new TRPCError({
      code: "CONFLICT",
      message:
        taken.length === 1
          ? `Form ${taken[0].formNum} already exists.`
          : `Forms ${taken.map((t) => t.formNum).join(", ")} already exist.`,
    });
  }
}

// The asset class decides the GL code the asset is capitalised under.
async function glAccountForClass(db: Db, classCode: string) {
  const assetClass = assetClassByCode(classCode)!;
  const ids = await resolveGlAccountIds(db, [assetClass.glCode]);
  return ids.get(assetClass.glCode)!;
}

// The set must be at `status`, and the caller must be that stage's assigned
// signatory with a signature on file.
async function assertStage(
  ctx: { prisma: Db; session: { user: { id: string } } },
  formNum: string,
  status: keyof typeof STAGE_ROLE,
) {
  const ac = await findOr404(ctx.prisma, formNum);
  if (ac.status !== status) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This set isn't awaiting that signature.",
    });
  }
  if (ac[roleField[STAGE_ROLE[status]]] !== ctx.session.user.id) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only the assigned signatory can sign at this stage.",
    });
  }
  await assertActorHasSignature(ctx.prisma, ctx.session.user.id);
  return ac;
}

// One workflow step: an approval-timeline event plus the status change.
async function transition(
  db: Db,
  id: string,
  actorId: string,
  kind: ApprovalEventKind,
  data: Prisma.AssetCreationUncheckedUpdateInput & { status: AssetCreationStatus },
  comment: string | null = null,
) {
  await db.$transaction([
    db.approvalEvent.create({
      data: { kind, assetCreationId: id, actorId, comment },
    }),
    db.assetCreation.update({ where: { id }, data }),
  ]);
  return { status: data.status };
}

// ----- SAP update (one set, or many in one go) -----

type SapEntry = { formNum: string; sapAssetNum: string; changed?: boolean };

/**
 * A Create form's SAP asset number is one asset's: not entered twice, not on
 * another set's Create form, nor on a register entry from outside the set.
 * Only `changed` entries are looked up, so old data can't block an edit. Run
 * in the write's transaction: the lock queues saves made at the same moment.
 */
async function assertSapNumsFree(tx: Prisma.TransactionClient, entries: SapEntry[], exceptSetId?: string) {
  const given = entries.filter((e) => e.sapAssetNum.trim());
  const taken = (num: string, where: string) =>
    new TRPCError({ code: "CONFLICT", message: `SAP asset number ${num} ${where}.` });

  const seen = new Map<string, string>();
  for (const e of given) {
    const other = seen.get(sapNumKey(e.sapAssetNum));
    if (other) throw taken(e.sapAssetNum.trim(), `is entered for both ${other} and ${e.formNum}`);
    seen.set(sapNumKey(e.sapAssetNum), e.formNum);
  }

  const nums = given.filter((e) => e.changed !== false).flatMap((e) => caseVariants(e.sapAssetNum.trim()));
  if (nums.length === 0) return;
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext('sap-asset-nums'))`;
  const form = await tx.assetCreationForm.findFirst({
    where: {
      sapAssetNum: { in: nums },
      assetCreation: { requestType: "CREATE", ...(exceptSetId ? { id: { not: exceptSetId } } : {}) },
    },
    select: { formNum: true, sapAssetNum: true },
  });
  if (form) throw taken(form.sapAssetNum!, `is already on asset creation form ${form.formNum}`);
  const asset = await tx.asset.findFirst({
    where: {
      SAPassetNum: { in: nums },
      // The set's own register entries carry its numbers.
      ...(exceptSetId
        ? { OR: [{ assetCreationFormId: null }, { assetCreationForm: { assetCreationId: { not: exceptSetId } } }] }
        : {}),
    },
    select: { assetNum: true, SAPassetNum: true },
  });
  if (asset) throw taken(asset.SAPassetNum!, `is already on asset ${asset.assetNum} in the register`);
}

type FormRow = { id: string; formNum: string };

// Why a set's SAP update can't be completed yet, or null.
function sapUpdateProblem(
  ac: AssetCreationRow,
  forms: FormRow[],
  sapNums: Map<string, string>,
  assetClass: string,
): string | null {
  const missing = forms.find((f) => !sapNums.get(f.id)?.trim());
  if (missing) return `Enter the SAP asset number for form ${missing.formNum}.`;
  // The confirmed class may differ from the requested one.
  const lva = lvaProblem(assetClass, ac.originalValue);
  if (lva) return lva;
  // Checked now so the entries can be numbered whenever they're added.
  if (ac.requestType === "CREATE" && !registerPrefix(ac)) return REGISTER_CATEGORY_INCOMPLETE;
  return null;
}

// In the caller's transaction: records the SAP numbers and confirmed class,
// completes the set, and adds its register entries if its procurement's PO is
// already received.
async function completeSapUpdate(
  tx: Prisma.TransactionClient,
  ac: AssetCreationRow,
  forms: FormRow[],
  sapNums: Map<string, string>,
  assetClass: string,
  actorId: string,
) {
  // Guarded, so a double submit can't register twice.
  const signed = await tx.assetCreation.updateMany({
    where: { id: ac.id, status: "PENDING_SAP_UPDATE" },
    data: { status: "COMPLETED", sapUpdatedAt: new Date(), assetClass },
  });
  if (signed.count === 0) {
    throw new TRPCError({ code: "CONFLICT", message: "This set has already been signed. Reload to see it." });
  }
  // Amend, delete and block forms name an existing asset, so they repeat its number.
  if (ac.requestType === "CREATE") {
    await assertSapNumsFree(tx, forms.map((f) => ({ formNum: f.formNum, sapAssetNum: sapNums.get(f.id)! })), ac.id);
  }
  for (const f of forms) {
    await tx.assetCreationForm.update({
      where: { id: f.id },
      data: { sapAssetNum: sapNums.get(f.id)!.trim() },
    });
  }

  // Register entries only once the procurement's PO is received. The row
  // lock orders this against a receipt happening at the same time.
  const isCreate = ac.requestType === "CREATE";
  let state: "added" | "awaiting_po" | "manual" | null = null;
  let entries = 0;
  if (isCreate && !ac.procurementId) state = "manual";
  if (isCreate && ac.procurementId) {
    if (await lockPoReceived(tx, ac.procurementId)) {
      entries = await addRegisterEntries(
        tx,
        ac,
        forms.map((f) => ({ id: f.id, sapAssetNum: sapNums.get(f.id)!.trim() })),
        assetClass,
      );
      state = "added";
    } else {
      state = "awaiting_po";
    }
  }

  const nums = forms.map((f) => sapNums.get(f.id)!.trim());
  const comment =
    `SAP asset no. ${nums.length === 1 ? nums[0] : `${nums[0]} … ${nums[nums.length - 1]}`}` +
    (state === "added" ? ` · ${entries} register ${entries === 1 ? "entry" : "entries"} added` : "") +
    (state === "awaiting_po" ? " · register entries are added when the PO is received" : "");
  await tx.approvalEvent.create({
    data: { kind: "AC_SAP_UPDATED", assetCreationId: ac.id, actorId, comment },
  });
  return { state, entries };
}

// ----- Signing many sets at once -----

// Many sets' register entries can take a while; still one transaction.
const BULK_TX_OPTIONS = { timeout: 60000 } as const;

const setLabels = (sets: { forms: { formNum: string }[] }[]) => {
  const nums = sets.map((s) => s.forms[0]?.formNum ?? "?");
  return nums.length <= 4 ? nums.join(", ") : `${nums.slice(0, 4).join(", ")} and ${nums.length - 4} more`;
};

const staleSelection = () =>
  new TRPCError({ code: "CONFLICT", message: "Some of these forms have changed since the page loaded. Reload and try again." });

// "Fix these before sending: 1506/2026/010: Choose the asset class… · …"
function fixFirst(action: string, problems: string[]) {
  const shown = problems.slice(0, 5).join(" · ");
  const more = problems.length > 5 ? ` · and ${problems.length - 5} more` : "";
  return new TRPCError({ code: "BAD_REQUEST", message: `Fix these before ${action}: ${shown}${more}` });
}

// The chosen sets of a procurement, each at `status` and awaiting the
// caller's signature in `role`. Refused as a whole if any isn't.
async function setsAwaiting(
  ctx: { prisma: Db; session: { user: { id: string } } },
  procurementId: string,
  ids: string[],
  status: AssetCreationStatus,
  role: AcRole,
) {
  const unique = [...new Set(ids)];
  const sets = await ctx.prisma.assetCreation.findMany({
    where: { id: { in: unique }, procurementId },
    include: { forms: { orderBy: { position: "asc" }, select: { id: true, formNum: true } } },
  });
  if (sets.length !== unique.length) throw staleSelection();
  const notMine = sets.filter((s) => s.status !== status || s[roleField[role]] !== ctx.session.user.id);
  if (notMine.length > 0) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `${setLabels(notMine)} ${notMine.length === 1 ? "isn't" : "aren't"} awaiting your signature. Reload and try again.`,
    });
  }
  return sets;
}

// One set's workflow step inside a bulk transaction: guarded on the status
// it was checked at, with its own timeline event.
async function signStep(
  tx: Prisma.TransactionClient,
  id: string,
  from: AssetCreationStatus,
  actorId: string,
  kind: ApprovalEventKind,
  data: Prisma.AssetCreationUncheckedUpdateInput & { status: AssetCreationStatus },
) {
  const { count } = await tx.assetCreation.updateMany({ where: { id, status: from }, data });
  if (count === 0) throw staleSelection();
  await tx.approvalEvent.create({ data: { kind, assetCreationId: id, actorId } });
}
