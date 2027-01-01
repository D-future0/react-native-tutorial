ALTER TABLE "OrderIdempotency"
ADD COLUMN "correlationId" TEXT,
ADD COLUMN "originRequestId" TEXT;

ALTER TABLE "NotificationOutbox"
ADD COLUMN "correlationId" TEXT,
ADD COLUMN "originRequestId" TEXT;
