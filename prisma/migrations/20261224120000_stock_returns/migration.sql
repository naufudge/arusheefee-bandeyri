-- AlterEnum
ALTER TYPE "StockMovementKind" ADD VALUE 'RETURN';

-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "returnedById" TEXT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_returnedById_fkey" FOREIGN KEY ("returnedById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Give the Administrator role the new permission (skipping it if it's already
-- there). Users pick it up after signing out and back in.
UPDATE "roles"
SET "permissions" = "permissions" || ARRAY(
      SELECT p FROM unnest(ARRAY['stock:return']::text[]) AS p
      WHERE NOT (p = ANY ("roles"."permissions"))
    ),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'Administrator';
