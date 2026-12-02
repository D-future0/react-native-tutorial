CREATE TABLE "OrderIdempotency" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "orderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderIdempotency_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrderIdempotency_userId_key_key"
ON "OrderIdempotency"("userId", "key");

CREATE UNIQUE INDEX "OrderIdempotency_orderId_key"
ON "OrderIdempotency"("orderId");

CREATE INDEX "OrderIdempotency_createdAt_idx"
ON "OrderIdempotency"("createdAt");

ALTER TABLE "OrderIdempotency"
ADD CONSTRAINT "OrderIdempotency_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
