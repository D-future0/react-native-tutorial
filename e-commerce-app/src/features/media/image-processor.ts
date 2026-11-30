
import * as ImageManipulator from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { calculateResizeDimensions } from './calculateResizeDimensions';

export type ProcessedImage = {
  uri: string;
  width: number;
  height: number;
  fileName: string;
  mimeType: 'image/jpeg';
  originalSizeBytes: number;
  processedSizeBytes: number;
};

const MAX_DIMENSION = 1024;
const JPEG_QUALITY = 0.75;

export async function processProfileImage(
  uri: string,
  originalWidth: number,
  originalHeight: number,
): Promise<ProcessedImage> {
  if (typeof uri !== 'string' || uri.trim().length === 0) {
    throw new Error('Invalid image URI.');
  }

  const dimensions = calculateResizeDimensions(
    originalWidth,
    originalHeight,
    MAX_DIMENSION,
  );
  const sourceFile = new File(uri);

  if (!sourceFile.exists) {
    throw new Error('The selected image file no longer exists.');
  }

  const originalSizeBytes = getFileSize(sourceFile, 'selected');

  const context = ImageManipulator.ImageManipulator.manipulate(
    uri,
    {
      maxWidth: MAX_DIMENSION,
      maxHeight: MAX_DIMENSION,
    },
  );

  context.resize(dimensions);

  const renderedImage = await context.renderAsync();
  const result = await renderedImage.saveAsync({
    format: ImageManipulator.SaveFormat.JPEG,
    compress: JPEG_QUALITY,
  });
  const processedFile = new File(result.uri);

  if (!processedFile.exists) {
    throw new Error('The processed image file could not be found.');
  }

  return {
    uri: result.uri,
    width: result.width,
    height: result.height,
    fileName: `profile-${Date.now()}.jpg`,
    mimeType: 'image/jpeg',
    originalSizeBytes,
    processedSizeBytes: getFileSize(processedFile, 'processed'),
  };
}

function getFileSize(file: File, description: string): number {
  const size = file.size;
  if (!Number.isSafeInteger(size) || size <= 0) {
    throw new Error(`Could not read the ${description} image file size.`);
  }
  return size;
}
