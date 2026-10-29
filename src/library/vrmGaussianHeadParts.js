/**
 * The gaussian body covers the VRM skin. Teeth, tongue, and eyeballs stay.
 * Gaussian eyes are pinned to the VRM eyeball bones.
 */
import * as THREE from './three.js';

const PART_PATTERN = /eyeball|teeth|tooth|tongue/i;
const TONGUE_PATTERN = /tongue|teeth|tooth/i;

/**
 * @param {string} label mesh name, material name, or parent name
 * @returns {boolean}
 */
export function vrmPartStaysVisibleWithGaussian(label) {
  return PART_PATTERN.test(String(label || ''));
}

/**
 * @param {import('three').Object3D} mesh
 * @returns {string}
 */
function partLabel(mesh) {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return [
    mesh.name,
    mesh.parent?.name,
    ...materials.map((material) => material?.name),
  ].filter(Boolean).join(' ');
}

/**
 * Vertices the tongue or teeth morphs move, plus a small separate mouth
 * island that contains those vertices (upper teeth stay with the tongue).
 * The face shell is larger than a fifth of the head, so it is not kept.
 * @param {number} vertexCount
 * @param {ArrayLike<number>} indices triangle indices
 * @param {Array<{ name: string, deltas: ArrayLike<number> }>} morphs
 * @returns {Uint8Array|null}
 */
export function mouthVertexMask(vertexCount, indices, morphs) {
  const movers = (morphs || []).filter((morph) => TONGUE_PATTERN.test(morph.name));
  if (!vertexCount || !movers.length) return null;
  const mask = new Uint8Array(vertexCount);
  let moved = 0;
  for (const morph of movers) {
    const deltas = morph.deltas;
    if (!deltas) continue;
    for (let i = 0; i < vertexCount; i += 1) {
      const o = i * 3;
      const lengthSq = deltas[o] * deltas[o] + deltas[o + 1] * deltas[o + 1] + deltas[o + 2] * deltas[o + 2];
      if (lengthSq > 1e-6 && !mask[i]) {
        mask[i] = 1;
        moved += 1;
      }
    }
  }
  if (!moved) return null;

  const parent = new Int32Array(vertexCount);
  for (let i = 0; i < vertexCount; i += 1) parent[i] = i;
  const find = (index) => {
    let cursor = index;
    while (parent[cursor] !== cursor) {
      parent[cursor] = parent[parent[cursor]];
      cursor = parent[cursor];
    }
    return cursor;
  };
  const unite = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  for (let t = 0; t + 2 < indices.length; t += 3) {
    unite(indices[t], indices[t + 1]);
    unite(indices[t + 1], indices[t + 2]);
  }
  const size = new Map();
  const hasMouth = new Map();
  for (let i = 0; i < vertexCount; i += 1) {
    const root = find(i);
    size.set(root, (size.get(root) || 0) + 1);
    if (mask[i]) hasMouth.set(root, true);
  }
  const limit = vertexCount * 0.2;
  for (let i = 0; i < vertexCount; i += 1) {
    const root = find(i);
    if (hasMouth.get(root) && size.get(root) <= limit) mask[i] = 1;
  }
  return mask;
}

/**
 * @param {ArrayLike<number>} points
 * @param {{ bones: Uint16Array, weights: Float32Array }} bound
 * @param {Array<{ bone: number, x: number, y: number, z: number, radius: number }>} eyes
 */
export function pinGaussianEyesToVrmEyes(points, bound, eyes) {
  const usable = (eyes || []).filter((eye) => eye.radius > 0 && eye.bone >= 0);
  if (!usable.length) return 0;
  const pointCount = Math.floor(points.length / 3);
  let pinned = 0;
  for (let i = 0; i < pointCount; i += 1) {
    const x = points[i * 3];
    const y = points[i * 3 + 1];
    const z = points[i * 3 + 2];
    let best = null;
    let bestDist = Infinity;
    for (const eye of usable) {
      const dx = x - eye.x;
      const dy = y - eye.y;
      const dz = z - eye.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist <= eye.radius && dist < bestDist) {
        best = eye;
        bestDist = dist;
      }
    }
    if (!best) continue;
    const o = i * 4;
    bound.bones[o] = best.bone;
    bound.bones[o + 1] = 0;
    bound.bones[o + 2] = 0;
    bound.bones[o + 3] = 0;
    bound.weights[o] = 1;
    bound.weights[o + 1] = 0;
    bound.weights[o + 2] = 0;
    bound.weights[o + 3] = 0;
    pinned += 1;
  }
  return pinned;
}

function readMorphs(mesh) {
  const dict = mesh.morphTargetDictionary || {};
  const positions = mesh.geometry?.morphAttributes?.position || [];
  return Object.keys(dict).map((name) => {
    const attr = positions[dict[name]];
    const count = attr?.count || 0;
    const deltas = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      deltas[i * 3] = attr.getX(i);
      deltas[i * 3 + 1] = attr.getY(i);
      deltas[i * 3 + 2] = attr.getZ(i);
    }
    return { name, deltas };
  });
}

function componentAttribute(geometry, name) {
  const attr = geometry.getAttribute(name);
  if (!attr) return null;
  const itemSize = attr.itemSize;
  const out = new Float32Array(attr.count * itemSize);
  for (let i = 0; i < attr.count; i += 1) {
    for (let k = 0; k < itemSize; k += 1) out[i * itemSize + k] = attr.getComponent(i, k);
  }
  return { array: out, itemSize };
}

