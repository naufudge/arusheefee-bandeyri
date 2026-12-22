-- Neelan / disposal forms (MoF NL01), asset soft delete, parent ministry setting.


-- CreateEnum
CREATE TYPE "NeelanKind" AS ENUM ('NEELAN', 'DISPOSAL');

-- CreateEnum
CREATE TYPE "NeelanStatus" AS ENUM ('DRAFT', 'PENDING_CHECK', 'PENDING_FE', 'PENDING_SEND', 'SENT', 'COMPLETED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ApprovalEventKind" ADD VALUE 'NEELAN_SENT_FOR_CHECK';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'NEELAN_CALLED_BACK';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'NEELAN_CHECKED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'NEELAN_FE_APPROVED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'NEELAN_FE_COPY_REMOVED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'NEELAN_RETURNED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'NEELAN_REJECTED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'NEELAN_SENT';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'NEELAN_COMPLETED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'NEELAN_LOT_NUMBER_SET';

-- AlterTable
ALTER TABLE "approval_events" ADD COLUMN     "neelanFormId" TEXT;

-- AlterTable
ALTER TABLE "assets" ADD COLUMN     "isDeleted" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "neelan_forms" (
    "id" TEXT NOT NULL,
    "num" TEXT NOT NULL,
    "kind" "NeelanKind" NOT NULL,
    "lotNumber" TEXT,
    "status" "NeelanStatus" NOT NULL DEFAULT 'DRAFT',
    "ministryDv" TEXT NOT NULL DEFAULT '',
    "businessArea" TEXT NOT NULL DEFAULT '',
    "feNameEn" TEXT,
    "feNameDv" TEXT,
    "feDesignationEn" TEXT,
    "feDesignationDv" TEXT,
    "createdById" TEXT NOT NULL,
    "preparedById" TEXT NOT NULL,
    "checkedById" TEXT,
    "sentById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),
    "feApprovedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectedById" TEXT,
    "rejectionComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "neelan_forms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "neelan_items" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "nameDv" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "inventoryNo" TEXT NOT NULL,
    "sapNo" TEXT NOT NULL,
    "assetCode" TEXT NOT NULL,
    "value" DOUBLE PRECISION,
    "usageDv" TEXT NOT NULL,

    CONSTRAINT "neelan_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "neelan_forms_num_key" ON "neelan_forms"("num");

-- CreateIndex
CREATE INDEX "neelan_forms_status_idx" ON "neelan_forms"("status");

-- CreateIndex
CREATE UNIQUE INDEX "neelan_items_assetId_key" ON "neelan_items"("assetId");

-- CreateIndex
CREATE INDEX "neelan_items_formId_idx" ON "neelan_items"("formId");

-- CreateIndex
CREATE INDEX "approval_events_neelanFormId_createdAt_idx" ON "approval_events"("neelanFormId", "createdAt");

-- CreateIndex
CREATE INDEX "assets_isDeleted_idx" ON "assets"("isDeleted");

-- AddForeignKey
ALTER TABLE "neelan_forms" ADD CONSTRAINT "neelan_forms_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neelan_forms" ADD CONSTRAINT "neelan_forms_preparedById_fkey" FOREIGN KEY ("preparedById") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neelan_forms" ADD CONSTRAINT "neelan_forms_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neelan_forms" ADD CONSTRAINT "neelan_forms_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neelan_forms" ADD CONSTRAINT "neelan_forms_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neelan_forms" ADD CONSTRAINT "neelan_forms_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neelan_items" ADD CONSTRAINT "neelan_items_formId_fkey" FOREIGN KEY ("formId") REFERENCES "neelan_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neelan_items" ADD CONSTRAINT "neelan_items_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_events" ADD CONSTRAINT "approval_events_neelanFormId_fkey" FOREIGN KEY ("neelanFormId") REFERENCES "neelan_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Parent ministry for form headings (Settings -> General).
INSERT INTO "app_settings" ("key", "value", "updatedAt") VALUES
  ('parent_ministry_en', '', CURRENT_TIMESTAMP),
  ('parent_ministry_dv', '', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Give the Administrator role the new permissions (skipping any it already
-- has). Users pick them up after signing out and back in.
UPDATE "roles"
SET "permissions" = "permissions" || ARRAY(
      SELECT p FROM unnest(ARRAY[
        'neelan:read', 'neelan:create', 'neelan:update', 'neelan:delete', 'neelan:complete'
      ]::text[]) AS p
      WHERE NOT (p = ANY ("roles"."permissions"))
    ),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'Administrator';
