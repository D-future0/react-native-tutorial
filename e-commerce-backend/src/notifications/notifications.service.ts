import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  DevicePushDeactivationInput,
  DevicePushLogoutInput,
  DevicePushRegistrationInput,
} from '../common/zod-validation.pipe.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  createDevicePushSecret,
  hashDevicePushSecret,
  matchesDevicePushSecret,
} from './device-push-token-secret.js';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async registerDevice(
    userId: string,
    input: DevicePushRegistrationInput,
  ): Promise<{ registrationId: string; revocationSecret: string }> {
    const revocationSecret = createDevicePushSecret();
    const registration = await this.prisma.devicePushToken.upsert({
      where: { expoPushToken: input.expoPushToken },
      create: {
        userId,
        expoPushToken: input.expoPushToken,
        platform: input.platform,
        isActive: true,
        revocationSecretHash: hashDevicePushSecret(revocationSecret),
        lastSeenAt: new Date(),
      },
      update: {
        userId,
        platform: input.platform,
        isActive: true,
        revocationSecretHash: hashDevicePushSecret(revocationSecret),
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
        revocationSecretHash: hashDevicePushSecret(createDevicePushSecret()),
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
      !matchesDevicePushSecret(
        input.revocationSecret,
        registration.revocationSecretHash,
      )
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
        revocationSecretHash: hashDevicePushSecret(createDevicePushSecret()),
      },
    });
    return { deactivated: result.count > 0 };
  }
}
