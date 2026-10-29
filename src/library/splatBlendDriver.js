/**
 * Move a head splat with the template morph head's blendshapes.
 * Blink, the microphone mouth, the webcam, and the headset face already write
 * those mesh weights. This copies the resulting vertex motion onto the dots.
 */
import * as THREE from './three.js';
import { nearestVertexIndices } from './splatSkinBind.js';
import { writeMorphOffsets } from './splatBlend.js';

const _center = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _color = new THREE.Color();
const _delta = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _meshToSplat = new THREE.Matrix4();

/**
 * @param {import('three').Object3D|null|undefined} root
 * @returns {import('three').Mesh|null}
 */
export function findMorphHead(root) {
  if (!root) return null;
  /** @type {import('three').Mesh|null} */
  let named = null;
  let namedCount = -1;
  root.traverse?.((obj) => {
    const influences = obj?.morphTargetInfluences;
    const morphs = obj?.geometry?.morphAttributes?.position;
    if (!obj?.isMesh || !influences?.length || !morphs?.length) return;
    const name = String(obj.name || '').toLowerCase();
    const isHead = name.includes('head') || name.includes('face');
    if (!isHead) return;
    if (influences.length > namedCount) {
      named = obj;
      namedCount = influences.length;
    }
  });
  return named;
}

/**
 * @param {import('@sparkjsdev/spark').SplatMesh} splat
 * @param {import('three').Mesh} morphMesh
 */
export function watchSplatBlend(splat, morphMesh) {
  if (!splat || !morphMesh) return;
  const previous = splat.onFrame;
  let started = false;
  splat.onFrame = (frame) => {
    previous?.(frame);
    if (started || !splat.parent) return;
    started = true;
    try {
      attachSplatBlend(splat, morphMesh);
    } catch (error) {
      started = false;
      console.warn('[Splat] blendshape bind failed:', error?.message || error);
    }
  };
}

/**
 * @param {import('@sparkjsdev/spark').SplatMesh} splat
 * @param {import('three').Mesh} morphMesh
 */
export function attachSplatBlend(splat, morphMesh) {
  const geometry = morphMesh.geometry;
  const position = geometry?.attributes?.position;
  const morphs = geometry?.morphAttributes?.position;
  if (!position || !morphs?.length) return null;

  const source = splat.packedSplats || splat.extSplats || splat.splats;
  if (!source?.setSplat || !splat.forEachSplat) return null;

  splat.updateMatrixWorld(true);
  morphMesh.updateMatrixWorld(true);
  const vertCount = position.count;
  const base = new Float32Array(vertCount * 3);
  const baseInSplat = new Float32Array(vertCount * 3);
  _meshToSplat.copy(splat.matrixWorld).invert().multiply(morphMesh.matrixWorld);
  for (let i = 0; i < vertCount; i += 1) {
    _center.fromBufferAttribute(position, i);
    base[i * 3] = _center.x;
    base[i * 3 + 1] = _center.y;
    base[i * 3 + 2] = _center.z;
    _center.applyMatrix4(_meshToSplat);
    baseInSplat[i * 3] = _center.x;
    baseInSplat[i * 3 + 1] = _center.y;
    baseInSplat[i * 3 + 2] = _center.z;
  }

  /** @type {number[]} */
  const restList = [];
  /** @type {number[]} */
  const scaleList = [];
  /** @type {number[]} */
  const quatList = [];
  /** @type {number[]} */
  const opacityList = [];
  /** @type {number[]} */
  const colorList = [];
  splat.forEachSplat((_index, center, scale, quat, opacity, color) => {
    restList.push(center.x, center.y, center.z);
    scaleList.push(scale.x, scale.y, scale.z);
    quatList.push(quat.x, quat.y, quat.z, quat.w);
    opacityList.push(opacity);
    colorList.push(color.r, color.g, color.b);
  });
  const rest = Float32Array.from(restList);
  const scales = Float32Array.from(scaleList);
  const quats = Float32Array.from(quatList);
  const opacities = Float32Array.from(opacityList);
  const colors = Float32Array.from(colorList);
  const pointCount = rest.length / 3;
  if (pointCount === 0) return null;

  const nearest = nearestVertexIndices(rest, baseInSplat);
  const morphArrays = morphs.map((attribute) => attribute.array);
  const relative = geometry.morphTargetsRelative === true;
  const offsets = new Float32Array(vertCount * 3);
  let signature = '';

  const apply = () => {
    const influences = morphMesh.morphTargetInfluences;
    if (!influences) return;
    let next = '';
    for (let i = 0; i < influences.length; i += 1) next += `${influences[i] || 0},`;
    if (next === signature) return;
    signature = next;

    writeMorphOffsets(offsets, base, morphArrays, influences, relative);
    _meshToSplat.copy(splat.matrixWorld).invert().multiply(morphMesh.matrixWorld);
    _origin.set(0, 0, 0).applyMatrix4(_meshToSplat);

    for (let i = 0; i < pointCount; i += 1) {
      const vertex = nearest[i];
      let dx = 0;
      let dy = 0;
      let dz = 0;
      if (vertex >= 0) {
        _delta.set(offsets[vertex * 3], offsets[vertex * 3 + 1], offsets[vertex * 3 + 2]);
        _delta.applyMatrix4(_meshToSplat).sub(_origin);
        dx = _delta.x;
        dy = _delta.y;
        dz = _delta.z;
      }
      const c = i * 3;
      const q = i * 4;
      _center.set(rest[c] + dx, rest[c + 1] + dy, rest[c + 2] + dz);
      _scale.set(scales[c], scales[c + 1], scales[c + 2]);
      _quat.set(quats[q], quats[q + 1], quats[q + 2], quats[q + 3]);
      _color.setRGB(colors[c], colors[c + 1], colors[c + 2]);
      source.setSplat(i, _center, _scale, _quat, opacities[i], _color);
    }
    source.needsUpdate = true;
    splat.needsUpdate = true;
  };

  const previous = splat.onFrame;
  splat.onFrame = (frame) => {
    previous?.(frame);
    morphMesh.updateMatrixWorld(true);
    apply();
  };
  splat.userData.splatBlend = { morphMesh };
  apply();
  return splat.userData.splatBlend;
}
