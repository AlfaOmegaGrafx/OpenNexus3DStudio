/**
 * Hang a Spark splat cloud on a skeleton that is already in the scene.
 * The skeleton still comes from UniRig, Skin Tokens, or a VRM. This file only
 * copies that skeleton onto the splats.
 */
import { SplatSkinning, SplatSkinningMode } from '@sparkjsdev/spark';
import * as THREE from './three.js';
import { bindPointsToVertices } from './splatSkinBind.js';
import { findBoneByName, findHipsBone, findPrimarySkinnedMesh } from './rigBoneUtils.js';
import { alignSplatToSkeleton, splatArmHalfReach } from './splatRigAlign.js';
import { pinGaussianEyesToVrmEyes, vrmEyeBallsInSplatSpace } from './vrmGaussianHeadParts.js';

const MAX_BONES = 256;
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _bindInv = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _indices = new THREE.Vector4();
const _weights = new THREE.Vector4();
const _center = new THREE.Vector3();
const _color = new THREE.Color();

/**
 * Bind on the first frame the splat is in the scene, then follow the bones.
 * @param {import('@sparkjsdev/spark').SplatMesh} splat
 * @param {import('three').Object3D} skinnedRoot
 */
/**
 * The VRM already standing in the viewport is the pose. Fitting the gaussian
 * moves the cloud onto that skeleton. It does not slide the rig or scale its arms.
 */
export function gaussianFitLeavesRigAlone() {
  return true;
}

export function watchSplatSkin(splat, skinnedRoot) {
  if (!splat || !skinnedRoot || splat.userData?.isWorldEnvironment) return;
  const previous = splat.onFrame;
  let started = false;
  splat.onFrame = (frame) => {
    previous?.(frame);
    if (started || !splat.parent) return;
    started = true;
    // Paint the standing VRM and clear the loading screen before rewriting the cloud.
    // A failed bind is not tried again; retrying it every frame is what killed the page.
    const run = () => {
      try {
        attachSplatSkinning(splat, skinnedRoot);
      } catch (error) {
        console.warn('[Splat] skin bind failed:', error?.message || error);
      }
    };
    if (typeof setTimeout === 'function') setTimeout(run, 0);
    else run();
  };
}

/**
 * @param {import('@sparkjsdev/spark').SplatMesh} splat
 * @param {import('three').Object3D} skinnedRoot
 * @returns {import('@sparkjsdev/spark').SplatSkinning|null}
 */
export function attachSplatSkinning(splat, skinnedRoot) {
  const mesh = findPrimarySkinnedMesh(skinnedRoot);
  const skeleton = mesh?.skeleton;
  if (!mesh || !skeleton?.bones?.length) return null;

  splat.updateMatrixWorld(true);
  skinnedRoot.updateMatrixWorld(true);
  const centers = collectSplatCenters(splat);
  const pointCount = centers.length / 3;
  if (pointCount === 0) return null;

  const boneCount = Math.min(skeleton.bones.length, MAX_BONES);
  if (!gaussianFitLeavesRigAlone()) fitArmBonesToCloud(splat, skinnedRoot, centers);
  const aligned = alignCloudToBones(splat, skinnedRoot, centers);
  const posed = aligned?.points || centers;
  if (!gaussianFitLeavesRigAlone()) standOnFloor(splat, skinnedRoot);

  const finish = () => {
    try {
      bindSplatToRig(splat, skinnedRoot, posed, pointCount, boneCount, skeleton);
    } catch (error) {
      console.warn('[Splat] skin bind failed:', error?.message || error);
    }
  };
  if (aligned) writeAlignedSplats(splat, aligned.points, aligned.rotation, finish);
  else finish();
  return null;
}

const SPLAT_SLICE = 8192;

