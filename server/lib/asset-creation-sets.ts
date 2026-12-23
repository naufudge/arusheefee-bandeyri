import type { PrismaClient } from "@prisma/client";
import { computeComparison, landedLine } from "@/lib/price-eval";
import { MAX_FORMS, nextFormNums } from "@/lib/asset-creation";
import { getAssetCoding } from "./settings";

type Db = PrismaClient;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** What making a procurement's draft sets came to. */
export type SetsFromEvaluation =
  | { created: number; forms: number }
  | { skipped: string };

/**
 * An asset purchase's draft asset creation sets, made from its price
 * evaluation once that is approved and the Bandeyri GSR approval is uploaded:
 * one set per item quoted by the chosen vendor, with one form per piece, each
 * valued at its share of the line (discount off, GST on). Only when the
 * procurement has no sets yet, so it never duplicates what someone made by
 * hand. The asset class, location and signatories are left for the
 * user to fill in (together on the procurement's forms page, or one by one).
 */
export async function createSetsFromEvaluation(db: Db, procurementId: string): Promise<SetsFromEvaluation> {
  const p = await db.procurement.findUnique({
    where: { id: procurementId },
    select: {
      title: true,
      isAsset: true,
      bandeyriGsrApprovedAt: true,
      _count: { select: { assetCreations: true } },
      priceEvaluation: {
        select: {
          evalNum: true,
          status: true,
          selectedVendor: true,
          gstRate: true,
          gstMode: true,
          glAccountId: true,
          vendors: { orderBy: { position: "asc" } },
          items: { orderBy: { position: "asc" }, include: { quotes: true } },
        },
      },
    },
  });
  if (!p) return { skipped: "That procurement no longer exists." };
  if (!p.isAsset) return { skipped: `"${p.title}" isn't an asset purchase.` };
  const pe = p.priceEvaluation;
  if (!pe) return { skipped: `"${p.title}" has no price evaluation.` };
  if (pe.status !== "APPROVED") return { skipped: `Price evaluation ${pe.evalNum} isn't approved yet.` };
  if (!p.bandeyriGsrApprovedAt) return { skipped: `"${p.title}" has no Bandeyri GSR approval uploaded yet.` };
  if (pe.selectedVendor == null) return { skipped: `Price evaluation ${pe.evalNum} has no chosen vendor.` };
  if (p._count.assetCreations > 0) return { skipped: `"${p.title}" already has asset creation forms.` };

  const vendor = pe.vendors.find((v) => v.position === pe.selectedVendor);
  if (!vendor) return { skipped: `Price evaluation ${pe.evalNum} has no chosen vendor.` };

  // Each item's unit prices by vendor position, as computeComparison reads them.
  const positionOf = new Map(pe.vendors.map((v) => [v.id, v.position]));
  const items = pe.items.map((it) => {
    const rates: (number | null)[] = pe.vendors.map(() => null);
    for (const q of it.quotes) {
      const v = positionOf.get(q.vendorId);
      if (v !== undefined) rates[v] = q.rate;
    }
    return { name: it.name, qty: it.qty, rates };
  });
  const comparison = computeComparison(items, pe.vendors, pe.gstRate, pe.gstMode);
  const lines = comparison.vendors[vendor.position]?.lines ?? [];

  // One set per item; a whole number of pieces gets a form each (a set holds
  // at most MAX_FORMS, so a bigger lot is split). A part quantity (2.5 m)
  // can't be split into forms, so it's one form for the lot.
  const sets = items.flatMap((item, i) => {
    const line = lines[i];
    if (line == null) return [];
    const landed = landedLine(line, vendor, pe.gstRate, pe.gstMode);
    const pieces = Number.isInteger(item.qty) && item.qty >= 1 ? item.qty : 1;
    const perPiece = round2(landed / pieces);
    const chunks: number[] = [];
    for (let left = pieces; left > 0; left -= MAX_FORMS) chunks.push(Math.min(left, MAX_FORMS));
    return chunks.map((count) => ({ name: item.name.trim(), count, perPiece }));
  });
  if (sets.length === 0) return { skipped: `The chosen vendor quoted none of ${pe.evalNum}'s items.` };

  const coding = await getAssetCoding(db);
  const year = new Date().getFullYear();
  const total = sets.reduce((n, s) => n + s.count, 0);

  const made = await db.$transaction(
    async (tx) => {
      // Serialise numbering, so two procurements approved at once don't
      // take the same numbers.
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`asset-form-nums:${coding.businessArea}/${year}`}))`;
      // Re-checked under the lock: another request may have just made them.
      if ((await tx.assetCreation.count({ where: { procurementId } })) > 0) return false;

      const used = await tx.assetCreationForm.findMany({
        where: { formNum: { startsWith: `${coding.businessArea}/${year}/` } },
        select: { formNum: true },
      });
      const nums = nextFormNums(coding.businessArea, year, used.map((u) => u.formNum), total);

      let next = 0;
      for (const set of sets) {
        await tx.assetCreation.create({
          data: {
            requestType: "CREATE",
            ...coding,
            description1: set.name,
            // Filled in before sending (sendProblem checks them).
            location: "",
            requestedAssetClass: "",
            // A placeholder until the class is chosen, which sets the real GL.
            glAccountId: pe.glAccountId,
            quantity: 1,
            vendor: vendor.name,
            purchasedNew: true,
            originalValue: set.perPiece,
            procurementId,
            forms: {
              create: Array.from({ length: set.count }, (_, position) => ({
                position,
                formNum: nums[next++],
              })),
            },
          },
        });
      }
      return true;
    },
    { timeout: 30000 },
  );

  return made
    ? { created: sets.length, forms: total }
    : { skipped: `"${p.title}" already has asset creation forms.` };
}

/**
 * Makes the sets if the procurement is ready for them, and returns how many
 * forms that came to. Called after the price evaluation's approval and after
 * the Bandeyri GSR upload, whichever comes last. Never throws: those stand if
 * this fails, and the procurement page can make the forms later.
 */
export async function makeSetsIfReady(db: Db, procurementId: string): Promise<number> {
  try {
    const made = await createSetsFromEvaluation(db, procurementId);
    return "forms" in made ? made.forms : 0;
  } catch (e) {
    console.error("Draft asset creation forms not made:", e instanceof Error ? e.message : e);
    return 0;
  }
}
