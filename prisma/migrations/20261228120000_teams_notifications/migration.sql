-- CreateTable
CREATE TABLE "teams_notifications" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "teams_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams_recipients" (
    "staffId" TEXT NOT NULL,
    "conversationId" TEXT,
    "error" TEXT,
    "failedAt" TIMESTAMP(3),

    CONSTRAINT "teams_recipients_pkey" PRIMARY KEY ("staffId")
);

-- CreateIndex
CREATE UNIQUE INDEX "teams_notifications_staffId_itemKey_key" ON "teams_notifications"("staffId", "itemKey");

-- AddForeignKey
ALTER TABLE "teams_notifications" ADD CONSTRAINT "teams_notifications_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams_recipients" ADD CONSTRAINT "teams_recipients_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

