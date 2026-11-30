import * as ImagePicker from 'expo-image-picker';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { selectImage } from './image-picker';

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

const imageAsset = {
  uri: 'file:///profile-photo.jpg',
  width: 400,
  height: 400,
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
      message: 'Photo library permission is required.',
    });
    expect(launchLibrary).not.toHaveBeenCalled();
  });

  it('does not open the camera when camera permission is denied', async () => {
    requestCameraPermission.mockResolvedValue(deniedPermission);

    await expect(selectImage('camera')).resolves.toMatchObject({
      success: false,
      reason: 'permission-denied',
      message: 'Camera permission is required.',
    });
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

  it('reports cancellation without returning a replacement image', async () => {
    launchLibrary.mockResolvedValue({ canceled: true, assets: null });

    await expect(selectImage('library')).resolves.toEqual({
      success: false,
      reason: 'cancelled',
    });
  });

  it('returns a user-facing error when opening the picker fails', async () => {
    launchLibrary.mockRejectedValue(new Error('Picker unavailable'));

    await expect(selectImage('library')).resolves.toEqual({
      success: false,
      reason: 'error',
      message: 'Unable to select an image. Please try again.',
    });
  });
});
