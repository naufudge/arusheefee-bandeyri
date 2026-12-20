-- Salary: one entry per month (its date and local transfer number), with
-- the amount charged to each GL account. No approval workflow; the entries
-- are listed in the PV register export and counted in Analytics.

-- CreateTable
CREATE TABLE "salary_entries" (
    "id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "ltNumber" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salary_entries_pkey" PRIMARY KEY ("id"),
    -- The month is always derived from the date as "YYYY-MM".
    CONSTRAINT "salary_entries_period_check" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);

-- CreateTable
CREATE TABLE "salary_lines" (
    "id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "glAccountId" INTEGER NOT NULL,
    "salaryEntryId" TEXT NOT NULL,

    CONSTRAINT "salary_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "salary_lines_amount_check" CHECK ("amount" > 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "salary_entries_period_key" ON "salary_entries"("period");

-- CreateIndex
CREATE INDEX "salary_entries_date_idx" ON "salary_entries"("date");

-- CreateIndex
CREATE INDEX "salary_lines_glAccountId_idx" ON "salary_lines"("glAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "salary_lines_salaryEntryId_glAccountId_key" ON "salary_lines"("salaryEntryId", "glAccountId");

-- AddForeignKey
ALTER TABLE "salary_entries" ADD CONSTRAINT "salary_entries_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_lines" ADD CONSTRAINT "salary_lines_glAccountId_fkey" FOREIGN KEY ("glAccountId") REFERENCES "gl_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_lines" ADD CONSTRAINT "salary_lines_salaryEntryId_fkey" FOREIGN KEY ("salaryEntryId") REFERENCES "salary_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Give the Administrator role the new permissions (skipping any it already
-- has). Users pick them up after signing out and back in.
UPDATE "roles"
SET "permissions" = "permissions" || ARRAY(
      SELECT p FROM unnest(ARRAY[
        'salary:read',
        'salary:create',
        'salary:update',
        'salary:delete'
      ]::text[]) AS p
      WHERE NOT (p = ANY ("roles"."permissions"))
    ),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'Administrator';
