CREATE TABLE "AvatarAssetCleanup" (
    "publicId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,

    CONSTRAINT "AvatarAssetCleanup_pkey" PRIMARY KEY ("publicId")
);

CREATE INDEX "AvatarAssetCleanup_nextAttemptAt_idx"
ON "AvatarAssetCleanup"("nextAttemptAt");

CREATE INDEX "AvatarAssetCleanup_userId_idx"
ON "AvatarAssetCleanup"("userId");

CREATE INDEX "User_avatarPublicId_idx"
ON "User"("avatarPublicId");
