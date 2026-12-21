-- AlterTable
ALTER TABLE "recurring_payments" ADD COLUMN     "includesAgreement" BOOLEAN NOT NULL DEFAULT false;

-- Recurring payments that already have an agreement uploaded keep it.
UPDATE "recurring_payments" rp
SET "includesAgreement" = true
WHERE EXISTS (
  SELECT 1 FROM "Attachment" a
  WHERE a."reference_type" = 'recurring_agreement' AND a."reference_id" = rp."id"
);
