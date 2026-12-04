CREATE TYPE "NotificationOutboxStatus" AS ENUM ('pending', 'processed', 'failed');
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('pending', 'ticketed', 'delivered', 'failed', 'skipped');

CREATE TABLE "NotificationOutbox" (
    "id" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "NotificationOutboxStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NotificationOutbox_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NotificationDelivery" (
    "id" TEXT NOT NULL,
    "notificationOutboxId" TEXT NOT NULL,
    "devicePushTokenId" TEXT,
    "expoPushToken" TEXT NOT NULL,
    "ticketId" TEXT,
    "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'pending',
    "sendAttempts" INTEGER NOT NULL DEFAULT 0,
    "receiptAttempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NotificationOutbox_eventKey_key"
ON "NotificationOutbox"("eventKey");
CREATE INDEX "NotificationOutbox_status_nextAttemptAt_lockedUntil_idx"
ON "NotificationOutbox"("status", "nextAttemptAt", "lockedUntil");
CREATE INDEX "NotificationOutbox_userId_createdAt_idx"
ON "NotificationOutbox"("userId", "createdAt");

CREATE UNIQUE INDEX "NotificationDelivery_ticketId_key"
ON "NotificationDelivery"("ticketId");
CREATE UNIQUE INDEX "NotificationDelivery_notificationOutboxId_devicePushTokenId_key"
ON "NotificationDelivery"("notificationOutboxId", "devicePushTokenId");
CREATE INDEX "NotificationDelivery_status_nextAttemptAt_lockedUntil_idx"
ON "NotificationDelivery"("status", "nextAttemptAt", "lockedUntil");
CREATE INDEX "NotificationDelivery_notificationOutboxId_idx"
ON "NotificationDelivery"("notificationOutboxId");

ALTER TABLE "NotificationOutbox"
ADD CONSTRAINT "NotificationOutbox_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NotificationDelivery"
ADD CONSTRAINT "NotificationDelivery_notificationOutboxId_fkey"
FOREIGN KEY ("notificationOutboxId") REFERENCES "NotificationOutbox"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NotificationDelivery"
ADD CONSTRAINT "NotificationDelivery_devicePushTokenId_fkey"
FOREIGN KEY ("devicePushTokenId") REFERENCES "DevicePushToken"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
