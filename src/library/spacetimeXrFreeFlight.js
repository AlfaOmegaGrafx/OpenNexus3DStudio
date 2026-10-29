/**
 * Space-Time XR free-flight — Host parity (`!g_in_scene` in sneeze_engine_bridge).
 *
 * Fabric floats on headset look (locomotion rig + offX/Y/Z). Dual triggers:
 * hands apart zoom in, together zoom out; both hands up/down slide height;
 * both hands left/right slide laterally. One trigger: yaw. Open palm leaves God mode.
 */
import { readTriggerPressed } from './sceneManagerXrGamepadButtons.js';

const TRIGGER_ON = 0.45;
const ZOOM_GAIN = 12;
const SLIDE_GAIN = 12;
const YAW_GAIN = 2.4;
const MAX_STEP = 0.4;

/**
 * @param {import('./sceneManagerXrInput.js').XrPointerState[]} pointers
 */
function readTriggers(pointers, pinch = null) {
  const left = pointers.find((p) => p.handedness === 'left') || null;
  const right = pointers.find((p) => p.handedness === 'right') || null;
  const leftOn =
    !!pinch?.left ||
    (!!left?.connected &&
      (readTriggerPressed(left.inputSource) ||
        (left.inputSource?.gamepad?.buttons?.[0]?.value ?? 0) > TRIGGER_ON));
  const rightOn =
    !!pinch?.right ||
    (!!right?.connected &&
      (readTriggerPressed(right.inputSource) ||
        (right.inputSource?.gamepad?.buttons?.[0]?.value ?? 0) > TRIGGER_ON));
  return { left, right, leftOn, rightOn };
}

export class SpacetimeXrFreeFlight {
  /**
   * @param {{ locomotionRig: import('three').Group, camera: import('three').Camera }} ctx
   */
  constructor(ctx) {
    this.locomotionRig = ctx.locomotionRig;
    this.camera = ctx.camera;
    /** @type {boolean} */
    this.active = true;
    this._heldBoth = false;
    this._heldOne = false;
    this._oneHand = -1;
    this._sep0 = 0;
    this._midX0 = 0;
    this._midY0 = 0;
    this._midZ0 = 0;
    this._oneX0 = 0;
    this._oneZ0 = 0;
  }

  reset() {
    this.active = true;
    this._heldBoth = false;
    this._heldOne = false;
    this._oneHand = -1;
  }

  /** Y / DropIntoSceneWalk — leave free-flight for floor walk. */
  dropIntoScene() {
    this.active = false;
    this._heldBoth = false;
    this._heldOne = false;
  }

  /**
   * @param {number} deltaSeconds
   * @param {import('./sceneManagerXrInput.js').XrPointerState[]} pointers
   */
  update(deltaSeconds, pointers, pinch = null) {
    if (!this.active || !this.locomotionRig) return;

    const { left, right, leftOn, rightOn } = readTriggers(pointers, pinch);
    const dt = Math.min(0.1, Math.max(0, deltaSeconds || 0.016));
    const cam = this.camera;
    const rig = this.locomotionRig;

    // Head-relative right in XZ (Y-up WebXR).
    const yaw = cam?.rotation?.y ?? rig.rotation.y;
    const headRightX = Math.cos(yaw);
    const headRightZ = -Math.sin(yaw);
    const lookX = -Math.sin(yaw);
    const lookZ = -Math.cos(yaw);

    if (leftOn && rightOn && left?.gripPosition && right?.gripPosition) {
      this._heldOne = false;
      const lx = left.gripPosition.x;
      const ly = left.gripPosition.y;
      const lz = left.gripPosition.z;
      const rx = right.gripPosition.x;
      const ry = right.gripPosition.y;
      const rz = right.gripPosition.z;
      const dx = lx - rx;
      const dz = lz - rz;
      const sep = Math.sqrt(dx * dx + dz * dz);
      const midX = 0.5 * (lx + rx);
      const midY = 0.5 * (ly + ry);
      const midZ = 0.5 * (lz + rz);
      if (!this._heldBoth) {
        this._heldBoth = true;
        this._sep0 = sep;
        this._midX0 = midX;
        this._midY0 = midY;
        this._midZ0 = midZ;
      } else {
        const dSep = sep - this._sep0;
        const dY = midY - this._midY0;
        const dRight =
          (midX - this._midX0) * headRightX + (midZ - this._midZ0) * headRightZ;
        this._sep0 = sep;
        this._midX0 = midX;
        this._midY0 = midY;
        this._midZ0 = midZ;
        if (Math.abs(dSep) < MAX_STEP) {
          const zoom = dSep * ZOOM_GAIN;
          rig.position.x += lookX * zoom;
          rig.position.z += lookZ * zoom;
        }
        if (Math.abs(dY) < MAX_STEP) {
          // Hands up slides the scene up (camera down) — Host parity.
          rig.position.y -= dY * SLIDE_GAIN;
        }
        if (Math.abs(dRight) < MAX_STEP) {
          const sceneRightX = Math.sin(yaw);
          const sceneRightZ = Math.cos(yaw);
          rig.position.x -= sceneRightX * dRight * SLIDE_GAIN;
          rig.position.z -= sceneRightZ * dRight * SLIDE_GAIN;
        }
      }
      return;
    }

    this._heldBoth = false;
    if (leftOn || rightOn) {
      const hand = leftOn ? 0 : 1;
      const grip = leftOn ? left?.gripPosition : right?.gripPosition;
      if (!grip) return;
      const hx = grip.x;
      const hz = grip.z;
      if (!this._heldOne || this._oneHand !== hand) {
        this._heldOne = true;
        this._oneHand = hand;
        this._oneX0 = hx;
        this._oneZ0 = hz;
      } else {
        const mx = hx - this._oneX0;
        const mz = hz - this._oneZ0;
        this._oneX0 = hx;
        this._oneZ0 = hz;
        const rightMove = mx * headRightX + mz * headRightZ;
        if (Math.abs(rightMove) < MAX_STEP) {
          rig.rotation.y += rightMove * YAW_GAIN * Math.max(dt * 60, 0.5);
        }
      }
      return;
    }

    this._heldOne = false;
  }
}
