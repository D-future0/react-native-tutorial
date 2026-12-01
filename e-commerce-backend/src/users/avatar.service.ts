import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { v2 as cloudinary } from 'cloudinary';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { UploadApiResponse } from 'cloudinary';
import { PrismaService } from '../prisma/prisma.service.js';

const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const CLEANUP_INTERVAL_MS = 60_000;
const CLEANUP_BATCH_SIZE = 25;
const AVATAR_OPERATION_LEASE_MS = 10 * 60_000;
const AVATAR_OPERATION_HEARTBEAT_MS = 60_000;

export interface AvatarUploadResponse {
  url: string;
  publicId: string;
}

export interface AvatarUploadFile {
  buffer: Buffer;
  size: number;
  mimetype: string;
}

@Injectable()
export class AvatarService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AvatarService.name);
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;
  private cleanupRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    this.cleanupTimer = setInterval(() => {
      void this.retryPendingCleanup();
    }, CLEANUP_INTERVAL_MS);
    void this.retryPendingCleanup();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  async uploadProfileImage(
    userId: string,
    file: AvatarUploadFile | undefined,
  ): Promise<AvatarUploadResponse> {
    this.validateImage(file);
    const storage = this.getCloudinary();
    const contentHash = createHash('sha256').update(file.buffer).digest('hex');
    const publicId = `profile-avatars/${userId}/${contentHash}`;
    const operationId = randomUUID();
    const previousPublicId = await this.claimAvatarOperation(
      userId,
      operationId,
    );
    const heartbeat = this.startAvatarOperationHeartbeat(
      userId,
      operationId,
    );
    let uploaded: UploadApiResponse;
    try {
      uploaded = await this.uploadToCloudinary(
        storage,
        file.buffer,
        publicId,
      );
    } catch (error) {
      clearInterval(heartbeat);
      await this.failAvatarUpload(userId, operationId, publicId, error);
      throw error;
    } finally {
      clearInterval(heartbeat);
    }

    let committed = false;
    try {
      committed = await this.prisma.$transaction(async (transaction) => {
        await this.lockAvatarUpdates(transaction, userId);
        const user = await transaction.user.findUnique({
          where: { id: userId },
          select: { avatarOperationId: true },
        });
        if (!user) {
          await this.enqueueCleanup(transaction, userId, uploaded.public_id);
          return false;
        }
        if (user.avatarOperationId !== operationId) {
          await this.enqueueCleanup(transaction, userId, uploaded.public_id);
          return false;
        }

        const updated = await transaction.user.updateMany({
          where: { id: userId, avatarOperationId: operationId },
          data: {
            avatarUrl: uploaded.secure_url,
            avatarPublicId: uploaded.public_id,
            avatarOperationId: null,
            avatarOperationHeartbeatAt: null,
          },
        });
        if (updated.count !== 1) {
          await this.enqueueCleanup(transaction, userId, uploaded.public_id);
          return false;
        }

        if (previousPublicId && previousPublicId !== uploaded.public_id) {
          await this.enqueueCleanup(transaction, userId, previousPublicId);
        }
        await transaction.avatarAssetCleanup.deleteMany({
          where: { publicId: uploaded.public_id },
        });
        return true;
      });
    } catch (error) {
      await this.failAvatarUpload(userId, operationId, uploaded.public_id, error);
      throw error;
    }

    if (!committed) {
      throw new ConflictException(
        'The profile photo operation was superseded. Please try again.',
      );
    }

    if (previousPublicId && previousPublicId !== uploaded.public_id) {
      await this.processCleanupSafely(userId, previousPublicId);
    }
    return { url: uploaded.secure_url, publicId: uploaded.public_id };
  }

  async deleteProfileImage(
    userId: string,
  ): Promise<{ deleted: boolean }> {
    const operationId = randomUUID();
    const previousPublicId = await this.prisma.$transaction(
      async (transaction) => {
        await this.lockAvatarUpdates(transaction, userId);
        const user = await transaction.user.findUnique({
          where: { id: userId },
          select: {
            avatarPublicId: true,
            avatarOperationId: true,
            avatarOperationHeartbeatAt: true,
          },
        });
        if (!user) {
          throw new NotFoundException('User account was not found.');
        }
        this.assertAvatarOperationAvailable(user);

        const cleared = await transaction.user.updateMany({
          where: {
            id: userId,
            avatarPublicId: user.avatarPublicId,
            avatarOperationId: user.avatarOperationId,
            avatarOperationHeartbeatAt: user.avatarOperationHeartbeatAt,
          },
          data: {
            avatarUrl: null,
            avatarPublicId: null,
            avatarOperationId: user.avatarPublicId ? operationId : null,
            avatarOperationHeartbeatAt: user.avatarPublicId ? new Date() : null,
          },
        });
        if (cleared.count !== 1) {
          throw new ConflictException(
            'Another profile photo operation is in progress. Please retry.',
          );
        }

        if (user.avatarPublicId) {
          await this.enqueueCleanup(
            transaction,
            userId,
            user.avatarPublicId,
          );
        }
        return user.avatarPublicId;
      },
    );

    if (previousPublicId) {
      const heartbeat = this.startAvatarOperationHeartbeat(
        userId,
        operationId,
      );
      try {
        await this.deleteClaimedAsset(userId, previousPublicId, operationId);
      } finally {
        clearInterval(heartbeat);
      }
    }
    return { deleted: previousPublicId !== null };
  }

  private validateImage(
    file: AvatarUploadFile | undefined,
  ): asserts file is AvatarUploadFile {
    if (
      !file ||
      !Buffer.isBuffer(file.buffer) ||
      file.size <= 0 ||
      file.size > MAX_AVATAR_SIZE_BYTES ||
      file.buffer.length !== file.size
    ) {
      throw new BadRequestException('A valid profile image up to 5 MB is required.');
    }

    if (
      file.mimetype !== 'image/jpeg' ||
      file.buffer.length < JPEG_SIGNATURE.length ||
      !file.buffer.subarray(0, JPEG_SIGNATURE.length).equals(JPEG_SIGNATURE)
    ) {
      throw new BadRequestException('Profile images must be valid JPEG files.');
    }
  }

  private getCloudinary() {
    const cloudinaryUrl = this.config.get<string>('CLOUDINARY_URL');
    let cloudName: string | undefined;
    let apiKey: string | undefined;
    let apiSecret: string | undefined;

    if (cloudinaryUrl) {
      try {
        const parsedUrl = new URL(cloudinaryUrl);
        if (
          parsedUrl.protocol !== 'cloudinary:' ||
          !parsedUrl.hostname ||
          !parsedUrl.username ||
          !parsedUrl.password
        ) {
          throw new Error('Invalid Cloudinary URL.');
        }
        cloudName = parsedUrl.hostname;
        apiKey = decodeURIComponent(parsedUrl.username);
        apiSecret = decodeURIComponent(parsedUrl.password);
      } catch {
        throw new ServiceUnavailableException(
          'Profile image storage is misconfigured. Check CLOUDINARY_URL.',
        );
      }
    } else {
      cloudName = this.config.get<string>('CLOUDINARY_CLOUD_NAME');
      apiKey = this.config.get<string>('CLOUDINARY_API_KEY');
      apiSecret = this.config.get<string>('CLOUDINARY_API_SECRET');
    }

    if (!cloudName || !apiKey || !apiSecret) {
      throw new ServiceUnavailableException(
        'Profile image storage is not configured. Set CLOUDINARY_URL or CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in the backend environment.',
      );
    }

    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
    return cloudinary;
  }

  private lockAvatarUpdates(
    transaction: Prisma.TransactionClient,
    userId: string,
  ): Promise<Array<{ locked: number }>> {
    return transaction.$queryRaw<Array<{ locked: number }>>`
      WITH avatar_lock AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(hashtext(${userId}))
      )
      SELECT 1 AS locked FROM avatar_lock
    `;
  }

  private async claimAvatarOperation(
    userId: string,
    operationId: string,
  ): Promise<string | null> {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockAvatarUpdates(transaction, userId);
      const user = await transaction.user.findUnique({
        where: { id: userId },
        select: {
          avatarPublicId: true,
          avatarOperationId: true,
          avatarOperationHeartbeatAt: true,
        },
      });
      if (!user) {
        throw new NotFoundException('User account was not found.');
      }
      this.assertAvatarOperationAvailable(user);

      const claimed = await transaction.user.updateMany({
        where: {
          id: userId,
          avatarOperationId: user.avatarOperationId,
          avatarOperationHeartbeatAt: user.avatarOperationHeartbeatAt,
        },
        data: {
          avatarOperationId: operationId,
          avatarOperationHeartbeatAt: new Date(),
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(
          'Another profile photo operation is in progress. Please retry.',
        );
      }
      return user.avatarPublicId;
    });
  }

  private assertAvatarOperationAvailable(user: {
    avatarOperationId: string | null;
    avatarOperationHeartbeatAt: Date | null;
  }): void {
    if (this.hasActiveAvatarOperation(user)) {
      throw new ConflictException(
        'Another profile photo operation is in progress. Please retry.',
      );
    }
  }

  private hasActiveAvatarOperation(user: {
    avatarOperationId: string | null;
    avatarOperationHeartbeatAt: Date | null;
  }): boolean {
    return (
      user.avatarOperationId !== null &&
      user.avatarOperationHeartbeatAt !== null &&
      user.avatarOperationHeartbeatAt.getTime() >
        Date.now() - AVATAR_OPERATION_LEASE_MS
    );
  }

  private startAvatarOperationHeartbeat(
    userId: string,
    operationId: string,
  ): ReturnType<typeof setInterval> {
    return setInterval(() => {
      void this.prisma
        .$transaction(async (transaction) => {
          await this.lockAvatarUpdates(transaction, userId);
          await transaction.user.updateMany({
            where: { id: userId, avatarOperationId: operationId },
            data: { avatarOperationHeartbeatAt: new Date() },
          });
        })
        .catch((error: unknown) => {
          this.logger.error(
            'Could not renew the avatar operation lease.',
            error instanceof Error ? error.stack : undefined,
          );
        });
    }, AVATAR_OPERATION_HEARTBEAT_MS);
  }

  private async failAvatarUpload(
    userId: string,
    operationId: string,
    publicId: string,
    error: unknown,
  ): Promise<void> {
    try {
      await this.prisma.$transaction(async (transaction) => {
        await this.lockAvatarUpdates(transaction, userId);
        await this.enqueueCleanup(transaction, userId, publicId);
        await transaction.user.updateMany({
          where: { id: userId, avatarOperationId: operationId },
          data: {
            avatarOperationId: null,
            avatarOperationHeartbeatAt: null,
          },
        });
      });
    } catch (cleanupError) {
      this.logger.error(
        'Could not record an avatar asset for cleanup.',
        cleanupError instanceof Error ? cleanupError.stack : undefined,
      );
      throw new AggregateError(
        [error, cleanupError],
        'Profile image update failed and its uploaded asset could not be queued for cleanup.',
      );
    }
  }

  private async deleteClaimedAsset(
    userId: string,
    publicId: string,
    operationId: string,
  ): Promise<void> {
    let failure: unknown;
    try {
      await this.destroyCloudinaryAsset(publicId);
    } catch (error) {
      failure = error;
    }

    await this.completeCleanupJob(userId, publicId, operationId, failure);
    if (failure) {
      this.logger.warn('Avatar cleanup deferred; retry scheduled.');
    }
  }

  private async destroyCloudinaryAsset(publicId: string): Promise<void> {
    const result = await this.getCloudinary().uploader.destroy(publicId, {
      resource_type: 'image',
      invalidate: true,
    });
    if (result.result !== 'ok' && result.result !== 'not found') {
      throw new Error('Cloudinary did not confirm asset deletion.');
    }
  }

  private async completeCleanupJob(
    userId: string,
    publicId: string,
    operationId: string | null,
    failure: unknown,
  ): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      await this.lockAvatarUpdates(transaction, userId);
      const user = await transaction.user.findUnique({
        where: { id: userId },
        select: { avatarPublicId: true, avatarOperationId: true },
      });
      if (
        user &&
        operationId !== null &&
        user.avatarOperationId !== operationId
      ) {
        return;
      }

      const job = await transaction.avatarAssetCleanup.findUnique({
        where: { publicId },
      });
      if (job) {
        const referenced = user?.avatarPublicId === publicId;
        if (referenced || !failure) {
          await transaction.avatarAssetCleanup.deleteMany({
            where: { publicId },
          });
        } else {
          const nextAttempt = job.attempts + 1;
          const retryDelay = Math.min(
            24 * 60 * 60 * 1000,
            60_000 * 2 ** Math.min(nextAttempt - 1, 10),
          );
          await transaction.avatarAssetCleanup.update({
            where: { publicId },
            data: {
              attempts: { increment: 1 },
              nextAttemptAt: new Date(Date.now() + retryDelay),
              lastError: 'Cloudinary asset deletion failed.',
            },
          });
        }
      }

      if (user && operationId) {
        await transaction.user.updateMany({
          where: { id: userId, avatarOperationId: operationId },
          data: {
            avatarOperationId: null,
            avatarOperationHeartbeatAt: null,
          },
        });
      }
    });
  }

  private enqueueCleanup(
    transaction: Pick<Prisma.TransactionClient, 'avatarAssetCleanup'>,
    userId: string,
    publicId: string,
  ): Promise<unknown> {
    return transaction.avatarAssetCleanup.upsert({
      where: { publicId },
      create: { userId, publicId },
      update: { userId, attempts: 0, nextAttemptAt: new Date(), lastError: null },
    });
  }

  private async retryPendingCleanup(): Promise<void> {
    if (this.cleanupRunning) {
      return;
    }

    this.cleanupRunning = true;
    try {
      const jobs = await this.prisma.avatarAssetCleanup.findMany({
        where: { nextAttemptAt: { lte: new Date() } },
        orderBy: { createdAt: 'asc' },
        take: CLEANUP_BATCH_SIZE,
      });
      for (const job of jobs) {
        await this.processCleanupSafely(job.userId, job.publicId);
      }
    } catch (error) {
      this.logger.error(
        'Could not process the avatar cleanup queue.',
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      this.cleanupRunning = false;
    }
  }

  private async processCleanupSafely(
    userId: string,
    publicId: string,
  ): Promise<void> {
    try {
      await this.processCleanup(userId, publicId);
    } catch (error) {
      this.logger.error(
        'Could not process an avatar cleanup job.',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  private async processCleanup(
    userId: string,
    publicId: string,
  ): Promise<void> {
    const operationId = randomUUID();
    const claimed = await this.prisma.$transaction(async (transaction) => {
      await this.lockAvatarUpdates(transaction, userId);
      const job = await transaction.avatarAssetCleanup.findUnique({
        where: { publicId },
      });
      if (!job) {
        return null;
      }

      const user = await transaction.user.findUnique({
        where: { id: userId },
        select: {
          avatarPublicId: true,
          avatarOperationId: true,
          avatarOperationHeartbeatAt: true,
        },
      });
      if (user?.avatarPublicId === publicId) {
        await transaction.avatarAssetCleanup.deleteMany({
          where: { publicId },
        });
        return null;
      }
      if (user && this.hasActiveAvatarOperation(user)) {
        return null;
      }
      if (user) {
        const acquired = await transaction.user.updateMany({
          where: {
            id: userId,
            avatarOperationId: user.avatarOperationId,
            avatarOperationHeartbeatAt: user.avatarOperationHeartbeatAt,
          },
          data: {
            avatarOperationId: operationId,
            avatarOperationHeartbeatAt: new Date(),
          },
        });
        if (acquired.count !== 1) {
          return null;
        }
      }
      return { hasUser: user !== null };
    });
    if (!claimed) {
      return;
    }

    const heartbeat = claimed.hasUser
      ? this.startAvatarOperationHeartbeat(userId, operationId)
      : null;
    let failure: unknown;
    try {
      await this.destroyCloudinaryAsset(publicId);
    } catch (error) {
      failure = error;
    } finally {
      if (heartbeat) {
        clearInterval(heartbeat);
      }
    }
    await this.completeCleanupJob(
      userId,
      publicId,
      claimed.hasUser ? operationId : null,
      failure,
    );
    if (failure) {
      this.logger.warn('Avatar cleanup deferred; retry scheduled.');
    }
  }

  private uploadToCloudinary(
    storage: typeof cloudinary,
    buffer: Buffer,
    publicId: string,
  ): Promise<UploadApiResponse> {
    return new Promise((resolve, reject) => {
      const uploadStream = storage.uploader.upload_stream(
        {
          resource_type: 'image',
          public_id: publicId,
          overwrite: true,
          invalidate: true,
          format: 'jpg',
        },
        (error, result) => {
          if (error) {
            const statusCode = getCloudinaryStatusCode(error);
            const providerMessage = this.sanitizeCloudinaryMessage(
              error.message,
            );
            this.logger.error(
              `Cloudinary upload failed${statusCode ? ` (HTTP ${statusCode})` : ''}: ${providerMessage}`,
            );
            reject(
              new InternalServerErrorException(
                'Could not store the profile image.',
                { cause: error },
              ),
            );
            return;
          }
          if (!result?.secure_url || !result.public_id) {
            reject(
              new InternalServerErrorException(
                'Image storage returned an invalid response.',
              ),
            );
            return;
          }
          resolve(result);
        },
      );
      Readable.from([buffer]).pipe(uploadStream);
    });
  }

  private sanitizeCloudinaryMessage(message: string): string {
    let sanitized = message;
    for (const key of [
      'CLOUDINARY_API_KEY',
      'CLOUDINARY_API_SECRET',
    ] as const) {
      const credential = this.config.get<string>(key);
      if (!credential) {
        continue;
      }
      for (const value of [credential, encodeURIComponent(credential)]) {
        sanitized = sanitized.split(value).join('[REDACTED]');
      }
    }

    return (
      sanitized
        .replace(/https?:\/\/\S+/gi, '[URL REDACTED]')
        .replace(
          /\b(api_key|api_secret|signature|token|authorization)\s*[:=]\s*[^,\s]+/gi,
          '$1=[REDACTED]',
        )
        .slice(0, 300) || 'No provider message'
    );
  }
}

function getCloudinaryStatusCode(error: Error): number | null {
  if (
    'http_code' in error &&
    typeof error.http_code === 'number' &&
    Number.isInteger(error.http_code)
  ) {
    return error.http_code;
  }
  return null;
}
