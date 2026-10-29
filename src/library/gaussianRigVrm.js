/**
 * Gaussian rig VRMs are authored with the pelvis on the floor and the face
 * turned away from the camera. Normal VRM imports already stand and face
 * correctly, and this file does not change that path.
 */
import * as THREE from './three.js';

/**
 * A rig whose mesh is centered on the pelvis, so the feet are below the floor.
 * A VRM that already stands (feet near y = 0) does not match.
 * @param {number} minY
 * @param {number} maxY
 * @returns {boolean}
 */
export function isGaussianRigFloorPose(minY, maxY) {
  const height = maxY - minY;
  const centerY = (maxY + minY) / 2;
  return minY < -0.2 && height > 0.6 && centerY < height * 0.35;
}

/**
 * Eyeballs sit on the far side of the body after the normal VRM turn.
 * A rig whose eyes already point toward the camera is left as it is.
 * @param {import('three').Object3D} scene
 * @param {import('three').Box3} box
 * @returns {boolean}
 */
export function gaussianEyesFaceAway(scene, box) {
  const centerZ = (box.min.z + box.max.z) / 2;
  let sum = 0;
  let count = 0;
  scene.traverse((obj) => {
    if (!obj.isMesh || !/eyeball/i.test(obj.name || '')) return;
    const pos = obj.geometry?.attributes?.position;
    if (!pos) return;
    const e = obj.matrixWorld.elements;
    for (let i = 0; i < pos.count; i += 16) {
      sum += e[2] * pos.getX(i) + e[6] * pos.getY(i) + e[10] * pos.getZ(i) + e[14];
      count += 1;
    }
  });
  if (!count) return true;
  return sum / count < centerZ - 0.01;
}

/**
 * Turn the gaussian rig to the camera and put its feet on the floor.
 * Returns false for a VRM that already stands, without moving it.
 * Call this after the normal VRM import turn. That turn is not changed here.
 * @param {import('three').Object3D} scene
 * @returns {boolean}
 */
/**
 * A player gaussian is already on screen. The VRM is its rig, so the cloud stays.
 * A world splat is left alone. A VRM that is not skinned does not keep the cloud.
 * @param {import('three').Object3D|null|undefined} current
 * @param {boolean} incomingIsSkinnedVrm
 * @returns {import('three').Object3D|null}
 */
export function retainPlayerGaussianForVrm(current, incomingIsSkinnedVrm) {
  if (!incomingIsSkinnedVrm) return null;
  if (!current?.userData?.isGaussianSplat || current.userData.isWorldEnvironment) return null;
  return current;
}

export function placeGaussianRigVrm(scene) {
  if (!scene?.userData?.vrm || scene.userData.gaussianRigPlaced) return false;
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (box.isEmpty() || !isGaussianRigFloorPose(box.min.y, box.max.y)) return false;
  if (gaussianEyesFaceAway(scene, box)) {
    scene.rotation.y += Math.PI;
    scene.updateMatrixWorld(true);
  }
  const standing = new THREE.Box3().setFromObject(scene);
  if (Number.isFinite(standing.min.y) && standing.min.y < -0.001) {
    scene.position.y -= standing.min.y;
  }
  scene.userData.gaussianRigPlaced = true;
  scene.updateMatrixWorld(true);
  return true;
}
