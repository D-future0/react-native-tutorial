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
  const prisma = {
    devicePushToken: { upsert, findUnique, updateMany },
  } as unknown as PrismaService;
  return {
    service: new NotificationsService(prisma),
    upsert,
    findUnique,
    updateMany,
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
});
