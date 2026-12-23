-- How a price evaluation works out GST: once on each vendor's subtotal (as
-- before, so existing evaluations are unchanged) or on each item, added up.

-- CreateEnum
CREATE TYPE "GstMode" AS ENUM ('SUBTOTAL', 'PER_ITEM');

-- AlterTable
ALTER TABLE "price_evaluations" ADD COLUMN "gstMode" "GstMode" NOT NULL DEFAULT 'SUBTOTAL';
