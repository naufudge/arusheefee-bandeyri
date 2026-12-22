import type { PrismaClient, Prisma } from "@prisma/client";
import { ASSET_PHOTO_FILE_TYPE } from "@/lib/assets";

type Db = Pick<PrismaClient, "attachment"> | Prisma.TransactionClient;

export interface AssetPhoto {
  id: number;
  name: string;
}

/** Each asset's photos, oldest first, in one query. */
export async function photosByAsset(db: Db, assetIds: string[]): Promise<Map<string, AssetPhoto[]>> {
  const map = new Map<string, AssetPhoto[]>();
  if (assetIds.length === 0) return map;
  const rows = await db.attachment.findMany({
    where: { reference_type: ASSET_PHOTO_FILE_TYPE, reference_id: { in: assetIds } },
    select: { id: true, reference_id: true, originalName: true, description: true },
    orderBy: { id: "asc" },
  });
  for (const r of rows) {
    const list = map.get(r.reference_id) ?? [];
    list.push({ id: r.id, name: r.originalName || r.description || `Photo ${r.id}` });
    map.set(r.reference_id, list);
  }
  return map;
}
