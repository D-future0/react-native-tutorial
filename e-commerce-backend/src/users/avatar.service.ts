import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import type { UploadApiResponse } from 'cloudinary';
import { PrismaService } from '../prisma/prisma.service.js';

const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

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
export class AvatarService {
  private readonly logger = new Logger(AvatarService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async uploadProfileImage(
    userId: string,
    file: AvatarUploadFile | undefined,
  ): Promise<AvatarUploadResponse> {
    this.validateImage(file);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { avatarPublicId: true },
    });
    if (!user) {
      throw new BadRequestException('User account was not found.');
    }

    const storage = this.getCloudinary();
    const contentHash = createHash('sha256').update(file.buffer).digest('hex');
    const uploaded = await this.uploadToCloudinary(
      storage,
      file.buffer,
      `profile-avatars/${userId}/${contentHash}`,
    );

    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: {
          avatarUrl: uploaded.secure_url,
          avatarPublicId: uploaded.public_id,
        },
      });
    } catch (error) {
      await this.deleteIfUnreferenced(userId, uploaded.public_id, storage);
      throw error;
    }

    if (
      user.avatarPublicId &&
      user.avatarPublicId !== uploaded.public_id
    ) {
      await this.deleteIfUnreferenced(userId, user.avatarPublicId, storage);
    }

    return { url: uploaded.secure_url, publicId: uploaded.public_id };
  }

  async deleteProfileImage(
    userId: string,
  ): Promise<{ deleted: boolean }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { avatarPublicId: true },
    });
    if (!user) {
      throw new NotFoundException('User account was not found.');
    }

    if (!user.avatarPublicId) {
      await this.prisma.user.updateMany({
        where: { id: userId, avatarPublicId: null },
        data: { avatarUrl: null, avatarPublicId: null },
      });
      return { deleted: false };
    }

    const storage = this.getCloudinary();
    let result: string;
    try {
      ({ result } = await storage.uploader.destroy(user.avatarPublicId, {
        resource_type: 'image',
        invalidate: true,
      }));
    } catch (error) {
      throw new InternalServerErrorException(
        'Could not delete the profile image from storage.',
        { cause: error },
      );
    }
    if (result !== 'ok' && result !== 'not found') {
      throw new InternalServerErrorException(
        'Profile image storage did not confirm deletion.',
      );
    }

    const cleared = await this.prisma.user.updateMany({
      where: { id: userId, avatarPublicId: user.avatarPublicId },
      data: { avatarUrl: null, avatarPublicId: null },
    });
    if (cleared.count !== 1) {
      throw new ConflictException(
        'The profile photo changed during deletion. Please try again.',
      );
    }

    return { deleted: true };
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
    const cloudName = this.config.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = this.config.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = this.config.get<string>('CLOUDINARY_API_SECRET');
    if (!cloudName || !apiKey || !apiSecret) {
      throw new ServiceUnavailableException(
        'Profile image storage is not configured.',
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

  private async deleteIfUnreferenced(
    userId: string,
    publicId: string,
    storage: typeof cloudinary,
  ): Promise<void> {
    try {
      const currentUser = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { avatarPublicId: true },
      });
      if (currentUser?.avatarPublicId === publicId) {
        return;
      }

      await storage.uploader.destroy(publicId, {
        resource_type: 'image',
        invalidate: true,
      });
    } catch {
      this.logger.warn('Could not safely remove an unreferenced avatar image.');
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
}
