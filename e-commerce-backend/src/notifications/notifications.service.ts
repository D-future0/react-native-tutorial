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

  async list(
    userId: string,
    input: { limit: number; cursor?: string },
  ) {
    if (input.cursor) {
      const cursor = await this.prisma.notification.findFirst({
        where: { id: input.cursor, userId },
        select: { id: true },
      });
      if (!cursor) throw new NotFoundException('Notification cursor not found');
    }

    const records = await this.prisma.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        data: true,
        readAt: true,
        createdAt: true,
      },
    });
    const hasMore = records.length > input.limit;
    const items = hasMore ? records.slice(0, input.limit) : records;
    return {
      items,
      nextCursor: hasMore ? items.at(-1)?.id ?? null : null,
    };
  }

  async markRead(userId: string, id: string) {
    const result = await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
    if (result.count === 0) {
      const notification = await this.prisma.notification.findFirst({
        where: { id, userId },
        select: {
          id: true,
          type: true,
          title: true,
          message: true,
          data: true,
          readAt: true,
          createdAt: true,
        },
      });
      if (!notification) throw new NotFoundException('Notification not found');
      return notification;
    }
    return this.prisma.notification.findFirstOrThrow({
      where: { id, userId },
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        data: true,
        readAt: true,
        createdAt: true,
      },
    });
  }

  async markAllRead(userId: string): Promise<{ updatedCount: number }> {
    const result = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updatedCount: result.count };
  }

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
