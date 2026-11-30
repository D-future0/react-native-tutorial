
import * as ImagePicker from 'expo-image-picker';

export type ImageSource = 'camera' | 'library';

export type ImageSelectionResult =
  | {
      success: true;
      asset: ImagePicker.ImagePickerAsset;
    }
  | {
      success: false;
      reason: 'permission-denied' | 'cancelled' | 'error';
      message?: string;
    };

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
          message: 'Camera permission is required.',
        };
      }
    } else {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        return {
          success: false,
          reason: 'permission-denied',
          message: 'Photo library permission is required.',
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

    return {
      success: true,
      asset: result.assets[0],
    };
  } catch {
    return {
      success: false,
      reason: 'error',
      message: 'Unable to select an image. Please try again.',
    };
  }
}
