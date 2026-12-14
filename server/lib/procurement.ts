import type { PrismaClient } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { isAssetOnlyStage, type ProcurementDocType } from "@/lib/procurement";

type Db = Pick<PrismaClient, "procurement" | "gSRForm" | "priceEvaluation">;

/**
 * Checks a document can join `procurementId`: the procurement exists, it's
 * an asset purchase if the document is asset-only (asset creation form,
 * asset), and for the one-per-procurement types (GSR, price evaluation) the
 * slot is free. A no-op when no procurement is given.
 *
 * Pass the caller's `permissions` when a document is being created straight
 * into a procurement: adding to one needs `procurement:update`, the same as
 * linking from the procurement page.
 */
export async function assertProcurementSlot(
  db: Db,
  procurementId: string | null | undefined,
  type: ProcurementDocType,
  permissions?: readonly string[] | null,
): Promise<void> {
  if (!procurementId) return;
  if (permissions !== undefined && !(permissions ?? []).includes("procurement:update")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You need permission to edit procurements to add a document to one.",
    });
  }

  const procurement = await db.procurement.findUnique({
    where: { id: procurementId },
    select: {
      title: true,
      isAsset: true,
      gsrForm: { select: { gsrFormNum: true } },
      priceEvaluation: { select: { evalNum: true } },
      capitalExpenditure: { select: { ceaNum: true } },
    },
  });
  if (!procurement) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "That procurement no longer exists.",
    });
  }
  if (isAssetOnlyStage(type) && !procurement.isAsset) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${procurement.title}" isn't an asset purchase. Mark it as one first.`,
    });
  }
  if (type === "gsr" && procurement.gsrForm) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${procurement.title}" already has GSR form ${procurement.gsrForm.gsrFormNum}. Unlink it first.`,
    });
  }
  if (type === "cea" && procurement.capitalExpenditure) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${procurement.title}" already has CEA form ${procurement.capitalExpenditure.ceaNum}. Unlink it first.`,
    });
  }
  if (type === "priceEvaluation" && procurement.priceEvaluation) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${procurement.title}" already has price evaluation ${procurement.priceEvaluation.evalNum}. Unlink it first.`,
    });
  }
}

/**
 * A stock purchase's requisition must be a Purchase for stock GSR, and only
 * a stock purchase takes one. A no-op when no procurement is given.
 */
export async function assertGsrFitsProcurement(
  db: Pick<PrismaClient, "procurement">,
  procurementId: string | null | undefined,
  stockPurpose: string,
): Promise<void> {
  if (!procurementId) return;
  const p = await db.procurement.findUnique({ where: { id: procurementId }, select: { title: true, isStock: true } });
  if (!p) return; // assertProcurementSlot reports a missing procurement
  if (p.isStock && stockPurpose !== "PURCHASE") {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${p.title}" is a purchase for stock: set the GSR's requisition type to Purchase for stock.`,
    });
  }
  if (!p.isStock && stockPurpose === "PURCHASE") {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${p.title}" isn't a purchase for stock. Mark it as one first, or start a procurement from the GSR.`,
    });
  }
}

/** PO numbers are matched exactly, without surrounding spaces. */
export const tidyPoNum = (po: string | null | undefined) => po?.trim() || null;

/**
 * A PV with a PO number belongs to the procurement holding that PO number.
 * Returns the procurement the PV goes in: the PO's, else `current`. Refuses
 * a PV whose PO number and procurement disagree, rather than moving it.
 *
 * Joining by PO number needs no procurement permission: the procurement's
 * own editors set the PO number, and the PV only carries it.
 */
export async function pvProcurementId(
  db: Pick<PrismaClient, "procurement">,
  poNum: string | null | undefined,
  current: string | null | undefined,
): Promise<string | null> {
  const po = tidyPoNum(poNum);
  if (!po) return current ?? null;
  const owner = await db.procurement.findUnique({ where: { poNum: po }, select: { id: true, title: true } });
  if (owner && (!current || current === owner.id)) return owner.id;

  const cur = current
    ? await db.procurement.findUnique({ where: { id: current }, select: { title: true, poNum: true } })
    : null;
  if (owner) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `PO ${po} belongs to procurement "${owner.title}", not "${cur?.title ?? "this one"}". Check the PV's PO number.`,
    });
  }
  if (cur?.poNum) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `Procurement "${cur.title}" is for PO ${cur.poNum}, but the PV's PO number is ${po}. Check the PV's PO number.`,
    });
  }
  return current ?? null;
}

/** Shown on a document's own page, linking back to its procurement. */
export const procurementBackLink = {
  select: { id: true, title: true },
} as const;
