-- AlterEnum
ALTER TYPE "ApprovalEventKind" ADD VALUE 'PO_NUMBER_CHANGED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'PO_RECEIVED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'PO_RECEIPT_UNDONE';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'PAYMENT_REQUEST_CLOSED';

-- AlterEnum
ALTER TYPE "StockMovementKind" ADD VALUE 'RECEIPT_REVERSED';

-- AlterTable
ALTER TABLE "approval_events" ADD COLUMN     "procurementId" TEXT;

-- AlterTable
ALTER TABLE "procurements" ADD COLUMN     "paymentRequestClosedAt" TIMESTAMP(3),
ADD COLUMN     "poReceivedAt" TIMESTAMP(3),
ADD COLUMN     "poReceivingDocNum" TEXT;

-- CreateIndex
CREATE INDEX "Attachment_reference_type_reference_id_idx" ON "Attachment"("reference_type", "reference_id");

-- CreateIndex
CREATE INDEX "approval_events_procurementId_createdAt_idx" ON "approval_events"("procurementId", "createdAt");

-- AddForeignKey
ALTER TABLE "approval_events" ADD CONSTRAINT "approval_events_procurementId_fkey" FOREIGN KEY ("procurementId") REFERENCES "procurements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A received PO has its number and receiving document number.
ALTER TABLE "procurements" ADD CONSTRAINT "procurements_po_received_check"
  CHECK ("poReceivedAt" IS NULL OR ("poNum" IS NOT NULL AND "poReceivingDocNum" IS NOT NULL));

-- Only a received PO has a payment request to close.
ALTER TABLE "procurements" ADD CONSTRAINT "procurements_payment_request_check"
  CHECK ("paymentRequestClosedAt" IS NULL OR "poReceivedAt" IS NOT NULL);

-- Receiving a purchase order replaces receiving stock: roles that could
-- receive stock can now receive purchase orders.
UPDATE "roles"
SET "permissions" = array_remove("permissions", 'stock:receive')
      || CASE WHEN 'procurement:receive' = ANY ("permissions") THEN ARRAY[]::text[]
              ELSE ARRAY['procurement:receive'] END,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE 'stock:receive' = ANY ("permissions");

-- Give the Administrator role the new permissions (skipping any it already
-- has). Users pick them up after signing out and back in.
UPDATE "roles"
SET "permissions" = "permissions" || ARRAY(
      SELECT p FROM unnest(ARRAY[
        'procurement:purchase_order', 'procurement:receive'
      ]::text[]) AS p
      WHERE NOT (p = ANY ("roles"."permissions"))
    ),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'Administrator';
