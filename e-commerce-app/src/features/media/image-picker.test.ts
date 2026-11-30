import * as ImagePicker from 'expo-image-picker';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PROFILE_IMAGE_SIZE_BYTES, selectImage } from './image-picker';

vi.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: vi.fn(),
  requestMediaLibraryPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}));

const requestCameraPermission = vi.mocked(
  ImagePicker.requestCameraPermissionsAsync,
);
const requestLibraryPermission = vi.mocked(
  ImagePicker.requestMediaLibraryPermissionsAsync,
);
const launchCamera = vi.mocked(ImagePicker.launchCameraAsync);
const launchLibrary = vi.mocked(ImagePicker.launchImageLibraryAsync);

const grantedPermission = {
  granted: true,
  status: 'granted' as ImagePicker.CameraPermissionResponse['status'],
  expires: 'never',
  canAskAgain: true,
} satisfies ImagePicker.CameraPermissionResponse;

const deniedPermission = {
  ...grantedPermission,
  granted: false,
  status: 'denied' as ImagePicker.CameraPermissionResponse['status'],
} satisfies ImagePicker.CameraPermissionResponse;

const permanentlyDeniedPermission = {
  ...deniedPermission,
  canAskAgain: false,
} satisfies ImagePicker.CameraPermissionResponse;

const imageAsset = {
  uri: 'file:///profile-photo.jpg',
  width: 400,
  height: 400,
  mimeType: 'image/jpeg',
  fileSize: 512_000,
} satisfies ImagePicker.ImagePickerAsset;

describe('selectImage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    requestCameraPermission.mockResolvedValue(grantedPermission);
    requestLibraryPermission.mockResolvedValue(grantedPermission);
    launchCamera.mockResolvedValue({ canceled: false, assets: [imageAsset] });
    launchLibrary.mockResolvedValue({ canceled: false, assets: [imageAsset] });
  });

  it('does not open the gallery when photo-library permission is denied', async () => {
    requestLibraryPermission.mockResolvedValue(deniedPermission);

    await expect(selectImage('library')).resolves.toMatchObject({
      success: false,
      reason: 'permission-denied',
      canAskAgain: true,
      message: 'Photo library permission is required.',
    });
    expect(launchLibrary).not.toHaveBeenCalled();
  });

  it('does not open the camera when camera permission is denied', async () => {
    requestCameraPermission.mockResolvedValue(deniedPermission);

    await expect(selectImage('camera')).resolves.toMatchObject({
      success: false,
      reason: 'permission-denied',
      canAskAgain: true,
      message: 'Camera permission is required.',
    });
    expect(launchCamera).not.toHaveBeenCalled();
  });

  it('directs the user to Settings when photo access cannot be requested again', async () => {
    requestLibraryPermission.mockResolvedValue(permanentlyDeniedPermission);

    await expect(selectImage('library')).resolves.toMatchObject({
      success: false,
      reason: 'permission-denied',
      canAskAgain: false,
      message:
        'Photo library access is disabled. Enable it in Settings to choose a profile photo.',
    });
    expect(launchLibrary).not.toHaveBeenCalled();
  });

  it('returns a selected image from the gallery', async () => {
    await expect(selectImage('library')).resolves.toEqual({
      success: true,
      asset: imageAsset,
    });

    expect(requestLibraryPermission).toHaveBeenCalledOnce();
    expect(launchLibrary).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ['images'] }),
    );
    expect(launchCamera).not.toHaveBeenCalled();
  });

  it('opens the camera and returns the selected image', async () => {
    await expect(selectImage('camera')).resolves.toEqual({
      success: true,
      asset: imageAsset,
    });

    expect(requestCameraPermission).toHaveBeenCalledOnce();
    expect(launchCamera).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ['images'] }),
    );
    expect(launchLibrary).not.toHaveBeenCalled();
  });

  it('reports camera cancellation without returning a replacement image', async () => {
    launchCamera.mockResolvedValue({ canceled: true, assets: null });

    await expect(selectImage('camera')).resolves.toEqual({
      success: false,
      reason: 'cancelled',
    });
  });

  it('returns an error when the camera picker fails', async () => {
    launchCamera.mockRejectedValue(new Error('Camera unavailable'));

    await expect(selectImage('camera')).resolves.toEqual({
      success: false,
      reason: 'error',
      message: 'Unable to select an image. Please try again.',
    });
  });

  it('returns a user-facing error when opening the gallery picker fails', async () => {
    launchLibrary.mockRejectedValue(new Error('Picker unavailable'));

    await expect(selectImage('library')).resolves.toEqual({
      success: false,
      reason: 'error',
      message: 'Unable to select an image. Please try again.',
    });
  });

  it('accepts a file at the 5 MB limit', async () => {
    launchLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ ...imageAsset, fileSize: MAX_PROFILE_IMAGE_SIZE_BYTES }],
    });

    await expect(selectImage('library')).resolves.toMatchObject({
      success: true,
      asset: { fileSize: MAX_PROFILE_IMAGE_SIZE_BYTES },
    });
  });

  it.each([
    {
      name: 'unsupported MIME type',
      changes: { mimeType: 'image/gif' },
      message: 'Choose a JPEG, PNG, WebP, HEIC, or HEIF image.',
    },
    {
      name: 'file larger than 5 MB',
      changes: { fileSize: MAX_PROFILE_IMAGE_SIZE_BYTES + 1 },
      message: 'Choose an image no larger than 5 MB.',
    },
    {
      name: 'invalid dimensions',
      changes: { width: 0 },
      message:
        'The selected image has invalid dimensions. Choose another image.',
    },
    {
      name: 'missing file size',
      changes: { fileSize: undefined },
      message:
        'The selected image is missing required file information. Choose another image.',
    },
    {
      name: 'missing MIME type',
      changes: { mimeType: undefined },
      message:
        'The selected image is missing required file information. Choose another image.',
    },
    {
      name: 'invalid URI',
      changes: { uri: ' ' },
      message:
        'The selected image is missing required file information. Choose another image.',
    },
  ])('rejects image with $name', async ({ changes, message }) => {
    launchLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ ...imageAsset, ...changes }],
    });

    await expect(selectImage('library')).resolves.toEqual({
      success: false,
      reason: 'invalid-image',
      message,
    });
  });
});
