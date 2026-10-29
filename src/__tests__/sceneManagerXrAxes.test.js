import { describe, expect, it } from 'vitest';
import {
  applyDeadzone,
  isThumbstickTeleportAim,
  readRightThumbstickAxes,
  resolveXrWalkSprintMultiplier,
  XR_WALK_SPRINT_LEFT_MULT,
  XR_WALK_SPRINT_RIGHT_MULT,
} from '../library/sceneManagerXrAxes.js';

describe('sceneManagerXrAxes', () => {
  it('reads right thumbstick from gamepad layout', () => {
    const axes = readRightThumbstickAxes({
      handedness: 'right',
      axes: [0, 0, 0.5, 0.8],
    });
    expect(axes.x).toBe(0.5);
    expect(axes.y).toBe(0.8);
  });

  it('detects teleport aim when stick is pushed down/forward', () => {
    expect(isThumbstickTeleportAim(0.7, 0.1)).toBe(true);
    expect(isThumbstickTeleportAim(0.1, 0.7)).toBe(false);
    expect(isThumbstickTeleportAim(0.05, 0)).toBe(false);
  });

  it('zeros values inside deadzone', () => {
    expect(applyDeadzone(0.05)).toBe(0);
    expect(applyDeadzone(0.5)).toBe(0.5);
  });

  it('matches SpaceTime Host walk sprint (L=2× / R=4×, threshold 0.45)', () => {
    expect(resolveXrWalkSprintMultiplier(0, 0)).toBe(1);
    expect(resolveXrWalkSprintMultiplier(0.4, 0)).toBe(1);
    expect(resolveXrWalkSprintMultiplier(0.46, 0)).toBe(XR_WALK_SPRINT_LEFT_MULT);
    expect(resolveXrWalkSprintMultiplier(0, 0.46)).toBe(XR_WALK_SPRINT_RIGHT_MULT);
    // Right wins when both pressed (Host else-if order).
    expect(resolveXrWalkSprintMultiplier(1, 1)).toBe(XR_WALK_SPRINT_RIGHT_MULT);
    expect(XR_WALK_SPRINT_LEFT_MULT).toBe(2);
    expect(XR_WALK_SPRINT_RIGHT_MULT).toBe(4);
  });
});
