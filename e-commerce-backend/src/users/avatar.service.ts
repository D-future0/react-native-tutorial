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
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import type { UploadApiResponse } from 'cloudinary';
import { PrismaService } from '../prisma/prisma.service.js';

const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const CLEANUP_INTERVAL_MS = 60_000;
const CLEANUP_BATCH_SIZE = 25;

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
    let uploadAttempted = false;
    let response: AvatarUploadResponse | null = null;
    try {
      const { uploaded, previousPublicId } = await this.prisma.$transaction(
        async (transaction) => {
          await this.lockAvatarUpdates(transaction, userId);
          const user = await transaction.user.findUnique({
            where: { id: userId },
            select: { avatarPublicId: true },
          });
          if (!user) {
            throw new NotFoundException('User account was not found.');
          }

          uploadAttempted = true;
          const uploaded = await this.uploadToCloudinary(
            storage,
            file.buffer,
            publicId,
          );
          const updated = await transaction.user.updateMany({
            where: { id: userId },
            data: {
              avatarUrl: uploaded.secure_url,
              avatarPublicId: uploaded.public_id,
            },
          });
          if (updated.count !== 1) {
            throw new NotFoundException('User account was not found.');
          }

          if (
            user.avatarPublicId &&
            user.avatarPublicId !== uploaded.public_id
          ) {
            await this.enqueueCleanup(
              transaction,
              userId,
              user.avatarPublicId,
            );
          }
          await transaction.avatarAssetCleanup.deleteMany({
            where: { publicId: uploaded.public_id },
          });
          return { uploaded, previousPublicId: user.avatarPublicId };
        },
        { maxWait: 10_000, timeout: 120_000 },
      );
      response = { url: uploaded.secure_url, publicId: uploaded.public_id };

      if (
        previousPublicId &&
        previousPublicId !== uploaded.public_id
      ) {
        await this.processCleanupSafely(userId, previousPublicId);
      }
    } catch (error) {
      if (uploadAttempted) {
        try {
          await this.prisma.$transaction((transaction) =>
            this.enqueueCleanup(transaction, userId, publicId),
          );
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
      throw error;
    }

    if (!response) {
      throw new InternalServerErrorException(
        'Image storage returned an invalid response.',
      );
    }
    return response;
  }

  async deleteProfileImage(
    userId: string,
  ): Promise<{ deleted: boolean }> {
    const previousPublicId = await this.prisma.$transaction(
      async (transaction) => {
        await this.lockAvatarUpdates(transaction, userId);
        const user = await transaction.user.findUnique({
          where: { id: userId },
          select: { avatarPublicId: true },
        });
        if (!user) {
          throw new NotFoundException('User account was not found.');
        }

        const cleared = await transaction.user.updateMany({
          where: {
            id: userId,
            avatarPublicId: user.avatarPublicId,
          },
          data: { avatarUrl: null, avatarPublicId: null },
        });
        if (cleared.count !== 1) {
          throw new ConflictException(
            'The profile photo changed during deletion. Please try again.',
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
      await this.processCleanupSafely(userId, previousPublicId);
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
    await this.prisma.$transaction(
      async (transaction) => {
        await this.lockAvatarUpdates(transaction, userId);
        const job = await transaction.avatarAssetCleanup.findUnique({
          where: { publicId },
        });
        if (!job) {
          return;
        }

        const referenced = await transaction.user.findFirst({
          where: { avatarPublicId: publicId },
          select: { id: true },
        });
        if (referenced) {
          await transaction.avatarAssetCleanup.delete({
            where: { publicId },
          });
          return;
        }

        try {
          const result = await this.getCloudinary().uploader.destroy(publicId, {
            resource_type: 'image',
            invalidate: true,
          });
          if (result.result !== 'ok' && result.result !== 'not found') {
            throw new Error('Cloudinary did not confirm asset deletion.');
          }
          await transaction.avatarAssetCleanup.delete({
            where: { publicId },
          });
        } catch {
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
          this.logger.warn(
            `Avatar cleanup deferred; retry ${nextAttempt} scheduled.`,
          );
        }
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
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
