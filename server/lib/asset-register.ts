import type { AssetCreation, Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { buildPrefix } from "@/lib/assetNumber";
import { formNumRange, perPiecePrice } from "@/lib/asset-creation";
import { nextAssetItem } from "./assetNumbers";

// Asset register entries made from asset creation forms. A Create set's
// entries are added only once its procurement's PO is received: at the
// receipt, or at the SAP update if the PO was received first. Sets outside a
// procurement are registered by hand.

type RegisterSource = Pick<
  AssetCreation,
  | "acquisitionDate"
  | "acquisitionPrecision"
  | "registerCategory"
  | "registerSubcategory"
  | "registerAssetType"
  | "originalValue"
  | "quantity"
  | "description1"
  | "location"
  | "procurementId"
>;

/**
 * The asset-number prefix the set's register entries are numbered under, or
 * null when its register category doesn't resolve to one. The year is the
 * acquisition year, else this year.
 */
export function registerPrefix(ac: Pick<AssetCreation, "acquisitionDate" | "registerCategory" | "registerSubcategory" | "registerAssetType">) {
  const year = (ac.acquisitionDate ?? new Date()).getUTCFullYear();
  const built = buildPrefix({
    year: String(year),
    category: ac.registerCategory ?? "",
    subcategory: ac.registerSubcategory ?? "",
    assetType: ac.registerAssetType ?? "",
  });
  if (!built.prefix || !built.yy) return null;
  return {
    prefix: built.prefix,
    item: {
      yy: built.yy,
      mainNum: built.path.mainNum!,
      subNum: built.path.subNum!,
      typeNum: built.path.typeNum,
      variantNum: built.path.variantNum ?? null,
      noType: built.leafSubcategory,
    },
  };
}

export const REGISTER_CATEGORY_INCOMPLETE =
  "The asset register category is incomplete, so the register entries can't be numbered. Ask the requester to fix it.";

/** Adds one register entry per piece of each form. Returns how many. */
export async function addRegisterEntries(
  tx: Prisma.TransactionClient,
  ac: RegisterSource,
  forms: { id: string; sapAssetNum: string }[],
  assetClass: string,
): Promise<number> {
  const register = registerPrefix(ac);
  if (!register) throw new TRPCError({ code: "BAD_REQUEST", message: REGISTER_CATEGORY_INCOMPLETE });
  let item = await nextAssetItem(tx, register.item);
  const price = perPiecePrice(ac.originalValue, ac.quantity);
  const { count } = await tx.asset.createMany({
    data: forms.flatMap((f) =>
      Array.from({ length: ac.quantity }, () => ({
        assetNum: `${register.prefix}${item++}`,
        SAPassetNum: f.sapAssetNum,
        assetName: ac.description1,
        classification: assetClass,
        presentLocation: ac.location,
        date: ac.acquisitionDate,
        datePrecision: ac.acquisitionPrecision,
        price,
        condition: "Good",
        category: ac.registerCategory!,
        subcategory: ac.registerSubcategory,
        assetType: ac.registerAssetType,
        procurementId: ac.procurementId,
        assetCreationFormId: f.id,
      })),
    ),
  });
  return count;
}

/**
 * Locks the procurement's row until the transaction ends and says whether its
 * PO is received. Unconditional on purpose: an update that matches nothing
 * takes no lock, and then a receipt at the same moment could miss the set.
 */
export async function lockPoReceived(tx: Prisma.TransactionClient, procurementId: string): Promise<boolean> {
  await tx.procurement.updateMany({ where: { id: procurementId }, data: { updatedAt: new Date() } });
  const p = await tx.procurement.findUnique({ where: { id: procurementId }, select: { poReceivedAt: true } });
  return !!p?.poReceivedAt;
}

/**
 * Registers every completed Create set in the procurement that has no entries
 * yet. Call it only once the PO is received, inside a transaction that holds
 * the procurement's row lock.
 */
export async function registerReceivedSets(tx: Prisma.TransactionClient, procurementId: string): Promise<number> {
  const sets = await tx.assetCreation.findMany({
    where: {
      procurementId,
      requestType: "CREATE",
      status: "COMPLETED",
      forms: { none: { assets: { some: {} } } },
    },
    include: { forms: { orderBy: { position: "asc" } } },
    orderBy: { createdAt: "asc" },
  });
  let added = 0;
  for (const ac of sets) {
    const forms = ac.forms.map((f) => ({ id: f.id, sapAssetNum: f.sapAssetNum ?? "" }));
    const label = formNumRange(ac.forms.map((f) => f.formNum));
    if (forms.some((f) => !f.sapAssetNum) || !ac.assetClass) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: `Asset creation form ${label} is missing its SAP asset numbers, so it can't be registered.`,
      });
    }
    if (!registerPrefix(ac)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `Asset creation form ${label}: ${REGISTER_CATEGORY_INCOMPLETE}` });
    }
    added += await addRegisterEntries(tx, ac, forms, ac.assetClass);
  }
  return added;
}
