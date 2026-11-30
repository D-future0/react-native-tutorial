import { describe, expect, it } from 'vitest';
import {
  cancelProfileImage,
  confirmProfileImage,
  stageProfileImage,
} from './profile-image-state';

describe('profile image selection state', () => {
  it('keeps the existing image when a replacement preview is cancelled', () => {
    const current = confirmProfileImage(
      stageProfileImage(
        { currentUri: 'file:///current.jpg', selectedUri: null },
        'file:///first-choice.jpg',
      ),
    );
    const replacing = stageProfileImage(current, 'file:///replacement.jpg');
    const cancelled = cancelProfileImage(replacing);

    expect(cancelled).toEqual({
      currentUri: 'file:///first-choice.jpg',
      selectedUri: null,
    });
  });
});
