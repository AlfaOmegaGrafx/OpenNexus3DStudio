import { describe, expect, it } from 'vitest';
import {
  clothingEditDrawsAPerson,
  clothingEditRedrawsTheBody,
  clothingPieceUsesMageSplit,
  clothingSlotViewRects,
  forwardClothingPieceImage,
} from '../library/clothingSlotView.js';

describe('clothingSlotView', () => {
  it('leaves the coat on the whole preview and cuts shin plates to the lower legs', () => {
    expect(clothingSlotViewRects('Chest', 'circuit-print coat')).toBeNull();
    const plates = clothingSlotViewRects('Legs', 'chrome shin guards');
    expect(plates).toHaveLength(2);
    expect(plates[0].y).toBeGreaterThan(0.7);
    expect(plates[0].y + plates[0].h).toBeLessThan(0.9);
    const pants = clothingSlotViewRects('Legs', 'black cargo pants');
    expect(pants).toHaveLength(1);
    expect(pants[0].h).toBeGreaterThan(0.3);
  });

  it('treats a Mage result that grew into the whole body as a redraw', () => {
    expect(clothingEditRedrawsTheBody({ widthFrac: 0.8, heightFrac: 0.9 })).toBe(true);
    expect(clothingEditRedrawsTheBody({ widthFrac: 0.35, heightFrac: 0.8 })).toBe(false);
  });

  it('keeps the slot cut when Mage draws a person, and sends that cut to the mesh', () => {
    expect(clothingEditDrawsAPerson({ skin: 30000 }, { skin: 11 })).toBe(true);
    expect(clothingEditDrawsAPerson({ skin: 42 }, { skin: 0 })).toBe(false);
    const cut = new File(['cut'], 'cut.png', { type: 'image/png' });
    const edit = new File(['edit'], 'edit.png', { type: 'image/png' });
    const forward = forwardClothingPieceImage({
      slotViewFile: cut,
      editFile: edit,
      editBounds: { skin: 30000, widthFrac: 0.37, heightFrac: 0.42 },
      cutBounds: { skin: 11, widthFrac: 0.11, heightFrac: 0.02 },
      editUrl: '/api/v1/system/jobs/mage-face/download',
      editJobId: 'mage-face',
    });
    expect(forward.imageFile).toBe(cut);
    expect(forward.imageSource).toBe('slot-view');
    expect(forward.rejectedEditJobId).toBe('mage-face');
    expect(forward.imageVersions.find((v) => v.kind === 'mage').rejected).toBe(true);
    expect(forward.imageVersions.find((v) => v.selected).kind).toBe('slot-view');
    const kept = forwardClothingPieceImage({
      slotViewFile: cut,
      editFile: edit,
      editBounds: { skin: 40, widthFrac: 0.5, heightFrac: 0.62 },
      cutBounds: { skin: 0, widthFrac: 0.2, heightFrac: 0.1 },
      editUrl: '/api/v1/system/jobs/mage-plates/download',
      editJobId: 'mage-plates',
    });
    expect(kept.imageFile).toBe(edit);
    expect(kept.jobId).toBe('mage-plates');
  });

  it('keeps sneakers and the necklace on Krea, and the coat, belt, gloves, and shin guards on Mage', () => {
    expect(clothingPieceUsesMageSplit('Shoes')).toBe(false);
    expect(clothingPieceUsesMageSplit('Neck')).toBe(false);
    expect(clothingPieceUsesMageSplit('Chest')).toBe(true);
    expect(clothingPieceUsesMageSplit('Hands')).toBe(true);
    expect(clothingPieceUsesMageSplit('Waist')).toBe(true);
    expect(clothingPieceUsesMageSplit('Legs')).toBe(true);
    expect(clothingPieceUsesMageSplit('Head')).toBe(false);
    expect(clothingPieceUsesMageSplit('Hair')).toBe(false);
    expect(clothingPieceUsesMageSplit('Body')).toBe(false);
  });

  it('places the belt, the necklace, and the gloves on their own windows', () => {
    expect(clothingSlotViewRects('Waist', 'utility belt')[0].h).toBeLessThan(0.09);
    expect(clothingSlotViewRects('Neck', 'collar necklace')[0].h).toBeLessThan(0.08);
    expect(clothingSlotViewRects('Hands', 'techno gloves')).toHaveLength(2);
    expect(clothingSlotViewRects('Shoes', 'high-top sneakers')).toHaveLength(2);
    const visor = clothingSlotViewRects('Head', 'visor cap')[0];
    expect(visor.y).toBeGreaterThan(0.07);
    expect(visor.y + visor.h).toBeLessThan(0.12);
    const hair = clothingSlotViewRects('Hair', 'locs')[0];
    expect(hair.y + hair.h).toBeLessThanOrEqual(0.07);
  });
});
