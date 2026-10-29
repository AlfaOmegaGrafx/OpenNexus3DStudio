/**
 * Bone-slot cut of the Krea fully clothed preview.
 *
 * The cut is the picture that goes to Mage, and the picture that stays when
 * Mage redraws a larger garment. Rects are fractions of the figure's own
 * bounds, in a front T-pose: hands at the sides, shins above the shoes,
 * the belt on the hips. The coat uses the whole preview.
 */

/** @typedef {{ x: number, y: number, w: number, h: number }} SlotRect */

/**
 * Piece images that stay a new Krea picture. Sneakers and the necklace kept
 * the clothed-preview design on that path. The clothed preview itself stays Krea.
 */
export const KREA_CLOTHING_PIECE_SLOTS = Object.freeze(['Shoes', 'Neck']);

/**
 * Piece images cut from the Krea clothed preview and finished with Mage Edit.
 * Coat, gloves, belt, and shin guards. Visor, hair, and the bodysuit stay off
 * this list until a test image is exclusive.
 */
export const MAGE_CLOTHING_PIECE_SLOTS = Object.freeze(['Chest', 'Hands', 'Waist', 'Legs']);

/** @param {string} slot */
export function clothingPieceUsesMageSplit(slot) {
  return MAGE_CLOTHING_PIECE_SLOTS.includes(String(slot || '').trim());
}

export const CLOTHING_SLOT_VIEW_RECTS = Object.freeze({
  Hair: [{ x: 0.34, y: 0.0, w: 0.32, h: 0.07 }],
  Head: [{ x: 0.42, y: 0.082, w: 0.16, h: 0.022 }],
  Neck: [{ x: 0.44, y: 0.155, w: 0.12, h: 0.045 }],
  Body: [{ x: 0.42, y: 0.17, w: 0.16, h: 0.7 }],
  Waist: [{ x: 0.32, y: 0.40, w: 0.36, h: 0.07 }],
  Legs: [{ x: 0.38, y: 0.48, w: 0.24, h: 0.4 }],
  LegsPlates: [
    { x: 0.4, y: 0.765, w: 0.09, h: 0.115 },
    { x: 0.51, y: 0.765, w: 0.09, h: 0.115 },
  ],
  Shoes: [
    { x: 0.38, y: 0.88, w: 0.12, h: 0.12 },
    { x: 0.5, y: 0.88, w: 0.12, h: 0.12 },
  ],
  Hands: [
    { x: 0.0, y: 0.22, w: 0.14, h: 0.16 },
    { x: 0.86, y: 0.22, w: 0.14, h: 0.16 },
  ],
});

const PLATE_LABEL = /\b(shin|greave|greaves|knee)\b/i;

/**
 * @param {string} slot
 * @param {string} [label]
 * @returns {SlotRect[]|null} null means the whole preview stays
 */
export function clothingSlotViewRects(slot, label = '') {
  const key = String(slot || '').trim();
  if (key === 'Chest') return null;
  if (key === 'Legs' && PLATE_LABEL.test(String(label || ''))) {
    return CLOTHING_SLOT_VIEW_RECTS.LegsPlates;
  }
  return CLOTHING_SLOT_VIEW_RECTS[key] || null;
}

