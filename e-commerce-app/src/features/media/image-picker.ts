
import * as ImagePicker from 'expo-image-picker';
import { MAX_PROFILE_IMAGE_SIZE_BYTES } from './image-constants';

export { MAX_PROFILE_IMAGE_SIZE_BYTES } from './image-constants';

export type ImageSource = 'camera' | 'library';

export type ImageSelectionResult =
  | {
      success: true;
      asset: ImagePicker.ImagePickerAsset;
    }
  | {
      success: false;
      reason: 'permission-denied';
      canAskAgain: boolean;
      message: string;
    }
  | {
      success: false;
      reason: 'cancelled' | 'error' | 'invalid-image';
      message?: string;
    };

const supportedImageMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

export function validateProfileImage(
  asset: ImagePicker.ImagePickerAsset,
): string | null {
  const fileSize = asset.fileSize;
  const mimeType = asset.mimeType?.trim().toLowerCase();

  if (
    typeof asset.uri !== 'string' ||
    asset.uri.trim().length === 0 ||
    typeof fileSize !== 'number' ||
    !Number.isSafeInteger(fileSize) ||
    !Number.isSafeInteger(asset.width) ||
    !Number.isSafeInteger(asset.height)
  ) {
    return 'The selected image is missing required file information. Choose another image.';
  }

  if (!mimeType) {
    return 'The selected image is missing required file information. Choose another image.';
  }

  if (!supportedImageMimeTypes.has(mimeType)) {
    return 'Choose a JPEG, PNG, WebP, HEIC, or HEIF image.';
  }

  if (fileSize <= 0) {
    return 'The selected image has an invalid file size. Choose another image.';
  }

  if (fileSize > MAX_PROFILE_IMAGE_SIZE_BYTES) {
    return 'Choose an image no larger than 5 MB.';
  }

  if (asset.width <= 0 || asset.height <= 0) {
    return 'The selected image has invalid dimensions. Choose another image.';
  }

  if (asset.type !== undefined && asset.type !== null && asset.type !== 'image') {
    return 'The selected file is not an image. Choose another file.';
  }

  return null;
}

export async function selectImage(
  source: ImageSource,
): Promise<ImageSelectionResult> {
  try {
    if (source === 'camera') {
      const permission =
        await ImagePicker.requestCameraPermissionsAsync();

      if (!permission.granted) {
        return {
          success: false,
          reason: 'permission-denied',
          canAskAgain: permission.canAskAgain,
          message: permission.canAskAgain
            ? 'Camera permission is required.'
            : 'Camera access is disabled. Enable it in Settings to take a profile photo.',
        };
      }
    } else {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        return {
          success: false,
          reason: 'permission-denied',
          canAskAgain: permission.canAskAgain,
          message: permission.canAskAgain
            ? 'Photo library permission is required.'
            : 'Photo library access is disabled. Enable it in Settings to choose a profile photo.',
        };
      }
    }

    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    };

    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

    if (result.canceled || !result.assets.length) {
      return {
        success: false,
        reason: 'cancelled',
      };
    }

    const asset = result.assets[0];
    const validationError = validateProfileImage(asset);
    return validationError
      ? {
          success: false,
          reason: 'invalid-image',
          message: validationError,
        }
      : { success: true, asset };
  } catch {
    return {
      success: false,
      reason: 'error',
      message: 'Unable to select an image. Please try again.',
    };
  }
}
