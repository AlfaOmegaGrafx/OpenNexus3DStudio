import { describe, expect, it } from 'vitest';
import { studioDroppedImageFile } from '../library/studioUploadStore.js';

describe('studioDroppedImageFile', () => {
  it('takes a png, jpeg, or webp from a drop', () => {
    const png = { name: 'look.png', type: 'image/png' };
    const text = { name: 'notes.txt', type: 'text/plain' };
    expect(studioDroppedImageFile({ files: [text, png] })).toBe(png);
    expect(studioDroppedImageFile({ files: [{ name: 'shot.JPEG', type: '' }] })?.name).toBe(
      'shot.JPEG',
    );
    expect(studioDroppedImageFile({ files: [{ name: 'body.glb', type: '' }] })).toBeNull();
  });
});