function bindSplatToRig(splat, skinnedRoot, posed, pointCount, boneCount, skeleton) {
  splat.updateMatrixWorld(true);
  skinnedRoot.updateMatrixWorld(true);
  const sampled = samplePoseMeshes(skinnedRoot, skeleton, splat.matrixWorld, boneCount);
  const bound = bindPointsToVertices(posed, sampled.vertices, sampled.bones, sampled.weights);
  pinGaussianEyesToVrmEyes(posed, bound, vrmEyeBallsInSplatSpace(skinnedRoot, splat.matrixWorld));
  splat.userData.splatAligned = true;

  const skinning = new SplatSkinning({
    mesh: splat,
    numSplats: pointCount,
    numBones: boneCount,
    mode: SplatSkinningMode.DUAL_QUATERNION,
  });
  let i = 0;
  const assign = () => {
    const end = Math.min(pointCount, i + SPLAT_SLICE);
    for (; i < end; i += 1) {
      const o = i * 4;
      _indices.set(bound.bones[o], bound.bones[o + 1], bound.bones[o + 2], bound.bones[o + 3]);
      _weights.set(bound.weights[o], bound.weights[o + 1], bound.weights[o + 2], bound.weights[o + 3]);
      skinning.setSplatBones(i, _indices, _weights);
    }
    skinning.skinTexture.needsUpdate = true;
    if (i < pointCount) {
      setTimeout(assign, 0);
      return;
    }
    installBoneFollow(splat, skinnedRoot, skinning, skeleton, boneCount);
  };
  assign();
}

function installBoneFollow(splat, skinnedRoot, skinning, skeleton, boneCount) {
  const bones = skeleton.bones;
  let restSet = false;
  const pushBones = (setRest) => {
    _bindInv.copy(splat.matrixWorld).invert();
    for (let b = 0; b < boneCount; b += 1) {
      _local.multiplyMatrices(_bindInv, bones[b].matrixWorld);
      _local.decompose(_pos, _quat, _scale);
      if (setRest) skinning.setRestQuatPos(b, _quat, _pos);
      else skinning.setBoneQuatPos(b, _quat, _pos);
    }
    skinning.updateBones();
  };

  const previous = splat.onFrame;
  splat.onFrame = (frame) => {
    previous?.(frame);
    skinnedRoot.updateMatrixWorld(true);
    if (!restSet) {
      pushBones(true);
      restSet = true;
    } else {
      pushBones(false);
    }
  };
  splat.skinning = skinning;
  splat.generatorDirty = true;
  splat.userData.splatSkinning = skinning;
  pushBones(true);
  restSet = true;
}

/**
 * @param {import('@sparkjsdev/spark').SplatMesh} splat
 * @returns {Float32Array}
 */
function collectSplatCenters(splat) {
  /** @type {number[]} */
  const centers = [];
  splat.forEachSplat?.((_index, center) => {
    centers.push(center.x, center.y, center.z);
  });
  return Float32Array.from(centers);
}

/**
 * Mesh vertices moved into the splat's local space. Geometry positions are the
 * rest pose, which is the pose the splat is matched against.
 * @param {import('three').SkinnedMesh} mesh
 * @param {import('three').Matrix4} splatWorld
 * @param {number} boneCount
 */
function sampleSkinnedVertices(mesh, splatWorld, boneCount, stride = 1) {
  const position = mesh.geometry?.attributes?.position;
  const skinIndex = mesh.geometry?.attributes?.skinIndex;
  const skinWeight = mesh.geometry?.attributes?.skinWeight;
  const count = position?.count || 0;
  const samples = Math.ceil(count / stride);
  const vertices = new Float32Array(samples * 3);
  const bones = new Uint16Array(samples * 4);
  const weights = new Float32Array(samples * 4);
  if (!position) return { vertices, bones, weights };

  const meshToSplat = new THREE.Matrix4().multiplyMatrices(
    new THREE.Matrix4().copy(splatWorld).invert(),
    mesh.matrixWorld,
  );
  let o = 0;
  for (let i = 0; i < count; i += stride) {
    _pos.fromBufferAttribute(position, i).applyMatrix4(meshToSplat);
    vertices[o * 3] = _pos.x;
    vertices[o * 3 + 1] = _pos.y;
    vertices[o * 3 + 2] = _pos.z;
    for (let k = 0; k < 4; k += 1) {
      let bone = skinIndex ? Math.round(skinIndex.getComponent(i, k)) : 0;
      let weight = skinWeight ? skinWeight.getComponent(i, k) : (k === 0 ? 1 : 0);
      if (bone < 0 || bone >= boneCount) {
        bone = 0;
        weight = 0;
      }
      bones[o * 4 + k] = bone;
      weights[o * 4 + k] = weight;
    }
    o += 1;
  }
  return { vertices, bones, weights };
}

const _turn = new THREE.Quaternion();
const _worldDelta = new THREE.Vector3();
const _hips = new THREE.Vector3();
const _bonePos = new THREE.Vector3();

