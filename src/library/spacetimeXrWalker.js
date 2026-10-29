/**
 * Space-Time XR walker — VRM load/dispose (heavy). Placement/snap → spacetimeXrWalkerSnap.js.
 */
import * as THREE from 'three';
import { VRMLoader } from './vrmLoader.js';
import { applySpacetimePbrMaterialFix } from './spacetimeFabricScene.js';
import { getSkinnedDisplayWorldBounds } from './rigBoneUtils.js';

export {
  SPACETIME_WALKER_STANDOFF_M,
  embodySpacetimeWalkerThirdPerson,
  orientSpacetimeWalkerToView,
  placeSpacetimeWalkerAtFabricCenter,
  placeSpacetimeWalkerAtViewportTarget,
  placeSpacetimeWalkerStandoff,
  snapSpacetimeWalkerToWalkSurface,
  tickSpacetimeWalkerGroundFollow,
} from './spacetimeXrWalkerSnap.js';

/** sessionStorage blob/object URL from main OpenNexus Import */
export const SPACETIME_XR_VRM_SESSION_KEY = 'opennexus.spacetimeXrVrmUrl';

/** ~5′11″ standing height (OpenNexus immersive parity). */
export const SPACETIME_WALKER_TARGET_HEIGHT_M = 1.8;

/**
 * @param {URLSearchParams} searchParams
 * @returns {string}
 */
export function resolveSpacetimeWalkerVrmSource(searchParams) {
  const direct = searchParams?.get?.('vrmUrl') || searchParams?.get?.('vrm') || '';
  if (direct) return direct.trim();

  const useMain =
    searchParams?.get?.('useMainAvatar') === '1' ||
    searchParams?.get?.('mainAvatar') === '1';
  if (!useMain) return '';

  try {
    return sessionStorage.getItem(SPACETIME_XR_VRM_SESSION_KEY) || '';
  } catch {
    return '';
  }
}

/**
 * @param {File|Blob|string} source
 */
export function rememberSpacetimeWalkerVrm(source) {
  if (typeof source === 'string' && source.length > 0) {
    try {
      sessionStorage.setItem(SPACETIME_XR_VRM_SESSION_KEY, source);
    } catch {
      /* ignore quota */
    }
    return source;
  }
  if (!(source instanceof Blob)) return null;

  try {
    const prev = sessionStorage.getItem(SPACETIME_XR_VRM_SESSION_KEY);
    if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev);
    const url = URL.createObjectURL(source);
    sessionStorage.setItem(SPACETIME_XR_VRM_SESSION_KEY, url);
    return url;
  } catch {
    return null;
  }
}

/**
 * @param {THREE.Object3D} scene
 * @param {number} targetHeightM
 */
export function scaleSpacetimeWalkerToHeight(scene, targetHeightM = SPACETIME_WALKER_TARGET_HEIGHT_M) {
  if (!scene) return 1;
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (box.isEmpty()) return 1;
  const height = box.getSize(new THREE.Vector3()).y;
  if (height < 0.01) return 1;
  const scale = targetHeightM / height;
  scene.scale.multiplyScalar(scale);
  return scale;
}

/**
 * Lowest world Y of the visible body. Skinned soles sit below the bind-pose box,
 * which left the VRM through the capsule walk surface while the root stayed on it.
 * @param {THREE.Object3D} scene
 * @returns {number|null}
 */
function walkerBodyMinY(scene) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  let minY = box.isEmpty() ? null : box.min.y;
  scene.traverse((child) => {
    if (!child.isSkinnedMesh) return;
    const skinned = getSkinnedDisplayWorldBounds(child);
    if (skinned.isEmpty()) return;
    minY = minY == null ? skinned.min.y : Math.min(minY, skinned.min.y);
  });
  return minY;
}

/**
 * @param {THREE.Object3D} scene
 */
export function anchorSpacetimeWalkerFeetToFloor(scene) {
  if (!scene) return 0;
  const minY = walkerBodyMinY(scene);
  if (minY == null) return 0;
  const lift = -minY;
  scene.position.y += lift;
  return lift;
}

/**
 * @param {THREE.Group} playerRoot
 * @param {File|string} source
 */
