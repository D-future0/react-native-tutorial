ALTER TABLE "User"
ADD COLUMN "avatarOperationId" TEXT,
ADD COLUMN "avatarOperationHeartbeatAt" TIMESTAMP(3);

ALTER TABLE "User"
ADD CONSTRAINT "User_avatarOperationLease_check"
CHECK (
  ("avatarOperationId" IS NULL) =
  ("avatarOperationHeartbeatAt" IS NULL)
);
