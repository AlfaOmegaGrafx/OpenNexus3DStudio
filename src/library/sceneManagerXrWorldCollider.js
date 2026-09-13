/**
 * Shared world-collider queries for SceneManager `/` Enter VR.
 * Reuses `sceneManager.worldColliderMesh` (already loaded from world packages).
 * Does not change controller / stick mappings.
 */
import * as THREE from './three.js';
import { hasWorldLocomotionCollider } from './worldLayerArchitecture.js';

const _down = new THREE.Vector3(0, -1, 0);
const _origin = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _hits = [];

/**
 * @param {import('./sceneManager.js').SceneManager|null|undefined} sceneManager
 * @returns {THREE.Object3D[]}
 */
export function getWorldColliderRaycastTargets(sceneManager) {
  const root = sceneManager?.worldColliderMesh;
  if (!root) return [];
  /** @type {THREE.Object3D[]} */
  const meshes = [];
  root.traverse((child) => {
    if (child.isMesh) meshes.push(child);
  });
  return meshes;
}

/**
 * Downward raycast onto the world locomotion collider.
 * @param {import('./sceneManager.js').SceneManager|null|undefined} sceneManager
 * @param {number} x
 * @param {number} z
 * @param {number} [fromY]
 * @returns {number|null} surface Y in world space
 */
export function queryWorldColliderSurfaceY(sceneManager, x, z, fromY = 50) {
  if (!hasWorldLocomotionCollider(sceneManager)) return null;
  const targets = getWorldColliderRaycastTargets(sceneManager);
  if (!targets.length) return null;

  _origin.set(x, fromY, z);
  _raycaster.set(_origin, _down);
  _raycaster.far = fromY + 50;
  _hits.length = 0;
  const hits = _raycaster.intersectObjects(targets, false);
  if (!hits.length) return null;
  return hits[0].point.y;
}

/**
 * Ray vs collider meshes (first hit). Falls back to null when no collider.
 * @param {import('./sceneManager.js').SceneManager|null|undefined} sceneManager
 * @param {THREE.Ray} ray
 * @param {THREE.Vector3} out
 * @returns {boolean}
 */
export function raycastWorldCollider(sceneManager, ray, out) {
  if (!hasWorldLocomotionCollider(sceneManager)) return false;
  const targets = getWorldColliderRaycastTargets(sceneManager);
  if (!targets.length) return false;

  _raycaster.set(ray.origin, ray.direction);
  _raycaster.far = 40;
  const hits = _raycaster.intersectObjects(targets, false);
  if (!hits.length) return false;
  out.copy(hits[0].point);
  return true;
}
