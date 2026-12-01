import { BadRequestException, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AvatarService } from './avatar.service.js';

const cloudinaryMocks = vi.hoisted(() => ({
  config: vi.fn(),
  uploadStream: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock('cloudinary', () => ({
  v2: {
    config: cloudinaryMocks.config,
    uploader: {
      upload_stream: cloudinaryMocks.uploadStream,
      destroy: cloudinaryMocks.destroy,
    },
  },
}));

const validFile = {
  buffer: Buffer.from([0xff, 0xd8, 0xff, 0x00]),
  size: 4,
  mimetype: 'image/jpeg',
};
const uploadedPublicId = `profile-avatars/user-1/${createHash('sha256')
  .update(validFile.buffer)
  .digest('hex')}`;
const uploadedImage = {
  secure_url: 'https://res.cloudinary.com/shoppi/image/upload/avatar.jpg',
  public_id: uploadedPublicId,
};

function createService(initialAvatarId: string | null = 'old-avatar') {
  let avatarPublicId = initialAvatarId;
  const cleanupJobs = new Map<
    string,
    {
      publicId: string;
      userId: string;
      attempts: number;
      createdAt: Date;
      nextAttemptAt: Date;
      lastError: string | null;
    }
  >();
  const findUnique = vi.fn().mockImplementation(async () => ({
    avatarPublicId,
  }));
  const updateMany = vi.fn().mockImplementation(
    async (args: {
      where: { avatarPublicId?: string | null };
      data: { avatarPublicId?: string | null; avatarUrl?: string | null };
    }) => {
      if (
        Object.prototype.hasOwnProperty.call(args.where, 'avatarPublicId') &&
        args.where.avatarPublicId !== avatarPublicId
      ) {
        return { count: 0 };
      }
      if (Object.prototype.hasOwnProperty.call(args.data, 'avatarPublicId')) {
        avatarPublicId = args.data.avatarPublicId ?? null;
      }
      return { count: 1 };
    },
  );
  const findFirst = vi.fn().mockImplementation(
    async (args: { where: { avatarPublicId: string } }) =>
      avatarPublicId === args.where.avatarPublicId ? { id: 'user-1' } : null,
  );
  const cleanupModel = {
    upsert: vi.fn().mockImplementation(
      async (args: {
        where: { publicId: string };
        create: { publicId: string; userId: string };
        update: Partial<{
          userId: string;
          attempts: number;
          nextAttemptAt: Date;
          lastError: string | null;
        }>;
      }) => {
        const existing = cleanupJobs.get(args.where.publicId);
        const job = existing
          ? { ...existing, ...args.update }
          : {
              ...args.create,
              attempts: 0,
              createdAt: new Date(),
              nextAttemptAt: new Date(),
              lastError: null,
            };
        cleanupJobs.set(args.where.publicId, job);
        return job;
      },
    ),
    deleteMany: vi.fn().mockImplementation(
      async (args: { where: { publicId: string } }) => ({
        count: Number(cleanupJobs.delete(args.where.publicId)),
      }),
    ),
    findUnique: vi.fn().mockImplementation(
      async (args: { where: { publicId: string } }) =>
        cleanupJobs.get(args.where.publicId) ?? null,
    ),
    findMany: vi.fn().mockImplementation(async () =>
      [...cleanupJobs.values()].filter(
        (job) => job.nextAttemptAt <= new Date(),
      ),
    ),
    delete: vi.fn().mockImplementation(
      async (args: { where: { publicId: string } }) => {
        const job = cleanupJobs.get(args.where.publicId);
        cleanupJobs.delete(args.where.publicId);
        return job;
      },
    ),
    update: vi.fn().mockImplementation(
      async (args: {
        where: { publicId: string };
        data: {
          attempts: { increment: number };
          nextAttemptAt: Date;
          lastError: string;
        };
      }) => {
        const job = cleanupJobs.get(args.where.publicId);
        if (!job) throw new Error('Cleanup job not found');
        const updated = {
          ...job,
          attempts: job.attempts + args.data.attempts.increment,
          nextAttemptAt: args.data.nextAttemptAt,
          lastError: args.data.lastError,
        };
        cleanupJobs.set(args.where.publicId, updated);
        return updated;
      },
    ),
  };
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    user: { findUnique, updateMany, findFirst },
    avatarAssetCleanup: cleanupModel,
  };
  const prisma = {
    ...tx,
    $transaction: vi.fn(
      async (callback: (transaction: typeof tx) => Promise<unknown>) =>
        callback(tx),
    ),
  } as unknown as PrismaService;
  const configGet = vi.fn((key: string) =>
    key === 'CLOUDINARY_URL' ? undefined : `cloudinary-${key}`,
  );
  const config = { get: configGet } as unknown as ConfigService;

  return {
    service: new AvatarService(prisma, config),
    findUnique,
    updateMany,
    findFirst,
    cleanupJobs,
    transaction: tx,
    configGet,
  };
}

describe('AvatarService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cloudinaryMocks.destroy.mockResolvedValue({ result: 'ok' });
    cloudinaryMocks.uploadStream.mockImplementation(
      (_options, callback) => {
        callback(null, uploadedImage);
        return new Writable({
          write(_chunk, _encoding, done) {
            done();
          },
        });
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects missing, oversized, and non-JPEG uploads before storage', async () => {
    const { service, findUnique } = createService();
    const oversizedFile = {
      ...validFile,
      buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 0xff),
      size: 5 * 1024 * 1024 + 1,
    };
    const invalidSignature = {
      ...validFile,
      buffer: Buffer.from('not-a-jpeg'),
      size: 10,
    };

    await expect(
      service.uploadProfileImage('user-1', undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.uploadProfileImage('user-1', oversizedFile),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.uploadProfileImage('user-1', invalidSignature),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(findUnique).not.toHaveBeenCalled();
    expect(cloudinaryMocks.uploadStream).not.toHaveBeenCalled();
  });

  it('stores the JPEG, updates the profile, then cleans up the replaced image', async () => {
    const { service, updateMany, cleanupJobs, transaction } = createService();

    await expect(
      service.uploadProfileImage('user-1', validFile),
    ).resolves.toEqual({
      url: uploadedImage.secure_url,
      publicId: uploadedImage.public_id,
    });

    expect(cloudinaryMocks.uploadStream).toHaveBeenCalledWith(
      expect.objectContaining({
        resource_type: 'image',
        public_id: expect.stringMatching(/^profile-avatars\/user-1\//),
        overwrite: true,
        format: 'jpg',
      }),
      expect.any(Function),
    );
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: {
        avatarUrl: uploadedImage.secure_url,
        avatarPublicId: uploadedImage.public_id,
      },
    });
    expect(cloudinaryMocks.destroy).toHaveBeenCalledWith('old-avatar', {
      resource_type: 'image',
      invalidate: true,
    });
    expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      cloudinaryMocks.destroy.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(cleanupJobs.has('old-avatar')).toBe(false);
    expect(transaction.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('configures Cloudinary from CLOUDINARY_URL when provided', async () => {
    const { service, configGet } = createService();
    configGet.mockImplementation((key) =>
      key === 'CLOUDINARY_URL'
        ? 'cloudinary://test-key:test-secret@test-cloud'
        : undefined,
    );

    await service.uploadProfileImage('user-1', validFile);

    expect(cloudinaryMocks.config).toHaveBeenCalledWith({
      cloud_name: 'test-cloud',
      api_key: 'test-key',
      api_secret: 'test-secret',
      secure: true,
    });
  });

  it('records an uploaded asset for retry if the profile update fails', async () => {
    const { service, updateMany, cleanupJobs } = createService();
    const databaseError = new Error('Database unavailable');
    updateMany.mockRejectedValue(databaseError);

    await expect(
      service.uploadProfileImage('user-1', validFile),
    ).rejects.toBe(databaseError);

    expect(cleanupJobs.has(uploadedImage.public_id)).toBe(true);
    expect(cloudinaryMocks.destroy).not.toHaveBeenCalled();
  });

  it('logs a sanitized Cloudinary status and provider message', async () => {
    const errorLogger = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    cloudinaryMocks.uploadStream.mockImplementationOnce(
      (_options, callback) => {
        callback(
          Object.assign(
            new Error(
              'Forbidden: cloudinary-CLOUDINARY_API_SECRET https://example.test/upload?token=secret',
            ),
            { http_code: 403 },
          ),
        );
        return new Writable({
          write(_chunk, _encoding, done) {
            done();
          },
        });
      },
    );
    const { service } = createService();

    await expect(
      service.uploadProfileImage('user-1', validFile),
    ).rejects.toMatchObject({
      message: 'Could not store the profile image.',
    });
    expect(errorLogger).toHaveBeenCalledWith(
      'Cloudinary upload failed (HTTP 403): Forbidden: [REDACTED] [URL REDACTED]',
    );
  });

  it('does not delete an uploaded asset that is already referenced by the user', async () => {
    const { service, updateMany, cleanupJobs } =
      createService(uploadedImage.public_id);
    updateMany.mockRejectedValue(new Error('Database unavailable'));

    await expect(
      service.uploadProfileImage('user-1', validFile),
    ).rejects.toThrow('Database unavailable');

    expect(cloudinaryMocks.destroy).not.toHaveBeenCalled();
    expect(cleanupJobs.has(uploadedImage.public_id)).toBe(true);
  });

  it('clears the profile before cleaning up its stored image', async () => {
    const { service, updateMany, cleanupJobs, transaction } = createService();

    await expect(service.deleteProfileImage('user-1')).resolves.toEqual({
      deleted: true,
    });

    expect(cloudinaryMocks.destroy).toHaveBeenCalledWith('old-avatar', {
      resource_type: 'image',
      invalidate: true,
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', avatarPublicId: 'old-avatar' },
      data: { avatarUrl: null, avatarPublicId: null },
    });
    expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      cloudinaryMocks.destroy.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(cleanupJobs.has('old-avatar')).toBe(false);
    expect(transaction.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('clears stale profile fields without calling Cloudinary when no asset exists', async () => {
    const { service, updateMany } = createService(null);

    await expect(service.deleteProfileImage('user-1')).resolves.toEqual({
      deleted: false,
    });

    expect(cloudinaryMocks.destroy).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', avatarPublicId: null },
      data: { avatarUrl: null, avatarPublicId: null },
    });
  });

  it('keeps a durable retry job when Cloudinary cannot delete the image', async () => {
    const { service, updateMany, cleanupJobs } = createService();
    cloudinaryMocks.destroy.mockRejectedValue(new Error('Storage unavailable'));

    await expect(
      service.deleteProfileImage('user-1'),
    ).resolves.toEqual({ deleted: true });

    expect(updateMany).toHaveBeenCalledOnce();
    expect(cleanupJobs.get('old-avatar')).toMatchObject({
      attempts: 1,
      lastError: 'Cloudinary asset deletion failed.',
    });
  });

  it('retries persisted cleanup jobs during module initialization', async () => {
    const { service, cleanupJobs } = createService(null);
    cleanupJobs.set('orphaned-avatar', {
      publicId: 'orphaned-avatar',
      userId: 'user-1',
      attempts: 1,
      createdAt: new Date(),
      nextAttemptAt: new Date(),
      lastError: 'Cloudinary asset deletion failed.',
    });

    service.onModuleInit();
    await vi.waitFor(() => {
      expect(cleanupJobs.has('orphaned-avatar')).toBe(false);
    });
    service.onModuleDestroy();

    expect(cloudinaryMocks.destroy).toHaveBeenCalledWith(
      'orphaned-avatar',
      { resource_type: 'image', invalidate: true },
    );
    expect(cleanupJobs.has('orphaned-avatar')).toBe(false);
  });
});