export async function loadSpacetimeWalkerVrm(playerRoot, source) {
  if (!playerRoot || !source) return null;

  const loader = new VRMLoader();
  const vrm = await loader.loadVRM(source, {
    passthrough: true,
    normalize: false,
    addDefaultMaterials: false,
    processBlendShapes: true,
    setupBones: false,
    allowMissingHumanoidBones: true,
  });

  const scene = vrm?.scene;
  if (!scene) throw new Error('VRM load returned no scene');

  scene.name = scene.name || 'SpacetimeWalkerVrm';
  scene.userData.vrm = vrm;
  applySpacetimePbrMaterialFix(scene);
  scaleSpacetimeWalkerToHeight(scene);
  anchorSpacetimeWalkerFeetToFloor(scene);

  scene.traverse((child) => {
    child.frustumCulled = false;
  });

  playerRoot.clear();
  playerRoot.add(scene);
  seatSpacetimeWalkerSoles(vrm);
  // Do not force-hide: remotes must stay visible. Local callers set visibility
  // (playerRoot starts hidden; reloadWalker / spawn turns it on).

  console.info('[spacetime-xr] walker VRM loaded', {
    name: vrm.meta?.name || scene.name,
    heightM: SPACETIME_WALKER_TARGET_HEIGHT_M,
  });

  return { vrm, scene };
}

const _soleWorld = new THREE.Vector3();
const _rootWorld = new THREE.Vector3();

/**
 * Soles sit on the walker root. Bind-pose boxes miss the deformed foot, so the
 * VRM stays through the capsule deck while the root is already on the hit.
 * @param {import('@pixiv/three-vrm').VRM|null|undefined} vrm
 */
export function seatSpacetimeWalkerSoles(vrm) {
  const scene = vrm?.scene;
  const root = scene?.parent;
  if (!scene || !root) return 0;

  scene.updateMatrixWorld(true);
  root.updateMatrixWorld(true);
  root.getWorldPosition(_rootWorld);

  let soleY = null;
  const humanoid = vrm.humanoid;
  if (humanoid?.getNormalizedBoneNode) {
    for (const name of ['leftToes', 'rightToes', 'leftFoot', 'rightFoot']) {
      const node = humanoid.getNormalizedBoneNode(name);
      if (!node) continue;
      node.updateWorldMatrix(true, false);
      node.getWorldPosition(_soleWorld);
      soleY = soleY == null ? _soleWorld.y : Math.min(soleY, _soleWorld.y);
    }
  }
  const skinnedMin = walkerBodyMinY(scene);
  if (skinnedMin != null) soleY = soleY == null ? skinnedMin : Math.min(soleY, skinnedMin);
  if (soleY == null) return 0;

  const lift = _rootWorld.y - soleY;
  if (!Number.isFinite(lift) || Math.abs(lift) < 0.01 || Math.abs(lift) > 3) return 0;
  scene.position.y += lift;
  return lift;
}

export function tickSpacetimeWalkerVrm(vrm, deltaSeconds) {
  if (!vrm) return;
  try {
    vrm.update?.(deltaSeconds);
  } catch {
    /* optional spring bones */
  }
  seatSpacetimeWalkerSoles(vrm);
}

/**
 * @param {THREE.Group} playerRoot
 */
/**
 * Hang one Clothing Studio avatar piece on a walker. Does not replace the body.
 * An empty source removes that slot.
 * @param {THREE.Object3D} hostScene
 * @param {string} source
 * @param {string} slot
 */
export async function attachSpacetimeWearVrm(hostScene, source, slot) {
  if (!hostScene || !slot) return null;
  const name = `presence-wear-${slot}`;
  if (!hostScene.userData.presenceWearSeq) hostScene.userData.presenceWearSeq = {};
  const seq = (hostScene.userData.presenceWearSeq[slot] || 0) + 1;
  hostScene.userData.presenceWearSeq[slot] = seq;
  const previous = hostScene.getObjectByName(name);
  if (previous) hostScene.remove(previous);
  if (!source) return null;

  const loader = new VRMLoader();
  const vrm = await loader.loadVRM(source, {
    passthrough: true,
    normalize: false,
    addDefaultMaterials: false,
    processBlendShapes: false,
    setupBones: false,
    allowMissingHumanoidBones: true,
  });
  if (hostScene.userData.presenceWearSeq[slot] !== seq) return null;
  const scene = vrm?.scene;
  if (!scene) return null;
  scene.name = name;
  scene.userData.presenceWearSlot = slot;
  scene.traverse((child) => {
    child.frustumCulled = false;
  });
  hostScene.add(scene);
  return vrm;
}

export function disposeSpacetimeWalkerVrm(playerRoot) {
  if (!playerRoot) return;
  playerRoot.traverse((child) => {
    if (child.isMesh) {
      child.geometry?.dispose?.();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) mat?.dispose?.();
    }
  });
  playerRoot.clear();
}
