import { router, permissionProcedure, protectedProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import { assertProcurementSlot, procurementBackLink } from "../lib/procurement";
import {
  createAssetSchema,
  updateAssetSchema,
  getAssetByNumSchema,
  deleteAssetSchema,
  nextItemSchema,
  moveAssetSchema,
} from "../schemas/asset.schema";
import { nextAssetItem } from "../lib/assetNumbers";
import { photosByAsset } from "../lib/asset-photos";
import { assertAllUnchangedSince, assertUnchangedSince } from "../lib/edit-guard";
import { ACTIVE_ASSET, ASSET_PHOTO_FILE_TYPE } from "@/lib/assets";
import { hasAnyPermission } from "@/lib/permissions";
import { deleteFile } from "@/lib/sharepoint";

// The neelan form an asset is on, for the register's highlight.
const neelanOf = { select: { form: { select: { num: true, kind: true, status: true } } } } as const;

// A bulk move of up to MOVE_ASSETS_MAX assets.
const MOVE_TX_OPTIONS = { timeout: 30000 } as const;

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
          locationChanges: {
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              fromLocation: true,
              toLocation: true,
              note: true,
              createdAt: true,
              changedBy: { select: { name: true } },
            },
          },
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

  // Moves one or more assets, all or none: each one's present location becomes
  // its previous one, and each move is logged. Assets already there are left
  // alone; refused if any other changed after the dialog opened.
  move: permissionProcedure("asset:update")
    .input(moveAssetSchema)
    .mutation(async ({ ctx, input }) => {
      const { toLocation } = input;
      const loadedAt = new Map(input.assets.map((a) => [a.assetNum, a.loadedAt]));
      return ctx.prisma.$transaction(async (tx) => {
        const found = await tx.asset.findMany({
          where: { assetNum: { in: [...loadedAt.keys()] }, ...ACTIVE_ASSET },
          select: { id: true, assetNum: true, presentLocation: true },
        });
        const missing = [...loadedAt.keys()].filter((n) => !found.some((f) => f.assetNum === n));
        if (missing.length) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: `${missing.length === 1 ? "Asset" : "Assets"} ${missing.join(", ")} not found, or removed from the register.`,
          });
        }
        const fromOf = (a: { presentLocation: string | null }) => a.presentLocation?.trim() || null;
        const already = found.filter((a) => fromOf(a) === toLocation);
        const moving = found.filter((a) => fromOf(a) !== toLocation);
        if (moving.length === 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              found.length === 1
                ? `Asset ${found[0].assetNum} is already at ${toLocation}.`
                : `All ${found.length} assets are already at ${toLocation}.`,
          });
        }
        await assertAllUnchangedSince(
          tx.asset,
          moving.map((a) => ({ id: a.id, loadedAt: loadedAt.get(a.assetNum)!, what: `asset ${a.assetNum}` })),
          ACTIVE_ASSET,
        );
        // Unchanged since the dialog opened, so the locations read above are
        // current. One update per starting location.
        const byFrom = new Map<string | null, string[]>();
        for (const a of moving) byFrom.set(fromOf(a), [...(byFrom.get(fromOf(a)) ?? []), a.id]);
        for (const [from, ids] of byFrom) {
          await tx.asset.updateMany({
            where: { id: { in: ids } },
            // With no present location on record, the older previous one is kept.
            data: from ? { presentLocation: toLocation, previousLocation: from } : { presentLocation: toLocation },
          });
        }
        await tx.assetLocationChange.createMany({
          data: moving.map((a) => ({
            assetId: a.id,
            fromLocation: fromOf(a),
            toLocation,
            note: input.note || null,
            changedById: ctx.session.user.id,
          })),
        });
        return { moved: moving.map((a) => a.assetNum), already: already.map((a) => a.assetNum), presentLocation: toLocation };
      }, MOVE_TX_OPTIONS);
    }),

  // Locations already in use, suggested when moving an asset.
  locations: permissionProcedure("asset:update").query(async ({ ctx }) => {
    const rows = await ctx.prisma.asset.findMany({
      where: ACTIVE_ASSET,
      select: { presentLocation: true, previousLocation: true },
    });
    const names = new Set<string>();
    for (const r of rows) {
      for (const l of [r.presentLocation, r.previousLocation]) if (l?.trim()) names.add(l.trim());
    }
    return [...names].sort((a, b) => a.localeCompare(b));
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