function contentBounds(data, width, height) {
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let area = 0;
  const px = data.data;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      if (px[i] < 245 || px[i + 1] < 245 || px[i + 2] < 245) {
        area += 4;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return null;
  return { minX, minY, maxX, maxY, area };
}

/**
 * Mage brought the figure back when the edit spans most of the frame in both
 * directions. A piece shown larger than its cut, on a white field, stays.
 * @param {{ widthFrac?: number, heightFrac?: number }|null|undefined} bounds
 */
export function clothingEditRedrawsTheBody(bounds) {
  if (!bounds) return false;
  return bounds.widthFrac > 0.55 && bounds.heightFrac > 0.72;
}

/**
 * Mage drew a person into the piece. The slot cut stays on screen.
 * A larger plate or belt on white does not count: those edits add almost no skin.
 * @param {{ skin?: number }|null|undefined} edit
 * @param {{ skin?: number }|null|undefined} [cut]
 */
export function clothingEditDrawsAPerson(edit, cut) {
  const editSkin = Number(edit?.skin) || 0;
  const cutSkin = Number(cut?.skin) || 0;
  if (cut) return editSkin > cutSkin + 2000;
  return editSkin > 8000;
}

/**
 * The cut and the Mage edit both stay. The mesh receives only the one that
 * is still the clothing piece. A redraw or a drawn person keeps the cut.
 * @param {{ slotViewFile: File, editFile: File, editBounds: object, cutBounds: object, editUrl: string, editJobId: string|null }} choice
 */
export function forwardClothingPieceImage(choice) {
  const reject =
    clothingEditRedrawsTheBody(choice.editBounds) ||
    clothingEditDrawsAPerson(choice.editBounds, choice.cutBounds);
  const versions = [
    { kind: 'slot-view', selected: reject },
    {
      kind: 'mage',
      imageUrl: choice.editUrl,
      jobId: choice.editJobId || null,
      selected: !reject,
      rejected: reject,
    },
  ];
  if (reject) {
    const imageUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(choice.slotViewFile)
        : '';
    return {
      imageFile: choice.slotViewFile,
      imageUrl,
      jobId: null,
      rejectedEditJobId: choice.editJobId || null,
      imageSource: 'slot-view',
      imageVersions: versions,
    };
  }
  return {
    imageFile: choice.editFile,
    imageUrl: choice.editUrl,
    jobId: choice.editJobId || null,
    imageSource: 'clothed-preview',
    imageVersions: versions,
  };
}

/**
 * @param {File} imageFile
 * @returns {Promise<{ area: number, widthFrac: number, heightFrac: number }|null>}
 */
export async function clothingImageContentArea(imageFile) {
  if (!imageFile || typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    return 0;
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(imageFile);
  } catch {
    return 0;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return 0;
    ctx.drawImage(bitmap, 0, 0);
    const frame = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const bounds = contentBounds(frame, bitmap.width, bitmap.height);
    if (!bounds) return null;
    let skin = 0;
    const px = frame.data;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      if (r >= 245 && g >= 245 && b >= 245) continue;
      if (r > 90 && g > 60 && b < r - 15 && r > b) skin += 1;
    }
    return {
      area: bounds.area,
      widthFrac: (bounds.maxX - bounds.minX) / bitmap.width,
      heightFrac: (bounds.maxY - bounds.minY) / bitmap.height,
      skin,
    };
  } catch {
    return 0;
  } finally {
    try {
      bitmap.close?.();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Keep the slot's pixels in place and paint the rest white.
 * Outside the browser, or when this slot uses the whole preview, the file is unchanged.
 * @param {File} imageFile
 * @param {string} slot
 * @param {string} [label]
 * @returns {Promise<File>}
 */
export async function maskClothingSlotView(imageFile, slot, label = '') {
  const rects = clothingSlotViewRects(slot, label);
  if (!rects || !imageFile || typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    return imageFile;
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(imageFile);
  } catch {
    return imageFile;
  }
  try {
    const { width, height } = bitmap;
    const sample = document.createElement('canvas');
    sample.width = width;
    sample.height = height;
    const sampleCtx = sample.getContext('2d', { willReadFrequently: true });
    if (!sampleCtx) return imageFile;
    sampleCtx.drawImage(bitmap, 0, 0);
    const frame = sampleCtx.getImageData(0, 0, width, height);
    const bounds = contentBounds(frame, width, height);
    if (!bounds) return imageFile;
    const bw = bounds.maxX - bounds.minX;
    const bh = bounds.maxY - bounds.minY;
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    if (!ctx) return imageFile;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    rects.forEach((rect) => {
      const x0 = Math.max(0, bounds.minX + Math.round(bw * rect.x));
      const y0 = Math.max(0, bounds.minY + Math.round(bh * rect.y));
      const x1 = Math.min(width, bounds.minX + Math.round(bw * (rect.x + rect.w)));
      const y1 = Math.min(height, bounds.minY + Math.round(bh * (rect.y + rect.h)));
      if (x1 - x0 < 2 || y1 - y0 < 2) return;
      ctx.drawImage(bitmap, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    });
    if (slot === 'Head' || slot === 'Hair') {
      const painted = ctx.getImageData(0, 0, width, height);
      const d = painted.data;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        if (r > 90 && g > 60 && b < r - 15 && r > b) {
          d[i] = 255;
          d[i + 1] = 255;
          d[i + 2] = 255;
        }
      }
      ctx.putImageData(painted, 0, 0);
    }
    const blob = await new Promise((resolve, reject) => {
      out.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
    });
    const baseName = (imageFile.name || 'preview').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}_${String(slot || 'slot').toLowerCase()}_view.png`, {
      type: 'image/png',
      lastModified: Date.now(),
    });
  } catch {
    return imageFile;
  } finally {
    try {
      bitmap.close?.();
    } catch {
      /* ignore */
    }
  }
}
