import { File, UploadType } from 'expo-file-system';
import { refreshAccessToken } from '../auth/session-manager';
import { MAX_PROFILE_IMAGE_SIZE_BYTES } from './image-constants';

export type UploadProgress = {
  percentage: number;
  bytesSent: number;
  totalBytes: number;
};

export type AvatarUploadResponse = {
  url: string;
  publicId: string;
};

type UploadOptions = {
  uri: string;
  accessToken: string;
  apiUrl: string;
  signal?: AbortSignal;
  onProgress?: (progress: UploadProgress) => void;
};

export class AvatarUploadError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryable: boolean,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'AvatarUploadError';
  }
}

export class AvatarUploadCancelledError extends Error {
  constructor() {
    super('Profile photo upload cancelled.');
    this.name = 'AvatarUploadCancelledError';
  }
}

export async function uploadProfileImage({
  uri,
  accessToken,
  apiUrl,
  signal,
  onProgress,
}: UploadOptions): Promise<AvatarUploadResponse> {
  if (!uri.trim() || !accessToken.trim() || !apiUrl.trim()) {
    throw new AvatarUploadError(
      'Profile photo upload is not configured correctly.',
      null,
      false,
    );
  }

  if (signal?.aborted) {
    throw new AvatarUploadCancelledError();
  }

  const file = new File(uri);
  if (!file.exists || file.size <= 0) {
    throw new AvatarUploadError(
      'The processed profile photo is no longer available.',
      null,
      false,
    );
  }
  if (file.size > MAX_PROFILE_IMAGE_SIZE_BYTES) {
    throw new AvatarUploadError('The processed image exceeds the 5 MB limit.', 413, false);
  }

  const endpoint = `${apiUrl.replace(/\/+$/, '')}/users/me/avatar`;
  let currentAccessToken = accessToken;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (signal?.aborted) {
      throw new AvatarUploadCancelledError();
    }

    const response = await uploadOnce(
      file,
      endpoint,
      currentAccessToken,
      signal,
      onProgress,
    );
    if (response.status === 401 && attempt === 0) {
      currentAccessToken = await refreshAccessToken(currentAccessToken);
      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      throw new AvatarUploadError(
        getResponseMessage(response.body, response.status),
        response.status,
        isRecoverableStatus(response.status),
      );
    }

    const data = parseResponse(response.body);
    if (
      !isRecord(data) ||
      typeof data.url !== 'string' ||
      typeof data.publicId !== 'string'
    ) {
      throw new AvatarUploadError(
        'The server returned an invalid profile photo response.',
        response.status,
        false,
      );
    }

    return { url: data.url, publicId: data.publicId };
  }

  throw new AvatarUploadError(
    'Could not upload the profile photo.',
    null,
    false,
  );
}

async function uploadOnce(
  file: File,
  endpoint: string,
  accessToken: string,
  signal: AbortSignal | undefined,
  onProgress: UploadOptions['onProgress'],
): Promise<{ status: number; body: string }> {
  const task = file.createUploadTask(endpoint, {
    httpMethod: 'POST',
    uploadType: UploadType.MULTIPART,
    fieldName: 'file',
    mimeType: 'image/jpeg',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal,
    onProgress: ({ bytesSent, totalBytes }) => {
      const sentByteCount = Number(bytesSent);
      const totalByteCount = Number(totalBytes);
      const percentage =
        Number.isFinite(sentByteCount) &&
        Number.isFinite(totalByteCount) &&
        totalByteCount > 0
          ? Math.max(
              0,
              Math.min(
                100,
                Math.round((sentByteCount / totalByteCount) * 100),
              ),
            )
          : 0;

      onProgress?.({
        percentage,
        bytesSent: sentByteCount,
        totalBytes: totalByteCount,
      });
    },
  });

  try {
    return await task.uploadAsync();
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) {
      throw new AvatarUploadCancelledError();
    }
    throw new AvatarUploadError(
      'Could not connect to the server while uploading your profile photo.',
      null,
      true,
      { cause: error },
    );
  } finally {
    task.release();
  }
}

function isRecoverableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function parseResponse(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function getResponseMessage(body: string, status: number): string {
  const data = parseResponse(body);
  if (isRecord(data) && typeof data.message === 'string') {
    return data.message;
  }
  return `Profile photo upload failed (${status}).`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
