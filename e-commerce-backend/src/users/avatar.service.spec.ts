import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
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
const uploadedImage = {
  secure_url: 'https://res.cloudinary.com/shoppi/image/upload/avatar.jpg',
  public_id: 'profile-avatars/user-1/image-hash',
};

function createService(initialAvatarId: string | null = 'old-avatar') {
  let avatarPublicId = initialAvatarId;
  const findUnique = vi.fn().mockImplementation(async () => ({
    avatarPublicId,
  }));
  const update = vi.fn().mockImplementation(
    async (args: { data: { avatarPublicId: string } }) => {
      avatarPublicId = args.data.avatarPublicId;
    },
  );
  const updateMany = vi.fn().mockImplementation(
    async (args: {
      where: { avatarPublicId: string | null };
      data: { avatarPublicId: string | null };
    }) => {
      if (args.where.avatarPublicId !== avatarPublicId) {
        return { count: 0 };
      }
      avatarPublicId = args.data.avatarPublicId;
      return { count: 1 };
    },
  );
  const prisma = {
    user: {
      findUnique,
      update,
      updateMany,
    },
  } as unknown as PrismaService;
  const config = {
    get: vi.fn((key: string) => `cloudinary-${key}`),
  } as unknown as ConfigService;

  return {
    service: new AvatarService(prisma, config),
    findUnique,
    update,
    updateMany,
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

  it('stores the JPEG and updates the profile before removing the old image', async () => {
    const { service, update } = createService();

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
    expect(update).toHaveBeenCalledWith({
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
  });

  it('cleans up a new image if the profile update fails', async () => {
    const { service, update } = createService();
    const databaseError = new Error('Database unavailable');
    update.mockRejectedValue(databaseError);

    await expect(
      service.uploadProfileImage('user-1', validFile),
    ).rejects.toBe(databaseError);

    expect(cloudinaryMocks.destroy).toHaveBeenCalledWith(
      uploadedImage.public_id,
      { resource_type: 'image', invalidate: true },
    );
    expect(cloudinaryMocks.destroy).not.toHaveBeenCalledWith(
      'old-avatar',
      expect.anything(),
    );
  });

  it('does not delete an uploaded asset that is already referenced by the user', async () => {
    const { service, update } = createService(uploadedImage.public_id);
    update.mockRejectedValue(new Error('Database unavailable'));

    await expect(
      service.uploadProfileImage('user-1', validFile),
    ).rejects.toThrow('Database unavailable');

    expect(cloudinaryMocks.destroy).not.toHaveBeenCalled();
  });

  it('deletes the stored image before conditionally clearing the profile', async () => {
    const { service, updateMany } = createService();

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

  it('keeps the profile unchanged when Cloudinary cannot delete the image', async () => {
    const { service, updateMany } = createService();
    cloudinaryMocks.destroy.mockRejectedValue(new Error('Storage unavailable'));

    await expect(
      service.deleteProfileImage('user-1'),
    ).rejects.toBeInstanceOf(InternalServerErrorException);

    expect(updateMany).not.toHaveBeenCalled();
  });
});
