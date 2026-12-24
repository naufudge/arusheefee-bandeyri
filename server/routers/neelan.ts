import { router, protectedProcedure, permissionProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import { Prisma, type ApprovalEventKind, type NeelanStatus, type PrismaClient } from "@prisma/client";
import {
  createNeelanSchema,
  updateNeelanSchema,
  neelanByNumSchema,
  nextNeelanNumSchema,
  neelanCommentSchema,
  neelanLotNumberSchema,
  type CreateNeelanInput,
} from "../schemas/neelan.schema";
import { assertActorHasSignature, getSignatureDataUrl } from "../lib/approval";
import { getAssetCoding, getOfficeStamp, getParentMinistry } from "../lib/settings";
import { photosByAsset, type AssetPhoto } from "../lib/asset-photos";
import { assertUnchangedSince } from "../lib/edit-guard";
import { hasPermission } from "@/lib/permissions";
import { deleteFile } from "@/lib/sharepoint";
import { ASSET_PHOTO_FILE_TYPE } from "@/lib/assets";
import {
  NEELAN_FE_FILE_TYPE,
  NEELAN_ROLES,
  assetSnapshot,
  neelanPhotoProblem,
  neelanSendProblem,
  nextNeelanNum,
} from "@/lib/neelan";

const staffSelect = {
  select: { id: true, name: true, designation: true, dhivehiName: true, dhivehiDesignation: true },
} as const;

const baseInclude = {
  createdBy: staffSelect,
  preparedBy: staffSelect,
  checkedBy: staffSelect,
  sentBy: staffSelect,
  completedBy: staffSelect,
  rejectedBy: staffSelect,
  items: {
    orderBy: { sortOrder: "asc" },
    include: { asset: { select: { id: true, assetNum: true, assetName: true, isDeleted: true } } },
  },
} as const;

const fullInclude = {
  ...baseInclude,
  approvalEvents: {
    include: { actor: { select: { id: true, name: true, designation: true } } },
    orderBy: { createdAt: "asc" },
  },
} as const;

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

// Bulk writes keep this well under the limit; the headroom covers a slow link.
const TX_OPTIONS = { timeout: 15000 } as const;

// Each item with its asset's photos.
async function withPhotos<T extends { items: { assetId: string }[] }>(
  db: Db,
  form: T,
): Promise<Omit<T, "items"> & { items: (T["items"][number] & { photos: AssetPhoto[] })[] }> {
  const photos = await photosByAsset(
    db,
    form.items.map((it) => it.assetId),
  );
  return {
    ...form,
    items: form.items.map((it) => ({ ...it, photos: photos.get(it.assetId) ?? [] })),
  };
}

async function findOr404(db: Db, num: string) {
  const form = await db.neelanForm.findUnique({ where: { num }, include: baseInclude });
  if (!form) throw new TRPCError({ code: "NOT_FOUND", message: `Neelan form ${num} not found` });
  return form;
}

const conflict = (message: string) => new TRPCError({ code: "CONFLICT", message });
const changedMeanwhile = () => conflict("This form changed meanwhile. Reload the page and try again.");

// The heading values a draft copies from settings.
async function headerValues(db: Db | Tx) {
  const [ministry, coding] = await Promise.all([getParentMinistry(db), getAssetCoding(db)]);
  return { ministryDv: ministry.nameDv.trim(), businessArea: coding.businessArea };
}

// Replaces a draft's items, with fresh printed values from each asset. Every
// asset must be in the register and on no other form (assetId is unique too).
async function writeItems(tx: Tx, formId: string, items: CreateNeelanInput["items"]) {
  const assets = await tx.asset.findMany({
    where: { id: { in: items.map((i) => i.assetId) } },
    include: { neelanItem: { select: { formId: true, form: { select: { num: true } } } } },
  });
  const byId = new Map(assets.map((a) => [a.id, a]));
  for (const it of items) {
    const a = byId.get(it.assetId);
    if (!a) throw new TRPCError({ code: "NOT_FOUND", message: "One of the assets no longer exists. Remove it and try again." });
    if (a.isDeleted) throw conflict(`Asset ${a.assetNum} has been removed from the register.`);
    if (a.neelanItem && a.neelanItem.formId !== formId) {
      throw conflict(`Asset ${a.assetNum} is already on neelan form ${a.neelanItem.form.num}.`);
    }
  }
  await tx.neelanItem.deleteMany({ where: { formId } });
  const now = new Date();
  await tx.neelanItem.createMany({
    data: items.map((it, sortOrder) => ({
      formId,
      assetId: it.assetId,
      sortOrder,
      nameDv: it.nameDv,
      reason: it.reason,
      ...assetSnapshot(byId.get(it.assetId)!, now),
    })),
  });
}

// Re-copies the printed values from the assets and settings (on sending).
async function refreshSnapshots(tx: Tx, formId: string) {
  const items = await tx.neelanItem.findMany({ where: { formId }, include: { asset: true } });
  const now = new Date();
  for (const it of items) {
    await tx.neelanItem.update({ where: { id: it.id }, data: assetSnapshot(it.asset, now) });
  }
  await tx.neelanForm.update({ where: { id: formId }, data: await headerValues(tx) });
}

// An asset joining another form at the same moment trips the unique index.
async function catchTakenAsset<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const target = String((e.meta as { target?: unknown } | undefined)?.target ?? "");
      if (target.includes("assetId") || target.includes("neelan_items")) {
        throw conflict("One of these assets was just added to another neelan form. Reload and try again.");
      }
      throw conflict("That form number is already taken.");
    }
    throw e;
  }
}

