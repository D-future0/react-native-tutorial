import { NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from './notifications.service.js';

const expoPushToken = 'ExponentPushToken[test-device-token]';
const revocationSecret = '0123456789abcdef0123456789abcdef0123456789abcdef';

function createService() {
  const upsert = vi.fn().mockResolvedValue({ id: 'registration-1' });
  const findUnique = vi.fn();
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const notificationFindFirst = vi.fn();
  const notificationFindMany = vi.fn().mockResolvedValue([]);
  const notificationUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const notificationFindFirstOrThrow = vi.fn().mockResolvedValue({
    id: 'notification-1',
  });
  const prisma = {
    devicePushToken: { upsert, findUnique, updateMany },
    notification: {
      findFirst: notificationFindFirst,
      findMany: notificationFindMany,
      updateMany: notificationUpdateMany,
      findFirstOrThrow: notificationFindFirstOrThrow,
    },
  } as unknown as PrismaService;
  return {
    service: new NotificationsService(prisma),
    upsert,
    findUnique,
    updateMany,
    notificationFindFirst,
    notificationFindMany,
    notificationUpdateMany,
    notificationFindFirstOrThrow,
  };
}

describe('NotificationsService', () => {
  it('upserts by Expo push token and reassigns it to the authenticated user', async () => {
    const { service, upsert } = createService();

    const result = await service.registerDevice('user-2', {
      expoPushToken,
      platform: 'android',
    });

    const args = upsert.mock.calls[0]?.[0];
    expect(args?.where).toEqual({ expoPushToken });
    expect(args?.update).toMatchObject({
      userId: 'user-2',
      platform: 'android',
      isActive: true,
    });
    expect(args?.update.revocationSecretHash).toBe(
      createHash('sha256').update(result.revocationSecret).digest('hex'),
    );
    expect(result).toEqual({
      registrationId: 'registration-1',
      revocationSecret: expect.any(String),
    });
  });

  it('deactivates an authenticated user device and invalidates its old secret', async () => {
    const { service, updateMany } = createService();

    await expect(
      service.logoutDevice('user-1', { expoPushToken }),
    ).resolves.toEqual({ deactivated: true });

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', expoPushToken, isActive: true },
        data: expect.objectContaining({ userId: null, isActive: false }),
      }),
    );
  });

  it('deactivates only when the device-specific secret still matches', async () => {
    const { service, findUnique, updateMany } = createService();
    const revocationSecretHash = createHash('sha256')
      .update(revocationSecret)
      .digest('hex');
    findUnique.mockResolvedValue({
      id: 'registration-1',
      userId: 'user-1',
      isActive: true,
      revocationSecretHash,
    });

    await expect(
      service.deactivateWithSecret({
        registrationId: 'registration-1',
        revocationSecret,
      }),
    ).resolves.toEqual({ deactivated: true });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'registration-1',
          userId: 'user-1',
          isActive: true,
          revocationSecretHash,
        },
        data: expect.objectContaining({ userId: null, isActive: false }),
      }),
    );
  });

  it('rejects stale secrets after the registration is reassigned', async () => {
    const { service, findUnique, updateMany } = createService();
    findUnique.mockResolvedValue({
      id: 'registration-1',
      userId: 'user-2',
      isActive: true,
      revocationSecretHash: createHash('sha256')
        .update('a-different-secret-0123456789abcdef01234567')
        .digest('hex'),
    });

    await expect(
      service.deactivateWithSecret({
        registrationId: 'registration-1',
        revocationSecret,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('lists only the authenticated user inbox with cursor pagination', async () => {
    const {
      service,
      notificationFindFirst,
      notificationFindMany,
    } = createService();
    notificationFindFirst.mockResolvedValue({ id: 'cursor-1' });
    notificationFindMany.mockResolvedValue([{ id: 'notification-2' }]);

    await expect(
      service.list('user-1', { limit: 1, cursor: 'cursor-1' }),
    ).resolves.toEqual({
      items: [{ id: 'notification-2' }],
      nextCursor: null,
    });
    expect(notificationFindFirst).toHaveBeenCalledWith({
      where: { id: 'cursor-1', userId: 'user-1' },
      select: { id: true },
    });
    expect(notificationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1' },
        cursor: { id: 'cursor-1' },
        skip: 1,
        take: 2,
      }),
    );
  });

  it('does not mark another account notification as read', async () => {
    const {
      service,
      notificationUpdateMany,
      notificationFindFirst,
    } = createService();
    notificationUpdateMany.mockResolvedValue({ count: 0 });
    notificationFindFirst.mockResolvedValue(null);

    await expect(
      service.markRead('user-2', 'notification-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(notificationUpdateMany).toHaveBeenCalledWith({
      where: { id: 'notification-1', userId: 'user-2', readAt: null },
      data: { readAt: expect.any(Date) },
    });
  });

  it('marks all unread notifications only for the authenticated account', async () => {
    const { service, notificationUpdateMany } = createService();
    notificationUpdateMany.mockResolvedValue({ count: 3 });

    await expect(service.markAllRead('user-1')).resolves.toEqual({
      updatedCount: 3,
    });
    expect(notificationUpdateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', readAt: null },
      data: { readAt: expect.any(Date) },
    });
  });
});
