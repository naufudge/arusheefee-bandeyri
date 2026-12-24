-- CreateTable
CREATE TABLE "asset_location_changes" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "fromLocation" TEXT,
    "toLocation" TEXT NOT NULL,
    "note" TEXT,
    "changedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_location_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asset_location_changes_assetId_createdAt_idx" ON "asset_location_changes"("assetId", "createdAt");

-- AddForeignKey
ALTER TABLE "asset_location_changes" ADD CONSTRAINT "asset_location_changes_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_location_changes" ADD CONSTRAINT "asset_location_changes_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