function extractMouthMesh(head) {
  const geometry = head.geometry;
  const position = geometry?.getAttribute('position');
  const index = geometry?.getIndex();
  if (!position || !index) return null;
  const indices = index.array;
  const mask = mouthVertexMask(position.count, indices, readMorphs(head));
  if (!mask) return null;
  const remap = new Int32Array(position.count);
  remap.fill(-1);
  let kept = 0;
  for (let i = 0; i < position.count; i += 1) {
    if (mask[i]) {
      remap[i] = kept;
      kept += 1;
    }
  }
  if (kept < 3) return null;
  const nextIndices = [];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t];
    const b = indices[t + 1];
    const c = indices[t + 2];
    if (!mask[a] && !mask[b] && !mask[c]) continue;
    if (remap[a] < 0 || remap[b] < 0 || remap[c] < 0) continue;
    nextIndices.push(remap[a], remap[b], remap[c]);
  }
  if (nextIndices.length < 3) return null;

  const mouthGeometry = new THREE.BufferGeometry();
  const copyAttr = (name) => {
    const source = componentAttribute(geometry, name);
    if (!source) return;
    const next = new Float32Array(kept * source.itemSize);
    for (let i = 0; i < position.count; i += 1) {
      if (remap[i] < 0) continue;
      const from = i * source.itemSize;
      const to = remap[i] * source.itemSize;
      next.set(source.array.subarray(from, from + source.itemSize), to);
    }
    mouthGeometry.setAttribute(name, new THREE.BufferAttribute(next, source.itemSize));
  };
  for (const name of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) copyAttr(name);

  const morphs = geometry.morphAttributes?.position || [];
  if (morphs.length) {
    mouthGeometry.morphAttributes.position = morphs.map((attr) => {
      const next = new Float32Array(kept * 3);
      for (let i = 0; i < position.count; i += 1) {
        if (remap[i] < 0) continue;
        const to = remap[i] * 3;
        next[to] = attr.getX(i);
        next[to + 1] = attr.getY(i);
        next[to + 2] = attr.getZ(i);
      }
      return new THREE.BufferAttribute(next, 3);
    });
  }
  mouthGeometry.setIndex(nextIndices);

  const mouth = new THREE.SkinnedMesh(mouthGeometry, head.material);
  mouth.name = 'VrmMouth';
  mouth.userData.vrmKeptWithGaussian = true;
  mouth.frustumCulled = false;
  if (head.skeleton) mouth.bind(head.skeleton, head.bindMatrix);
  mouth.morphTargetDictionary = head.morphTargetDictionary;
  mouth.morphTargetInfluences = head.morphTargetInfluences;
  return mouth;
}

/**
 * Hide the VRM skin under a gaussian body. Eyeballs stay. Teeth and tongue
 * stay, including the tongue and teeth inside the head mesh.
 * @param {import('three').Object3D} root
 */
export function keepVrmEyesMouthVisible(root) {
  if (!root) return;
  const mouths = [];
  root.traverse((obj) => {
    if (!obj.isMesh || obj.userData?.isGaussianSplat || obj.userData?.vrmKeptWithGaussian) return;
    if (vrmPartStaysVisibleWithGaussian(partLabel(obj))) {
      obj.visible = true;
      obj.userData.vrmKeptWithGaussian = true;
      return;
    }
    const isHead = /head/i.test(obj.name || '') && !/headtop/i.test(obj.name || '');
    if (isHead && obj.isSkinnedMesh && !obj.userData.vrmMouthExtracted) {
      const mouth = extractMouthMesh(obj);
      if (mouth) {
        obj.userData.vrmMouthExtracted = true;
        mouths.push({ parent: obj.parent, mouth });
      }
    }
    obj.visible = false;
    obj.userData.hiddenForBodySplat = true;
  });
  for (const entry of mouths) {
    entry.parent?.add(entry.mouth);
  }
}

/**
 * Eyeball meshes in the same space as the aligned gaussian centers.
 * @param {import('three').Object3D} root
 * @param {import('three').Matrix4} splatWorld
 * @returns {Array<{ bone: number, x: number, y: number, z: number, radius: number }>}
 */
export function vrmEyeBallsInSplatSpace(root, splatWorld) {
  const eyes = [];
  const toSplat = new THREE.Matrix4();
  const point = new THREE.Vector3();
  root.traverse((obj) => {
    if (!obj.isSkinnedMesh || !vrmPartStaysVisibleWithGaussian(partLabel(obj))) return;
    if (!/eyeball/i.test(partLabel(obj))) return;
    const position = obj.geometry?.getAttribute('position');
    const skinIndex = obj.geometry?.getAttribute('skinIndex');
    if (!position?.count) return;
    toSplat.multiplyMatrices(new THREE.Matrix4().copy(splatWorld).invert(), obj.matrixWorld);
    let x = 0;
    let y = 0;
    let z = 0;
    const bones = new Map();
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i).applyMatrix4(toSplat);
      x += point.x;
      y += point.y;
      z += point.z;
      const bone = skinIndex ? Math.round(skinIndex.getX(i)) : 0;
      bones.set(bone, (bones.get(bone) || 0) + 1);
    }
    x /= position.count;
    y /= position.count;
    z /= position.count;
    let radius = 0;
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i).applyMatrix4(toSplat);
      const dist = Math.hypot(point.x - x, point.y - y, point.z - z);
      if (dist > radius) radius = dist;
    }
    let bone = 0;
    let votes = -1;
    for (const [index, count] of bones) {
      if (count > votes) {
        bone = index;
        votes = count;
      }
    }
    eyes.push({ bone, x, y, z, radius: radius * 1.25 });
  });
  return eyes;
}
