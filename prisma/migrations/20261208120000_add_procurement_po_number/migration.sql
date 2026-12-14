-- PO numbers are matched exactly, so drop stray spaces from existing PVs.
UPDATE "pvs" SET "poNum" = NULLIF(btrim("poNum"), '')
WHERE "poNum" IS DISTINCT FROM NULLIF(btrim("poNum"), '');

-- AlterTable
ALTER TABLE "procurements" ADD COLUMN     "poNum" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "procurements_poNum_key" ON "procurements"("poNum");

-- CreateIndex
CREATE INDEX "pvs_poNum_idx" ON "pvs"("poNum");