function fitArmBonesToCloud(splat, skinnedRoot, centers) {
  const reach = splatArmHalfReach(centers);
  const left = findBoneByName(skinnedRoot, 'LeftHand', 'mixamorig:LeftHand', 'mixamorigLeftHand');
  const right = findBoneByName(skinnedRoot, 'RightHand', 'mixamorig:RightHand', 'mixamorigRightHand');
  if (!left || !right || reach < 1e-3) return;
  const inv = new THREE.Matrix4().copy(splat.matrixWorld).invert();
  const span = bonePoint(left, inv).distanceTo(bonePoint(right, inv));
  const ratio = span > 1e-3 ? (reach * 2) / span : 1;
  if (ratio < 1.08 && ratio > 0.92) return;
  scaleArmBone(skinnedRoot, left, ratio, 'LeftArm', 'LeftUpperArm', 'mixamorig:LeftArm', 'J_Bip_L_UpperArm');
  scaleArmBone(skinnedRoot, right, ratio, 'RightArm', 'RightUpperArm', 'mixamorig:RightArm', 'J_Bip_R_UpperArm');
  skinnedRoot.updateMatrixWorld(true);
}

function scaleArmBone(root, hand, ratio, ...names) {
  const upper = findBoneByName(root, ...names);
  if (!upper) return;
  upper.updateMatrixWorld(true);
  _bonePos.setFromMatrixPosition(hand.matrixWorld);
  upper.worldToLocal(_bonePos);
  const ax = Math.abs(_bonePos.x);
  const ay = Math.abs(_bonePos.y);
  const az = Math.abs(_bonePos.z);
  if (ax >= ay && ax >= az) upper.scale.x *= ratio;
  else if (ay >= az) upper.scale.y *= ratio;
  else upper.scale.z *= ratio;
}

function alignCloudToBones(splat, skinnedRoot, centers) {
  const head = findBoneByName(skinnedRoot, 'Head', 'head', 'mixamorig:Head', 'mixamorigHead', 'J_Bip_C_Head');
  const leftHand = findBoneByName(skinnedRoot, 'LeftHand', 'mixamorig:LeftHand', 'mixamorigLeftHand');
  const rightHand = findBoneByName(skinnedRoot, 'RightHand', 'mixamorig:RightHand', 'mixamorigRightHand');
  const leftFoot = findBoneByName(skinnedRoot, 'LeftFoot', 'mixamorig:LeftFoot', 'mixamorigLeftFoot');
  const rightFoot = findBoneByName(skinnedRoot, 'RightFoot', 'mixamorig:RightFoot', 'mixamorigRightFoot');
  if (!head || !leftHand || !rightHand || !leftFoot || !rightFoot) return null;
  const headPoint = head.getWorldPosition(new THREE.Vector3());
  const left = leftHand.getWorldPosition(new THREE.Vector3());
  const right = rightHand.getWorldPosition(new THREE.Vector3());
  const footL = leftFoot.getWorldPosition(new THREE.Vector3());
  const footR = rightFoot.getWorldPosition(new THREE.Vector3());
  const qWorld = new THREE.Quaternion().setFromRotationMatrix(splat.matrixWorld);
  const worldCenters = new Float32Array(centers.length);
  for (let i = 0; i < centers.length; i += 3) {
    _center.set(centers[i], centers[i + 1], centers[i + 2]).applyMatrix4(splat.matrixWorld);
    worldCenters[i] = _center.x;
    worldCenters[i + 1] = _center.y;
    worldCenters[i + 2] = _center.z;
  }
  const aligned = alignSplatToSkeleton(worldCenters, {
    head: headPoint.toArray(),
    feet: [
      (footL.x + footR.x) / 2,
      Math.min(footL.y, footR.y),
      (footL.z + footR.z) / 2,
    ],
    leftHand: left.toArray(),
    rightHand: right.toArray(),
    forward: faceForward(skinnedRoot, headPoint),
  });
  const qTurn = new THREE.Quaternion(
    aligned.rotation[0], aligned.rotation[1], aligned.rotation[2], aligned.rotation[3],
  );
  qTurn.multiply(qWorld);
  splat.quaternion.identity();
  splat.rotation.set(0, 0, 0);
  splat.position.set(0, 0, 0);
  splat.scale.set(1, 1, 1);
  splat.updateMatrixWorld(true);
  aligned.rotation = [qTurn.x, qTurn.y, qTurn.z, qTurn.w];
  return aligned;
}