// One workflow step: the status change, guarded on the status it leaves,
// and its timeline event, in one transaction.
async function step(
  db: Db,
  formId: string,
  from: NeelanStatus[],
  actorId: string,
  kind: ApprovalEventKind,
  data: Prisma.NeelanFormUncheckedUpdateManyInput & { status: NeelanStatus },
  comment: string | null = null,
  extra?: (tx: Tx) => Promise<void>,
) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.neelanForm.updateMany({ where: { id: formId, status: { in: from } }, data });
    if (count === 0) throw changedMeanwhile();
    await tx.approvalEvent.create({ data: { kind, neelanFormId: formId, actorId, comment } });
    await extra?.(tx);
  }, TX_OPTIONS);
  return { status: data.status };
}

// Back to draft: every signature and the FE approval are cleared.
const CLEARED_STAMPS = { submittedAt: null, checkedAt: null, feApprovedAt: null } as const;

// The assets on a form that have no photo yet.
async function missingPhotos(db: Db | Tx, assetIds: string[]) {
  if (assetIds.length === 0) return 0;
  const rows = await db.attachment.groupBy({
    by: ["reference_id"],
    where: { reference_type: ASSET_PHOTO_FILE_TYPE, reference_id: { in: assetIds } },
  });
  const have = new Set(rows.map((r) => r.reference_id));
  return assetIds.filter((id) => !have.has(id)).length;
}

type Signer = { id: string; name: string; dhivehiName: string | null; dhivehiDesignation: string | null } | null;

