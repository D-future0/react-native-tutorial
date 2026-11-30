import * as ImageManipulator from 'expo-image-manipulator';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { processProfileImage } from './image-processor';

const mocks = vi.hoisted(() => ({
  manipulate: vi.fn(),
  resize: vi.fn(),
  renderAsync: vi.fn(),
  saveAsync: vi.fn(),
  sizes: {} as Record<string, number>,
  exists: {} as Record<string, boolean>,
}));

vi.mock('expo-file-system', () => ({
  File: class MockFile {
    constructor(private readonly uri: string) {}

    get exists() {
      return mocks.exists[this.uri] ?? true;
    }

    get size() {
      return mocks.sizes[this.uri] ?? 0;
    }
  },
}));

vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: mocks.manipulate },
  SaveFormat: { JPEG: 'jpeg' },
}));

const sourceUri = 'file:///original.png';
const processedUri = 'file:///processed.jpg';

function setSavedDimensions(width: number, height: number) {
  mocks.saveAsync.mockResolvedValue({
    uri: processedUri,
    width,
    height,
  });
}

describe('processProfileImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sizes = {
      [sourceUri]: 2_000_000,
      [processedUri]: 350_000,
    };
    mocks.exists = {};
    mocks.resize.mockReturnThis();
    mocks.manipulate.mockReturnValue({
      resize: mocks.resize,
      renderAsync: mocks.renderAsync,
    } as unknown as ReturnType<
      typeof ImageManipulator.ImageManipulator.manipulate
    >);
    mocks.renderAsync.mockResolvedValue({
      saveAsync: mocks.saveAsync,
    } as never);
    setSavedDimensions(1024, 768);
  });

  it('resizes a 4000 by 3000 image to 1024 by 768 and measures both files', async () => {
    const processed = await processProfileImage(sourceUri, 4000, 3000);

    expect(mocks.resize).toHaveBeenCalledWith({ width: 1024, height: 768 });
    expect(processed).toMatchObject({
      width: 1024,
      height: 768,
      originalSizeBytes: 2_000_000,
      processedSizeBytes: 350_000,
    });
  });

  it('keeps images smaller than the maximum dimensions at their original size', async () => {
    setSavedDimensions(800, 600);

    const processed = await processProfileImage(sourceUri, 800, 600);

    expect(mocks.resize).toHaveBeenCalledWith({ width: 800, height: 600 });
    expect(processed).toMatchObject({ width: 800, height: 600 });
  });

  it('preserves the source image aspect ratio', async () => {
    const processed = await processProfileImage(sourceUri, 4000, 3000);

    expect(processed.width / processed.height).toBeCloseTo(4000 / 3000);
  });

  it('saves the processed image as compressed JPEG', async () => {
    const processed = await processProfileImage(sourceUri, 4000, 3000);

    expect(mocks.saveAsync).toHaveBeenCalledWith({
      format: 'jpeg',
      compress: 0.75,
    });
    expect(processed.mimeType).toBe('image/jpeg');
    expect(processed.fileName).toMatch(/\.jpg$/);
  });

  it.each([
    [0, 600],
    [400, 0],
    [Number.NaN, 600],
  ])('rejects invalid dimensions (%s x %s)', async (width, height) => {
    await expect(
      processProfileImage(sourceUri, width, height),
    ).rejects.toThrow('Invalid image dimensions');
    expect(mocks.manipulate).not.toHaveBeenCalled();
  });
});