function faceForward(root, headPoint) {
  const eyes = [];
  root.traverse?.((obj) => {
    const name = String(obj?.name || '').toLowerCase();
    if (!obj.isBone || !name.endsWith('eye')) return;
    eyes.push(obj);
  });
  if (!eyes.length) return [0, 0, 1];
  _bonePos.set(0, 0, 0);
  for (const eye of eyes) _bonePos.add(eye.getWorldPosition(new THREE.Vector3()));
  _bonePos.multiplyScalar(1 / eyes.length).sub(headPoint);
  if (_bonePos.lengthSq() < 1e-8) return [0, 0, 1];
  return _bonePos.normalize().toArray();
}

function bonePoint(bone, inv) {
  return new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inv);
}

function writeAlignedSplats(splat, points, rotation, done) {
  const source = splat.packedSplats || splat.extSplats || splat.splats;
  if (!source?.setSplat || !splat.forEachSplat) {
    if (done) done();
    return;
  }
  const packed = [];
  splat.forEachSplat((_index, _center, scale, quat, opacity, color) => {
    packed.push(scale.x, scale.y, scale.z, quat.x, quat.y, quat.z, quat.w, opacity, color.r, color.g, color.b);
  });
  _turn.set(rotation[0], rotation[1], rotation[2], rotation[3]);
  const count = Math.min(points.length / 3, packed.length / 11);
  let i = 0;
  const run = () => {
    const end = Math.min(count, i + SPLAT_SLICE);
    for (; i < end; i += 1) {
      const p = i * 11;
      _center.set(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
      _scale.set(packed[p], packed[p + 1], packed[p + 2]);
      _quat.set(packed[p + 3], packed[p + 4], packed[p + 5], packed[p + 6]).premultiply(_turn);
      _color.setRGB(packed[p + 8], packed[p + 9], packed[p + 10]);
      source.setSplat(i, _center, _scale, _quat, packed[p + 7], _color);
    }
    source.needsUpdate = true;
    splat.needsUpdate = true;
    if (i < count) {
      setTimeout(run, 0);
      return;
    }
    if (done) done();
  };
  run();
}

function standOnFloor(splat, skinnedRoot) {
  skinnedRoot.updateMatrixWorld(true);
  splat.updateMatrixWorld(true);
  let minY = Infinity;
  for (const name of ['LeftFoot', 'RightFoot', 'mixamorig:LeftFoot', 'mixamorig:RightFoot']) {
    const bone = findBoneByName(skinnedRoot, name);
    if (!bone) continue;
    bone.getWorldPosition(_pos);
    if (_pos.y < minY) minY = _pos.y;
  }
  splat.forEachSplat?.((_index, center) => {
    _pos.copy(center).applyMatrix4(splat.matrixWorld);
    if (_pos.y < minY) minY = _pos.y;
  });
  if (!Number.isFinite(minY)) return;
  const hips = findHipsBone(skinnedRoot);
  if (hips) hips.getWorldPosition(_hips);
  else _hips.set(0, 0, 0);
  _worldDelta.set(-_hips.x, -minY, -_hips.z);
  moveByWorldDelta(skinnedRoot, _worldDelta);
  moveByWorldDelta(splat, _worldDelta);
}

function moveByWorldDelta(obj, delta) {
  const parent = obj.parent;
  _bonePos.setFromMatrixPosition(obj.matrixWorld).add(delta);
  if (parent) parent.worldToLocal(_bonePos);
  obj.position.copy(_bonePos);
  obj.updateMatrixWorld(true);
}

function samplePoseMeshes(root, skeleton, splatWorld, boneCount) {
  const parts = [];
  root.traverse?.((obj) => {
    if (!obj.isSkinnedMesh || obj.skeleton !== skeleton) return;
    const count = obj.geometry?.attributes?.position?.count || 0;
    if (!count) return;
    const name = String(obj.name || '').toLowerCase();
    const isHead = name.includes('head') || name.includes('face');
    const stride = !isHead && count > 40000 ? Math.ceil(count / 40000) : 1;
    parts.push(sampleSkinnedVertices(obj, splatWorld, boneCount, stride));
  });
  if (!parts.length) return sampleSkinnedVertices(findPrimarySkinnedMesh(root), splatWorld, boneCount, 1);
  let total = 0;
  for (const part of parts) total += part.vertices.length / 3;
  const vertices = new Float32Array(total * 3);
  const bones = new Uint16Array(total * 4);
  const weights = new Float32Array(total * 4);
  let offset = 0;
  for (const part of parts) {
    const count = part.vertices.length / 3;
    vertices.set(part.vertices, offset * 3);
    bones.set(part.bones, offset * 4);
    weights.set(part.weights, offset * 4);
    offset += count;
  }
  return { vertices, bones, weights };
}
