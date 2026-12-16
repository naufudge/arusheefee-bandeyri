-- Recurring payments: a payment repeating monthly or yearly, with one
-- period payment per month (or year) going through its stages. A PV can pay
-- one period; PO numbers stay unique across procurements and periods (app
-- code, server/lib/po-number.ts).

-- CreateEnum
CREATE TYPE "BillingFrequency" AS ENUM ('MONTHLY', 'ANNUAL');

-- AlterEnum
ALTER TYPE "ApprovalEventKind" ADD VALUE 'PAYMENT_REQUESTED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'PAYMENT_REQUEST_WITHDRAWN';

-- AlterTable
ALTER TABLE "approval_events" ADD COLUMN     "recurringPaymentPeriodId" TEXT;

-- AlterTable
ALTER TABLE "pvs" ADD COLUMN     "recurringPaymentPeriodId" TEXT;

-- CreateTable
CREATE TABLE "recurring_payments" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "frequency" "BillingFrequency" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "invoiceRequired" BOOLEAN NOT NULL DEFAULT false,
    "memoRequired" BOOLEAN NOT NULL DEFAULT false,
    "poRequired" BOOLEAN NOT NULL DEFAULT false,
    "agreementEndsOn" DATE,
    "pvTemplateId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recurring_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_payment_periods" (
    "id" TEXT NOT NULL,
    "recurringPaymentId" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "invoiceRequired" BOOLEAN NOT NULL,
    "memoRequired" BOOLEAN NOT NULL,
    "poRequired" BOOLEAN NOT NULL,
    "poNum" TEXT,
    "poReceivedAt" TIMESTAMP(3),
    "poReceivingDocNum" TEXT,
    "paymentRequestedAt" TIMESTAMP(3),
    "paymentRequestClosedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recurring_payment_periods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recurring_payments_name_key" ON "recurring_payments"("name");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_payment_periods_poNum_key" ON "recurring_payment_periods"("poNum");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_payment_periods_recurringPaymentId_periodStart_key" ON "recurring_payment_periods"("recurringPaymentId", "periodStart");

-- CreateIndex
CREATE INDEX "approval_events_recurringPaymentPeriodId_createdAt_idx" ON "approval_events"("recurringPaymentPeriodId", "createdAt");

-- CreateIndex
CREATE INDEX "pvs_recurringPaymentPeriodId_idx" ON "pvs"("recurringPaymentPeriodId");

-- AddForeignKey
ALTER TABLE "pvs" ADD CONSTRAINT "pvs_recurringPaymentPeriodId_fkey" FOREIGN KEY ("recurringPaymentPeriodId") REFERENCES "recurring_payment_periods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_payments" ADD CONSTRAINT "recurring_payments_pvTemplateId_fkey" FOREIGN KEY ("pvTemplateId") REFERENCES "pv_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_payments" ADD CONSTRAINT "recurring_payments_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_payment_periods" ADD CONSTRAINT "recurring_payment_periods_recurringPaymentId_fkey" FOREIGN KEY ("recurringPaymentId") REFERENCES "recurring_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_payment_periods" ADD CONSTRAINT "recurring_payment_periods_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_events" ADD CONSTRAINT "approval_events_recurringPaymentPeriodId_fkey" FOREIGN KEY ("recurringPaymentPeriodId") REFERENCES "recurring_payment_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A PV pays a procurement or a recurring payment period, not both.
ALTER TABLE "pvs" ADD CONSTRAINT "pvs_one_parent_check"
  CHECK ("procurementId" IS NULL OR "recurringPaymentPeriodId" IS NULL);

-- Periods start on the 1st.
ALTER TABLE "recurring_payment_periods" ADD CONSTRAINT "recurring_payment_periods_start_check"
  CHECK (EXTRACT(DAY FROM "periodStart") = 1);

-- A receipt needs its PO and document number; a closed request was raised.
ALTER TABLE "recurring_payment_periods" ADD CONSTRAINT "recurring_payment_periods_receipt_check"
  CHECK ("poReceivedAt" IS NULL OR ("poNum" IS NOT NULL AND "poReceivingDocNum" IS NOT NULL AND "paymentRequestedAt" IS NOT NULL));
ALTER TABLE "recurring_payment_periods" ADD CONSTRAINT "recurring_payment_periods_closed_check"
  CHECK ("paymentRequestClosedAt" IS NULL OR "paymentRequestedAt" IS NOT NULL);

-- Give the Administrator role the new permissions (skipping any it already
-- has). Users pick them up after signing out and back in.
UPDATE "roles"
SET "permissions" = "permissions" || ARRAY(
      SELECT p FROM unnest(ARRAY[
        'recurringpayment:read',
        'recurringpayment:create',
        'recurringpayment:update',
        'recurringpayment:delete',
        'recurringpayment:purchase_order',
        'recurringpayment:receive'
      ]::text[]) AS p
      WHERE NOT (p = ANY ("roles"."permissions"))
    ),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'Administrator';
