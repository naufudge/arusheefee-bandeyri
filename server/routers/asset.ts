import { router, permissionProcedure, protectedProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import { assertProcurementSlot, procurementBackLink } from "../lib/procurement";
import {
  createAssetSchema,
  updateAssetSchema,
  getAssetByNumSchema,
  deleteAssetSchema,
  nextItemSchema,
} from "../schemas/asset.schema";
import { nextAssetItem } from "../lib/assetNumbers";
import { photosByAsset } from "../lib/asset-photos";
import { assertUnchangedSince } from "../lib/edit-guard";
import { ACTIVE_ASSET, ASSET_PHOTO_FILE_TYPE } from "@/lib/assets";
import { hasAnyPermission } from "@/lib/permissions";
import { deleteFile } from "@/lib/sharepoint";

// The neelan form an asset is on, for the register's highlight.
const neelanOf = { select: { form: { select: { num: true, kind: true, status: true } } } } as const;

export const assetRouter = router({
  // Every asset still in the register (filtered client-side on the register,
  // like pv-register), with its first photo and any neelan form.
  list: permissionProcedure("asset:read").query(async ({ ctx }) => {
    const assets = await ctx.prisma.asset.findMany({
      where: ACTIVE_ASSET,
      orderBy: { createdAt: "desc" },
      include: { neelanItem: neelanOf },
    });
    const photos = await photosByAsset(
      ctx.prisma,
      assets.map((a) => a.id),
    );
    return assets.map(({ neelanItem, ...a }) => ({
      ...a,
      neelan: neelanItem?.form ?? null,
      photoId: photos.get(a.id)?.[0]?.id ?? null,
    }));
  }),

  // Assets for the neelan form's picker. Its authors need them without the
  // asset register itself.
  options: protectedProcedure.query(async ({ ctx }) => {
    if (!hasAnyPermission(ctx.session, ["asset:read", "neelan:create", "neelan:update"])) {
      throw new TRPCError({ code: "FORBIDDEN", message: "You don't have access to the asset list." });
    }
    const assets = await ctx.prisma.asset.findMany({
      where: ACTIVE_ASSET,
      orderBy: { assetNum: "asc" },
      select: {
        id: true,
        assetNum: true,
        assetName: true,
        SAPassetNum: true,
        classification: true,
        price: true,
        date: true,
        datePrecision: true,
        presentLocation: true,
        neelanItem: { select: { form: { select: { num: true } } } },
      },
    });
    const counts = await ctx.prisma.attachment.groupBy({
      by: ["reference_id"],
      where: { reference_type: ASSET_PHOTO_FILE_TYPE, reference_id: { in: assets.map((a) => a.id) } },
      _count: { _all: true },
    });
    const photoCount = new Map(counts.map((c) => [c.reference_id, c._count._all]));
    return assets.map(({ neelanItem, ...a }) => ({
      ...a,
      neelanNum: neelanItem?.form.num ?? null,
      photoCount: photoCount.get(a.id) ?? 0,
    }));
  }),

  // Suggest the next running item number for a number prefix. Narrows by
  // agency+year, then matches the category/subcategory/type segments
  // numerically (ignoring legacy zero-padding) and returns max + 1.
  nextItem: permissionProcedure("asset:create")
    .input(nextItemSchema)
    .query(async ({ ctx, input }) => {
      return { nextItem: await nextAssetItem(ctx.prisma, input) };
    }),

  // Single asset by its slug/number. A disposed asset is gone from the register.
  getByNum: permissionProcedure("asset:read")
    .input(getAssetByNumSchema)
    .query(async ({ ctx, input }) => {
      const asset = await ctx.prisma.asset.findUnique({
        where: { assetNum: input.assetNum },
        include: {
          procurement: procurementBackLink,
          // The asset creation form it was registered from, if any.
          assetCreationForm: { select: { formNum: true } },
          neelanItem: neelanOf,
        },
      });
      if (!asset) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Asset ${input.assetNum} not found`,
        });
      }
      if (asset.isDeleted) {
        const form = asset.neelanItem?.form.num;
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Asset ${input.assetNum} was removed from the register${form ? ` when neelan form ${form} was completed` : ""}.`,
        });
      }
      const photos = await photosByAsset(ctx.prisma, [asset.id]);
      const { neelanItem, ...rest } = asset;
      return { ...rest, neelan: neelanItem?.form ?? null, photos: photos.get(asset.id) ?? [] };
    }),

  create: permissionProcedure("asset:create")
    .input(createAssetSchema)
    .mutation(async ({ ctx, input }) => {
      // Disposed assets count too: numbers are never reused.
      const existing = await ctx.prisma.asset.findUnique({
        where: { assetNum: input.assetNum },
      });
      if (existing) {
        throw new TRPCError({
          code: "CONFLICT",
          message: existing.isDeleted
            ? `Asset ${input.assetNum} was used by an asset removed from the register. Use another number.`
            : `Asset ${input.assetNum} already exists`,
        });
      }
      const { procurementId, ...data } = input;
      await assertProcurementSlot(ctx.prisma, procurementId, "asset", ctx.session.permissions);
      return ctx.prisma.asset.create({
        data: { ...data, procurementId: procurementId ?? null },
      });
    }),

  // Update by assetNum (the slug is immutable). Refused once disposed, and
  // when someone saved the asset after this form opened.
  update: permissionProcedure("asset:update")
    .input(updateAssetSchema)
    .mutation(async ({ ctx, input }) => {
      const { assetNum, loadedAt, ...data } = input;
      return ctx.prisma.$transaction(async (tx) => {
        const exists = await tx.asset.findFirst({ where: { assetNum, ...ACTIVE_ASSET }, select: { id: true } });
        if (!exists) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: `Asset ${assetNum} not found, or it has been removed from the register.`,
          });
        }
        await assertUnchangedSince(tx.asset, { id: exists.id, ...ACTIVE_ASSET }, loadedAt, "asset");
        return tx.asset.update({ where: { id: exists.id }, data });
      });
    }),

  // Not while it's on a neelan form (that form keeps it) or once disposed.
  // Its photos go with it; their SharePoint files after commit.
  delete: permissionProcedure("asset:delete")
    .input(deleteAssetSchema)
    .mutation(async ({ ctx, input }) => {
      const existing = await ctx.prisma.asset.findUnique({
        where: { assetNum: input.assetNum },
        include: { neelanItem: neelanOf },
      });
      if (!existing || existing.isDeleted) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Asset ${input.assetNum} not found`,
        });
      }
      if (existing.neelanItem) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `Asset ${input.assetNum} is on neelan form ${existing.neelanItem.form.num}. Remove it from that form first.`,
        });
      }
      const fileWhere = { reference_type: ASSET_PHOTO_FILE_TYPE, reference_id: existing.id };
      const files = await ctx.prisma.$transaction(async (tx) => {
        const rows = await tx.attachment.findMany({ where: fileWhere, select: { sharepointFileName: true } });
        await tx.attachment.deleteMany({ where: fileWhere });
        await tx.asset.delete({ where: { id: existing.id } });
        return rows;
      });
      await Promise.allSettled(
        files.flatMap((f) => (f.sharepointFileName ? [deleteFile(f.sharepointFileName)] : [])),
      );
      return { success: true };
    }),
});
