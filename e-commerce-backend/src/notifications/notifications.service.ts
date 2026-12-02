import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  DevicePushDeactivationInput,
  DevicePushLogoutInput,
  DevicePushRegistrationInput,
} from '../common/zod-validation.pipe.js';
import { PrismaService } from '../prisma/prisma.service.js';

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

function newSecret(): string {
  return randomBytes(32).toString('base64url');
}

function secretMatches(secret: string, storedHash: string): boolean {
  const supplied = Buffer.from(hashSecret(secret), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return supplied.length === stored.length && timingSafeEqual(supplied, stored);
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async registerDevice(
    userId: string,
    input: DevicePushRegistrationInput,
  ): Promise<{ registrationId: string; revocationSecret: string }> {
    const revocationSecret = newSecret();
    const registration = await this.prisma.devicePushToken.upsert({
      where: { expoPushToken: input.expoPushToken },
      create: {
        userId,
        expoPushToken: input.expoPushToken,
        platform: input.platform,
        isActive: true,
        revocationSecretHash: hashSecret(revocationSecret),
        lastSeenAt: new Date(),
      },
      update: {
        userId,
        platform: input.platform,
        isActive: true,
        revocationSecretHash: hashSecret(revocationSecret),
        lastSeenAt: new Date(),
      },
      select: { id: true },
    });

    return {
      registrationId: registration.id,
      revocationSecret,
    };
  }

  async logoutDevice(
    userId: string,
    input: DevicePushLogoutInput,
  ): Promise<{ deactivated: boolean }> {
    const result = await this.prisma.devicePushToken.updateMany({
      where: {
        userId,
        expoPushToken: input.expoPushToken,
        isActive: true,
      },
      data: {
        userId: null,
        isActive: false,
        revocationSecretHash: hashSecret(newSecret()),
      },
    });
    return { deactivated: result.count > 0 };
  }

  async deactivateWithSecret(
    input: DevicePushDeactivationInput,
  ): Promise<{ deactivated: boolean }> {
    const registration = await this.prisma.devicePushToken.findUnique({
      where: { id: input.registrationId },
      select: {
        id: true,
        userId: true,
        isActive: true,
        revocationSecretHash: true,
      },
    });
    if (
      !registration ||
      !secretMatches(input.revocationSecret, registration.revocationSecretHash)
    ) {
      throw new NotFoundException('Device registration not found');
    }

    if (!registration.isActive || !registration.userId) {
      return { deactivated: false };
    }

    const result = await this.prisma.devicePushToken.updateMany({
      where: {
        id: registration.id,
        userId: registration.userId,
        isActive: true,
        revocationSecretHash: registration.revocationSecretHash,
      },
      data: {
        userId: null,
        isActive: false,
        revocationSecretHash: hashSecret(newSecret()),
      },
    });
    return { deactivated: result.count > 0 };
  }
}