export const neelanRouter = router({
  list: permissionProcedure("neelan:read").query(async ({ ctx }) => {
    const forms = await ctx.prisma.neelanForm.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        num: true,
        kind: true,
        status: true,
        lotNumber: true,
        createdAt: true,
        sentAt: true,
        completedAt: true,
        preparedBy: { select: { name: true } },
        checkedById: true,
        sentById: true,
        preparedById: true,
        items: {
          orderBy: { sortOrder: "asc" },
          select: { assetId: true, inventoryNo: true, nameDv: true, asset: { select: { assetName: true } } },
        },
      },
    });
    const photos = await photosByAsset(
      ctx.prisma,
      forms.flatMap((f) => f.items.map((it) => it.assetId)),
    );
    return forms.map(({ items, ...f }) => ({
      ...f,
      itemCount: items.length,
      missingPhotos: items.filter((it) => !photos.has(it.assetId)).length,
      assetNames: items.slice(0, 4).map((it) => it.asset.assetName),
      inventoryNos: items.map((it) => it.inventoryNo),
    }));
  }),

  getByNum: permissionProcedure("neelan:read")
    .input(neelanByNumSchema)
    .query(async ({ ctx, input }) => {
      const form = await ctx.prisma.neelanForm.findUnique({ where: { num: input.num }, include: fullInclude });
      if (!form) throw new TRPCError({ code: "NOT_FOUND", message: `Neelan form ${input.num} not found` });
      return withPhotos(ctx.prisma, form);
    }),

  // The next free "NL-YYYY-N" for the create form. Editable there.
  nextNumber: permissionProcedure("neelan:create")
    .input(nextNeelanNumSchema)
    .query(async ({ ctx, input }) => {
      const rows = await ctx.prisma.neelanForm.findMany({
        where: { num: { startsWith: `NL-${input.year}-` } },
        select: { num: true },
      });
      return nextNeelanNum(input.year, rows.map((r) => r.num));
    }),

  create: permissionProcedure("neelan:create")
    .input(createNeelanSchema)
    .mutation(async ({ ctx, input }) => {
      const { items, num, lotNumber, ...fields } = input;
      const taken = await ctx.prisma.neelanForm.findUnique({ where: { num }, select: { id: true } });
      if (taken) throw conflict(`Neelan form ${num} already exists`);
      const header = await headerValues(ctx.prisma);

      return catchTakenAsset(() =>
        ctx.prisma.$transaction(async (tx) => {
          const form = await tx.neelanForm.create({
            data: { num, lotNumber: lotNumber || null, ...fields, ...header, createdById: ctx.session.user.id },
            select: { id: true, num: true },
          });
          await writeItems(tx, form.id, items);
          return form;
        }, TX_OPTIONS),
      );
    }),

  // Drafts only. The items are rewritten with fresh values from the assets.
  update: permissionProcedure("neelan:update")
    .input(updateNeelanSchema)
    .mutation(async ({ ctx, input }) => {
      const { items, num, lotNumber, loadedAt, ...fields } = input;
      const form = await findOr404(ctx.prisma, num);
      if (form.status !== "DRAFT") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only a draft form can be edited. Call it back first." });
      }
      const header = await headerValues(ctx.prisma);
      await catchTakenAsset(() =>
        ctx.prisma.$transaction(async (tx) => {
          await assertUnchangedSince(tx.neelanForm, { id: form.id }, loadedAt, "neelan form");
          const { count } = await tx.neelanForm.updateMany({
            where: { id: form.id, status: "DRAFT" },
            data: { lotNumber: lotNumber || null, ...fields, ...header },
          });
          if (count === 0) throw changedMeanwhile();
          await writeItems(tx, form.id, items);
        }, TX_OPTIONS),
      );
      return { num };
    }),

  // Drafts only; the items go with it, so its assets are free again.
  delete: permissionProcedure("neelan:delete")
    .input(neelanByNumSchema)
    .mutation(async ({ ctx, input }) => {
      const form = await findOr404(ctx.prisma, input.num);
      if (form.status !== "DRAFT") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only a draft form can be deleted." });
      }
      const fileWhere = { reference_type: NEELAN_FE_FILE_TYPE, reference_id: form.id };
      const files = await ctx.prisma.$transaction(async (tx) => {
        const rows = await tx.attachment.findMany({ where: fileWhere, select: { sharepointFileName: true } });
        await tx.attachment.deleteMany({ where: fileWhere });
        const { count } = await tx.neelanForm.deleteMany({ where: { id: form.id, status: "DRAFT" } });
        if (count === 0) throw changedMeanwhile();
        return rows;
      });
      await Promise.allSettled(files.flatMap((f) => (f.sharepointFileName ? [deleteFile(f.sharepointFileName)] : [])));
      return { success: true };
    }),

  // DRAFT → PENDING_CHECK. Sending is the preparer's signature. The printed
  // values are copied once more and freeze from here.
  send: protectedProcedure.input(neelanByNumSchema).mutation(async ({ ctx, input }) => {
    const form = await findOr404(ctx.prisma, input.num);
    const userId = ctx.session.user.id;
    if (form.status !== "DRAFT") throw new TRPCError({ code: "FORBIDDEN", message: "Only a draft form can be sent." });
    if (form.preparedById !== userId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Only the person who prepared this form can send it." });
    }
    const { ministryDv } = await headerValues(ctx.prisma);
    const roles: [string, Signer][] = [
      [NEELAN_ROLES[0].en, form.preparedBy],
      [NEELAN_ROLES[1].en, form.checkedBy],
      [NEELAN_ROLES[2].en, form.sentBy],
    ];
    const problem = neelanSendProblem({
      items: form.items,
      checkedById: form.checkedById,
      sentById: form.sentById,
      feNameDv: form.feNameDv,
      feDesignationDv: form.feDesignationDv,
      ministryDv,
      signatories: roles.flatMap(([label, s]) => (s ? [{ label, ...s }] : [])),
    });
    if (problem) throw new TRPCError({ code: "BAD_REQUEST", message: problem });
    await assertActorHasSignature(ctx.prisma, userId);

    return step(
      ctx.prisma,
      form.id,
      ["DRAFT"],
      userId,
      "NEELAN_SENT_FOR_CHECK",
      { status: "PENDING_CHECK", submittedAt: new Date(), rejectedAt: null, rejectedById: null, rejectionComment: null },
      null,
      (tx) => refreshSnapshots(tx, form.id),
    );
  }),

  // PENDING_CHECK → DRAFT, before the checker signs. The preparer, or anyone who may edit.
  callback: protectedProcedure.input(neelanByNumSchema).mutation(async ({ ctx, input }) => {
    const form = await findOr404(ctx.prisma, input.num);
    const userId = ctx.session.user.id;
    if (form.status !== "PENDING_CHECK") {
      throw new TRPCError({ code: "FORBIDDEN", message: "Only a form awaiting its check can be called back." });
    }
    if (form.preparedById !== userId && !hasPermission(ctx.session, "neelan:update")) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Only the preparer can call this form back." });
    }
    return step(ctx.prisma, form.id, ["PENDING_CHECK"], userId, "NEELAN_CALLED_BACK", {
      status: "DRAFT",
      ...CLEARED_STAMPS,
    });
  }),

  // The checker signs. → PENDING_FE (print it for the FE).
  check: protectedProcedure.input(neelanByNumSchema).mutation(async ({ ctx, input }) => {
    const form = await findOr404(ctx.prisma, input.num);
    const userId = ctx.session.user.id;
    if (form.status !== "PENDING_CHECK") throw new TRPCError({ code: "FORBIDDEN", message: "This form isn't awaiting its check." });
    if (form.checkedById !== userId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Only the assigned checker can check this form." });
    }
    await assertActorHasSignature(ctx.prisma, userId);
    return step(ctx.prisma, form.id, ["PENDING_CHECK"], userId, "NEELAN_CHECKED", {
      status: "PENDING_FE",
      checkedAt: new Date(),
    });
  }),

  // The FE declined the printout: back to draft. The preparer, the checker,
  // or anyone who may edit.
  returnToDraft: protectedProcedure.input(neelanCommentSchema).mutation(async ({ ctx, input }) => {
    const form = await findOr404(ctx.prisma, input.num);
    const userId = ctx.session.user.id;
    if (form.status !== "PENDING_FE") {
      throw new TRPCError({ code: "FORBIDDEN", message: "Only a form awaiting FE approval can be returned to draft here." });
    }
    const allowed =
      form.preparedById === userId || form.checkedById === userId || hasPermission(ctx.session, "neelan:update");
    if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "Only the preparer or the checker can return this form." });
    return step(
      ctx.prisma,
      form.id,
      ["PENDING_FE"],
      userId,
      "NEELAN_RETURNED",
      { status: "DRAFT", ...CLEARED_STAMPS },
      input.comment || null,
    );
  }),

  // The awaited signatory sends it back to draft. At the last step the FE's
  // copy goes too: it approved a version that will now change.
  reject: protectedProcedure.input(neelanCommentSchema).mutation(async ({ ctx, input }) => {
    const form = await findOr404(ctx.prisma, input.num);
    const userId = ctx.session.user.id;
    const assignee =
      form.status === "PENDING_CHECK" ? form.checkedById : form.status === "PENDING_SEND" ? form.sentById : null;
    if (!assignee || assignee !== userId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Only the person whose signature is awaited can reject this form." });
    }
    const fileWhere = { reference_type: NEELAN_FE_FILE_TYPE, reference_id: form.id };
    const files: { sharepointFileName: string | null }[] = [];
    const result = await step(
      ctx.prisma,
      form.id,
      [form.status],
      userId,
      "NEELAN_REJECTED",
      {
        status: "DRAFT",
        ...CLEARED_STAMPS,
        rejectedAt: new Date(),
        rejectedById: userId,
        rejectionComment: input.comment || null,
      },
      input.comment || null,
      async (tx) => {
        files.push(...(await tx.attachment.findMany({ where: fileWhere, select: { sharepointFileName: true } })));
        await tx.attachment.deleteMany({ where: fileWhere });
      },
    );
    await Promise.allSettled(files.flatMap((f) => (f.sharepointFileName ? [deleteFile(f.sharepointFileName)] : [])));
    return result;
  }),

  // The last signature: PENDING_SEND → SENT, once every asset has a photo.
  // The form row is locked first, so a photo can't be removed meanwhile.
  sendForNeelan: protectedProcedure.input(neelanByNumSchema).mutation(async ({ ctx, input }) => {
    const form = await findOr404(ctx.prisma, input.num);
    const userId = ctx.session.user.id;
    if (form.status !== "PENDING_SEND") {
      throw new TRPCError({ code: "FORBIDDEN", message: "This form isn't awaiting its last signature." });
    }
    if (form.sentById !== userId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Only the assigned signatory can send this form for neelan." });
    }
    await assertActorHasSignature(ctx.prisma, userId);
    await ctx.prisma.$transaction(async (tx) => {
      const { count } = await tx.neelanForm.updateMany({
        where: { id: form.id, status: "PENDING_SEND" },
        data: { updatedAt: new Date() },
      });
      if (count === 0) throw changedMeanwhile();
      const problem = neelanPhotoProblem(await missingPhotos(tx, form.items.map((it) => it.assetId)));
      if (problem) throw new TRPCError({ code: "BAD_REQUEST", message: problem });
      await tx.neelanForm.update({ where: { id: form.id }, data: { status: "SENT", sentAt: new Date() } });
      await tx.approvalEvent.create({ data: { kind: "NEELAN_SENT", neelanFormId: form.id, actorId: userId } });
    }, TX_OPTIONS);
    return { status: "SENT" as const };
  }),

  // After the auction or disposal: SENT → COMPLETED, and the form's assets
  // leave the register (isDeleted). Not undone in the app.
  markCompleted: permissionProcedure("neelan:complete")
    .input(neelanCommentSchema)
    .mutation(async ({ ctx, input }) => {
      const form = await findOr404(ctx.prisma, input.num);
      if (form.status !== "SENT") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only a form that has been sent for neelan can be completed." });
      }
      const userId = ctx.session.user.id;
      const now = new Date();
      return step(
        ctx.prisma,
        form.id,
        ["SENT"],
        userId,
        "NEELAN_COMPLETED",
        { status: "COMPLETED", completedAt: now, completedById: userId },
        input.comment || null,
        async (tx) => {
          await tx.asset.updateMany({
            where: { id: { in: form.items.map((it) => it.assetId) } },
            data: { isDeleted: true },
          });
        },
      );
    }),

  // The lot number may only be known after the form is sent, so it can be
  // set at any stage. Changes after sending are on the timeline.
  setLotNumber: permissionProcedure("neelan:update")
    .input(neelanLotNumberSchema)
    .mutation(async ({ ctx, input }) => {
      const form = await findOr404(ctx.prisma, input.num);
      const next = input.lotNumber || null;
      if ((form.lotNumber ?? null) === next) return { lotNumber: next };
      await ctx.prisma.$transaction(async (tx) => {
        await tx.neelanForm.update({ where: { id: form.id }, data: { lotNumber: next } });
        if (form.status !== "DRAFT") {
          await tx.approvalEvent.create({
            data: {
              kind: "NEELAN_LOT_NUMBER_SET",
              neelanFormId: form.id,
              actorId: ctx.session.user.id,
              comment: `${form.lotNumber || "none"} → ${next || "none"}`,
            },
          });
        }
      });
      return { lotNumber: next };
    }),

  // The form plus each in-app signature once given, and the office stamp
  // once it's sent for neelan.
  pdfPayload: permissionProcedure("neelan:read")
    .input(neelanByNumSchema)
    .query(async ({ ctx, input }) => {
      const form = await findOr404(ctx.prisma, input.num);
      const signed = (at: Date | null, staffId: string | null) =>
        at && staffId ? getSignatureDataUrl(ctx.prisma, staffId) : Promise.resolve(null);
      const sent = form.status === "SENT" || form.status === "COMPLETED";
      const [preparedBy, checkedBy, sentBy, stamp] = await Promise.all([
        signed(form.submittedAt, form.preparedById),
        signed(form.checkedAt, form.checkedById),
        signed(form.sentAt, form.sentById),
        sent ? getOfficeStamp(ctx.prisma) : Promise.resolve(null),
      ]);
      return { ...form, signatures: { preparedBy, checkedBy, sentBy }, stamp };
    }),
});
