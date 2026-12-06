-- CreateEnum
CREATE TYPE "StockMovementKind" AS ENUM ('STOCK_COUNT', 'RECEIPT', 'ISSUE', 'ISSUE_REVERSED', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "GsrStockPurpose" AS ENUM ('NONE', 'ISSUE', 'PURCHASE');

-- AlterTable
ALTER TABLE "gsr_forms" ADD COLUMN     "stockPurpose" "GsrStockPurpose" NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "gsr_items" ADD COLUMN     "stockItemId" TEXT;

-- AlterTable
ALTER TABLE "procurements" ADD COLUMN     "isStock" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "stock_items" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "reorderLevel" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" TEXT NOT NULL,
    "stockItemId" TEXT NOT NULL,
    "kind" "StockMovementKind" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "gsrFormId" TEXT,
    "procurementId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_items_nameKey_key" ON "stock_items"("nameKey");

-- CreateIndex
CREATE INDEX "stock_movements_stockItemId_date_idx" ON "stock_movements"("stockItemId", "date");

-- CreateIndex
CREATE INDEX "stock_movements_gsrFormId_idx" ON "stock_movements"("gsrFormId");

-- CreateIndex
CREATE INDEX "stock_movements_procurementId_idx" ON "stock_movements"("procurementId");

-- CreateIndex
CREATE INDEX "gsr_items_stockItemId_idx" ON "gsr_items"("stockItemId");

-- AddForeignKey
ALTER TABLE "gsr_items" ADD CONSTRAINT "gsr_items_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_gsrFormId_fkey" FOREIGN KEY ("gsrFormId") REFERENCES "gsr_forms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_procurementId_fkey" FOREIGN KEY ("procurementId") REFERENCES "procurements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- On-hand quantities never go below zero (issues check first; this is the backstop).
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_quantity_check" CHECK ("quantity" >= 0);

-- A procurement is an asset purchase or a stock purchase, not both.
ALTER TABLE "procurements" ADD CONSTRAINT "procurements_asset_or_stock_check" CHECK (NOT ("isAsset" AND "isStock"));

-- Give the Administrator role the new permissions (skipping any it already
-- has). Users pick them up after signing out and back in.
UPDATE "roles"
SET "permissions" = "permissions" || ARRAY(
      SELECT p FROM unnest(ARRAY[
        'stock:read', 'stock:create', 'stock:update', 'stock:delete',
        'stock:import', 'stock:export', 'stock:receive'
      ]::text[]) AS p
      WHERE NOT (p = ANY ("roles"."permissions"))
    ),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'Administrator';
