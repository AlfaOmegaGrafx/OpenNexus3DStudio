import { describe, expect, it } from 'vitest';
import { gaussianFitLeavesRigAlone } from '../library/splatSkinDriver.js';

describe('gaussian fit', () => {
  it('leaves the standing VRM where it is', () => {
    expect(gaussianFitLeavesRigAlone()).toBe(true);
  });
});
