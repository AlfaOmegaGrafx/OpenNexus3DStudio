/**
 * Shared XR thumbstick axis helpers (Galaxy XR / Quest gamepad layouts).
 */

const DEADZONE = 0.15;

/**
 * @param {import('./sceneManagerXrInput.js').XrPointerState|null|undefined} pointer
 */
export function readLeftThumbstickAxes(pointer) {
  if (!pointer || pointer.handedness !== 'left') return { x: 0, y: 0 };
  const axes = pointer.axes || [];
  if (axes.length >= 4) {
    return { x: axes[2] ?? 0, y: axes[3] ?? 0 };
  }
  if (axes.length >= 2) {
    return { x: axes[0] ?? 0, y: axes[1] ?? 0 };
  }
  return { x: 0, y: 0 };
}

/**
 * @param {import('./sceneManagerXrInput.js').XrPointerState|null|undefined} pointer
 */
export function readRightThumbstickAxes(pointer) {
  if (!pointer || pointer.handedness !== 'right') return { x: 0, y: 0 };
  const axes = pointer.axes || [];
  if (axes.length >= 4) {
    return { x: axes[2] ?? 0, y: axes[3] ?? 0 };
  }
  if (axes.length >= 2) {
    return { x: axes[0] ?? 0, y: axes[1] ?? 0 };
  }
  return { x: 0, y: 0 };
}

export function applyDeadzone(value) {
  return Math.abs(value) < DEADZONE ? 0 : value;
}

/**
 * Right trigger pull (0–1) — Galaxy / Quest button 0.
 * @param {import('./sceneManagerXrInput.js').XrPointerState|null|undefined} pointer
 */
export function readControllerTrigger(pointer) {
  const gp = pointer?.inputSource?.gamepad;
  const trigger = gp?.buttons?.[0];
  if (!trigger) return 0;
  if (typeof trigger.value === 'number' && trigger.value > 0) {
    return Math.min(1, trigger.value);
  }
  return trigger.pressed ? 1 : 0;
}

/**
 * SpaceTime Host walk sprint — sneeze_engine_bridge.cpp:
 * rightTrigger > 0.45 → 4×; else leftTrigger > 0.45 → 2×; else 1×.
 * OpenNexus immersive + Space-Time XR match Host.
 */
export const XR_WALK_SPRINT_TRIGGER_MIN = 0.45;
export const XR_WALK_SPRINT_LEFT_MULT = 2.0;
export const XR_WALK_SPRINT_RIGHT_MULT = 4.0;

/**
 * @param {number} leftTrigger 0–1
 * @param {number} rightTrigger 0–1
 * @returns {number} speed multiplier
 */
export function resolveXrWalkSprintMultiplier(leftTrigger, rightTrigger) {
  const right = Number(rightTrigger) || 0;
  const left = Number(leftTrigger) || 0;
  if (right > XR_WALK_SPRINT_TRIGGER_MIN) return XR_WALK_SPRINT_RIGHT_MULT;
  if (left > XR_WALK_SPRINT_TRIGGER_MIN) return XR_WALK_SPRINT_LEFT_MULT;
  return 1;
}

/** Stick tilted back (teleport aim) — negative Y on Galaxy XR after user-facing invert. */
export function isThumbstickTeleportAim(stickY, stickX = 0) {
  const y = applyDeadzone(-stickY);
  const x = applyDeadzone(stickX);
  return y > 0 && y >= Math.abs(x);
}
