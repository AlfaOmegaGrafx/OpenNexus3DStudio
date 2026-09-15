import { describe, expect, it, beforeEach } from 'vitest';
import {
  getStudioRouteVisible,
  setStudioRouteVisible,
  subscribeStudioRouteVisible,
} from '../library/studioRouteVisibility.js';

describe('studioRouteVisibility', () => {
  beforeEach(() => {
    setStudioRouteVisible(true);
  });

  it('notifies subscribers when visibility flips', () => {
    const seen = [];
    const unsub = subscribeStudioRouteVisible((v) => seen.push(v));
    setStudioRouteVisible(false);
    setStudioRouteVisible(false); // no-op
    setStudioRouteVisible(true);
    unsub();
    setStudioRouteVisible(false);
    expect(seen).toEqual([false, true]);
    expect(getStudioRouteVisible()).toBe(false);
  });
});
