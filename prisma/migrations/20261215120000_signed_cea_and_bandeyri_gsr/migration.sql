-- A CEA is completed once its final copy, signed on paper by the Financial
-- Executive, is uploaded. A procurement records the Finance Ministry's
-- Bandeyri GSR approval while its document is uploaded.

-- AlterEnum
ALTER TYPE "ApprovalEventKind" ADD VALUE 'CEA_COMPLETED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'CEA_SIGNED_COPY_REMOVED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'BANDEYRI_GSR_APPROVED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'BANDEYRI_GSR_REMOVED';

-- AlterEnum
ALTER TYPE "CeaStatus" ADD VALUE 'COMPLETED';

-- AlterTable
ALTER TABLE "capital_expenditures" ADD COLUMN     "completedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "procurements" ADD COLUMN     "bandeyriGsrApprovedAt" TIMESTAMP(3);

-- Give the Administrator role the new permission (skipping it if it's
-- already there). Users pick it up after signing out and back in.
UPDATE "roles"
SET "permissions" = "permissions" || ARRAY(
      SELECT p FROM unnest(ARRAY[
        'procurement:bandeyri_gsr'
      ]::text[]) AS p
      WHERE NOT (p = ANY ("roles"."permissions"))
    ),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'Administrator';
