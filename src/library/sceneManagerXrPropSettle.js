/**
 * Lightweight post-drop settle for SceneManager `/` Enter VR.
 * SceneManager-native gravity + floor/collider raycast — no Havok / IWSDK World.
 * Does not change grab button maps or stick axes.
 */
import * as THREE from './three.js';
import { queryWorldColliderSurfaceY } from './sceneManagerXrWorldCollider.js';

const GRAVITY = -9.8;
const MAX_FALL_SECONDS = 4;
const SETTLE_EPSILON = 0.002;

const _box = new THREE.Box3();
const _worldPos = new THREE.Vector3();

/**
 * @param {THREE.Object3D} object
 * @returns {number} distance from object origin to bottom (world units)
 */
function objectBottomOffset(object) {
  _box.setFromObject(object);
  if (_box.isEmpty()) return 0.05;
  object.getWorldPosition(_worldPos);
  return Math.max(0.01, _worldPos.y - _box.min.y);
}

/**
 * @param {import('./sceneManager.js').SceneManager} sceneManager
 * @param {THREE.Object3D} object
 * @returns {number}
 */
function resolveFloorY(sceneManager, object) {
  object.getWorldPosition(_worldPos);
  const colliderY = queryWorldColliderSurfaceY(
    sceneManager,
    _worldPos.x,
    _worldPos.z,
    Math.max(_worldPos.y + 2, 8),
  );
  if (colliderY != null && Number.isFinite(colliderY)) {
    return colliderY;
  }
  const rigY = sceneManager?.xrLocomotionRig?.position?.y;
  return Number.isFinite(rigY) ? Number(rigY) : 0;
}

export class SceneManagerXrPropSettle {
  /**
   * @param {import('./sceneManager.js').SceneManager} sceneManager
   */
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    /** @type {{ object: THREE.Object3D, velocityY: number, elapsed: number, bottomOffset: number }[]} */
    this._falling = [];
  }

  reset() {
    this._falling.length = 0;
  }

  /**
   * @param {THREE.Object3D|null|undefined} object
   */
  onReleased(object) {
    if (!object || object.userData?.xrSettle === false) return;
    // Skip if another hand still holds it.
    const grabs = this.sceneManager?.xrInteraction?.grab?.activeGrabs;
    if (grabs) {
      for (const grab of grabs.values()) {
        if (grab?.object === object) return;
      }
    }
    // Replace any prior settle for the same object.
    this._falling = this._falling.filter((entry) => entry.object !== object);
    this._falling.push({
      object,
      velocityY: 0,
      elapsed: 0,
      bottomOffset: objectBottomOffset(object),
    });
  }

  /**
   * @param {number} deltaSeconds
   */
  update(deltaSeconds) {
    if (!this._falling.length) return;
    const dt = Math.min(0.05, Math.max(0, deltaSeconds || 0));
    if (dt <= 0) return;

    const remaining = [];
    for (const entry of this._falling) {
      const { object } = entry;
      if (!object?.parent) continue;

      entry.elapsed += dt;
      entry.velocityY += GRAVITY * dt;
      object.position.y += entry.velocityY * dt;

      object.updateMatrixWorld(true);
      object.getWorldPosition(_worldPos);
      const floorY = resolveFloorY(this.sceneManager, object);
      const targetLocalY =
        object.position.y + (floorY + entry.bottomOffset - _worldPos.y);

      if (
        object.position.y <= targetLocalY + SETTLE_EPSILON ||
        entry.elapsed >= MAX_FALL_SECONDS
      ) {
        object.position.y = targetLocalY;
        object.updateMatrixWorld(true);
        continue;
      }
      remaining.push(entry);
    }
    this._falling = remaining;
  }
}
