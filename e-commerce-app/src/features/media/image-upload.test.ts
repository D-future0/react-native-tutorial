import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AvatarUploadCancelledError,
  AvatarUploadError,
  uploadProfileImage,
} from './image-upload';

const mocks = vi.hoisted(() => ({
  createUploadTask: vi.fn(),
  uploadAsync: vi.fn(),
  release: vi.fn(),
  refreshAccessToken: vi.fn(),
  exists: true,
  size: 400_000,
}));

vi.mock('expo-file-system', () => ({
  File: class MockFile {
    exists = mocks.exists;
    size = mocks.size;

    createUploadTask(url: string, options: unknown) {
      return mocks.createUploadTask(url, options);
    }
  },
  UploadType: { MULTIPART: 1 },
}));

vi.mock('../auth/session-manager', () => ({
  refreshAccessToken: mocks.refreshAccessToken,
}));

describe('uploadProfileImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.exists = true;
    mocks.size = 400_000;
    mocks.refreshAccessToken.mockResolvedValue('refreshed-access-token');
    mocks.createUploadTask.mockReturnValue({
      uploadAsync: mocks.uploadAsync,
      release: mocks.release,
    });
    mocks.uploadAsync.mockResolvedValue({
      status: 201,
      body: JSON.stringify({
        url: 'https://res.cloudinary.com/shoppi/image/upload/avatar.jpg',
        publicId: 'profile-avatars/user-1/avatar',
      }),
    });
  });

  it('sends an authenticated multipart upload and reports progress', async () => {
    const onProgress = vi.fn();
    const result = await uploadProfileImage({
      uri: 'file:///profile.jpg',
      accessToken: 'access-token',
      apiUrl: 'https://api.shoppi.test/',
      onProgress,
    });

    expect(mocks.createUploadTask).toHaveBeenCalledWith(
      'https://api.shoppi.test/users/me/avatar',
      expect.objectContaining({
        httpMethod: 'POST',
        uploadType: 1,
        fieldName: 'file',
        mimeType: 'image/jpeg',
        headers: { Authorization: 'Bearer access-token' },
      }),
    );
    const options = mocks.createUploadTask.mock.calls[0]?.[1] as {
      onProgress: (progress: {
        bytesSent: number | bigint;
        totalBytes: number | bigint;
      }) => void;
    };
    options.onProgress({ bytesSent: 25n, totalBytes: 100n });
    expect(onProgress).toHaveBeenCalledWith({
      percentage: 25,
      bytesSent: 25,
      totalBytes: 100,
    });
    expect(result.publicId).toBe('profile-avatars/user-1/avatar');
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it('supports cancellation through an abort signal and releases the task', async () => {
    const controller = new AbortController();
    const cancellation = Object.assign(new Error('Aborted'), {
      name: 'AbortError',
    });
    mocks.uploadAsync.mockRejectedValue(cancellation);

    await expect(
      uploadProfileImage({
        uri: 'file:///profile.jpg',
        accessToken: 'access-token',
        apiUrl: 'https://api.shoppi.test',
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(AvatarUploadCancelledError);

    expect(mocks.createUploadTask.mock.calls[0]?.[1]).toMatchObject({
      signal: controller.signal,
    });
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it('refreshes an expired access token and retries the same multipart upload once', async () => {
    mocks.uploadAsync
      .mockResolvedValueOnce({
        status: 401,
        body: JSON.stringify({ message: 'Unauthorized' }),
      })
      .mockResolvedValueOnce({
        status: 201,
        body: JSON.stringify({
          url: 'https://res.cloudinary.com/shoppi/image/upload/avatar.jpg',
          publicId: 'profile-avatars/user-1/avatar',
        }),
      });

    await expect(
      uploadProfileImage({
        uri: 'file:///profile.jpg',
        accessToken: 'expired-access-token',
        apiUrl: 'https://api.shoppi.test',
      }),
    ).resolves.toMatchObject({
      publicId: 'profile-avatars/user-1/avatar',
    });

    expect(mocks.refreshAccessToken).toHaveBeenCalledOnce();
    expect(mocks.refreshAccessToken).toHaveBeenCalledWith(
      'expired-access-token',
    );
    expect(mocks.createUploadTask).toHaveBeenNthCalledWith(
      1,
      'https://api.shoppi.test/users/me/avatar',
      expect.objectContaining({
        headers: { Authorization: 'Bearer expired-access-token' },
      }),
    );
    expect(mocks.createUploadTask).toHaveBeenNthCalledWith(
      2,
      'https://api.shoppi.test/users/me/avatar',
      expect.objectContaining({
        headers: { Authorization: 'Bearer refreshed-access-token' },
      }),
    );
    expect(mocks.release).toHaveBeenCalledTimes(2);
  });

  it('does not retry the upload repeatedly when the refreshed token is rejected', async () => {
    mocks.uploadAsync.mockResolvedValue({
      status: 401,
      body: JSON.stringify({ message: 'Unauthorized' }),
    });

    await expect(
      uploadProfileImage({
        uri: 'file:///profile.jpg',
        accessToken: 'expired-access-token',
        apiUrl: 'https://api.shoppi.test',
      }),
    ).rejects.toMatchObject({
      status: 401,
      retryable: false,
    });

    expect(mocks.refreshAccessToken).toHaveBeenCalledOnce();
    expect(mocks.createUploadTask).toHaveBeenCalledTimes(2);
    expect(mocks.release).toHaveBeenCalledTimes(2);
  });

  it('marks server errors as retryable when they may recover', async () => {
    mocks.uploadAsync.mockResolvedValue({
      status: 503,
      body: JSON.stringify({ message: 'Storage temporarily unavailable.' }),
    });

    await expect(
      uploadProfileImage({
        uri: 'file:///profile.jpg',
        accessToken: 'access-token',
        apiUrl: 'https://api.shoppi.test',
      }),
    ).rejects.toMatchObject({
      message: 'Storage temporarily unavailable.',
      status: 503,
      retryable: true,
    } satisfies Partial<AvatarUploadError>);
  });

  it('does not mark non-recoverable client errors as retryable', async () => {
    mocks.uploadAsync.mockResolvedValue({
      status: 413,
      body: JSON.stringify({ message: 'Image is too large.' }),
    });

    await expect(
      uploadProfileImage({
        uri: 'file:///profile.jpg',
        accessToken: 'access-token',
        apiUrl: 'https://api.shoppi.test',
      }),
    ).rejects.toMatchObject({
      status: 413,
      retryable: false,
    });
  });
});
