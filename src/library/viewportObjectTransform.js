/**
 * Format-agnostic viewport object helpers for the Adjuster + per-object gizmos.
 *
 * Every 3DAIGC output lands in the viewport as one of:
 *   - GLB/GLTF/FBX/VRM/OBJ  → THREE.Group/Scene with Mesh/SkinnedMesh children
 *   - mesh PLY              → THREE.Mesh (PLYLoader)
 *   - point-cloud PLY       → THREE.Points
 *   - Gaussian splat        → Spark SplatMesh (THREE.Object3D, no geometry; has
 *                             getBoundingBox() + raycast())
 * These helpers give them all the same bounds / hit-test / pivot behaviour.
 */
import * as THREE from './three.js';
import { getLinkedFollowers } from './linkedGroupRegistry.js';
import { constrainScaleRatios } from './viewportAxisControls.js';

/** @typedef {'center'|'top'|'bottom'} PivotMode */
export const PIVOT_MODES = /** @type {const} */ (['center', 'top', 'bottom']);

/**
 * @param {unknown} mode
 * @returns {PivotMode}
 */
export function normalizePivotMode(mode) {
  const m = String(mode || '').toLowerCase();
  return m === 'top' || m === 'bottom' ? m : 'center';
}

/**
 * @param {THREE.Object3D|null|undefined} obj
 */
export function isSplatObject(obj) {
  return Boolean(
    obj && (
      obj.userData?.isGaussianSplat
      || obj.isSplatMesh
      || (typeof obj.getBoundingBox === 'function' && !obj.isMesh && !obj.isPoints && !obj.isGroup)
    ),
  );
}

/**
 * Classify a loaded viewport root so UI can label it and pick the right hit test.
 * @param {THREE.Object3D|null|undefined} obj
 * @returns {'none'|'splat'|'points'|'vrm'|'skinned'|'mesh'|'empty'}
 */
export function classifyViewportObject(obj) {
  if (!obj) return 'none';
  if (isSplatObject(obj)) return 'splat';
  if (obj.userData?.vrm) return 'vrm';
  let skinned = false;
  let mesh = false;
  let points = false;
  obj.traverse?.((n) => {
    if (n.isSkinnedMesh) skinned = true;
    else if (n.isMesh) mesh = true;
    else if (n.isPoints) points = true;
  });
  if (skinned) return 'skinned';
  if (mesh) return 'mesh';
  if (points) return 'points';
  return 'empty';
}

const KIND_LABEL = {
  splat: 'Gaussian splat',
  points: 'Point cloud',
  vrm: 'Avatar',
  skinned: 'Rigged mesh',
  mesh: 'Mesh',
  empty: 'Object',
  none: 'Object',
};

/** Node names that describe a skeleton/scene plumbing, never the object itself. */
const GENERIC_NODE_NAME = /^(root\s*bone|rootbone|root|armature(\.\d+)?|skeleton|rig|metarig|hips|pelvis|scene|auxscene|rootnode|root_node|sketchfab_(model|scene)|osg_scene|group|object|mesh|default|world|gltf_scene_root)$/i;

/**
 * Is `name` a bone/armature/plumbing name for this object?
 * True when it matches a bone in the tree or a well-known skeleton/scene node name.
 * @param {string} name
 * @param {THREE.Object3D|null} [root]
 */
export function isBoneLikeName(name, root = null) {
  const n = String(name || '').trim();
  if (!n) return true;
  if (GENERIC_NODE_NAME.test(n)) return true;
  let hit = false;
  root?.traverse?.((node) => {
    if (hit) return;
    if ((node.isBone || node.type === 'Bone') && node.name === n) hit = true;
  });
  return hit;
}

const MAX_LABEL = 40;
const clip = (t) => (t.length > MAX_LABEL ? `${t.slice(0, MAX_LABEL - 1)}…` : t);

/**
 * Display name for an imported object. The object's own name is used, never a bone
 * or armature node name:
 *   1. VRM → "Avatar"
 *   2. model / task / file name recorded at import (`userData.sourceName`)
 *   3. glTF scene name (the root node name, if it is not a bone/armature name)
 *   4. a mesh child's name, shown as "<Kind>: <name>"
 *   5. format-type label
 * @param {THREE.Object3D|null|undefined} obj
 */
export function viewportObjectLabel(obj) {
  if (!obj) return 'No object loaded';
  const kindKey = classifyViewportObject(obj);
  if (kindKey === 'vrm') return 'Avatar';
  const source = String(obj.userData?.sourceName || '').trim();
  if (source && !isBoneLikeName(source, obj)) return clip(source);
  const scene = String(obj.userData?.sceneName ?? obj.name ?? '').trim();
  if (scene && !isBoneLikeName(scene, obj)) return clip(scene);
  let kind = KIND_LABEL[kindKey] || 'Object';
  if (obj.userData?.isWorldEnvironment || obj.userData?.isWorldEnvironmentMesh) {
    kind = kindKey === 'splat' ? 'World splat' : 'World mesh';
  }
  let childName = '';
  if (kindKey !== 'splat') {
    obj.traverse?.((n) => {
      if (childName || n === obj || !(n.isMesh || n.isPoints) || n.isBone) return;
      const t = String(n.name || '').trim();
      if (t && !isBoneLikeName(t, obj)) childName = t;
    });
  }
  return childName ? clip(`${kind}: ${childName}`) : kind;
}

/**
 * Labels for a list of viewport objects; duplicates get " 2", " 3", … so every
 * dropdown / menu entry is distinct (e.g. "Avatar", "Avatar 2").
 * @param {THREE.Object3D[]} objects
 * @returns {Map<string, string>} uuid → label
 */
export function labelViewportObjects(objects) {
  const counts = new Map();
  const out = new Map();
  for (const o of objects || []) {
    const base = viewportObjectLabel(o);
    const n = (counts.get(base) || 0) + 1;
    counts.set(base, n);
    out.set(o.uuid, n === 1 ? base : `${base} ${n}`);
  }
  return out;
}

/**
 * Name to remember for an import: explicit display/task name, else the file name
 * (extension stripped). Generic output names (output, model, result, uuids) are skipped.
 * @param {File|Blob|string|null|undefined} source
 * @param {{ displayName?: string, taskName?: string, worldName?: string }} [options]
 * @returns {string}
 */
export function deriveSourceName(source, options = {}) {
  const explicit = String(options.displayName || options.taskName || options.worldName || '').trim();
  if (explicit) return explicit;
  let base = '';
  if (typeof File !== 'undefined' && source instanceof File) base = source.name || '';
  else if (typeof source === 'string') {
    if (/^(blob|data):/i.test(source)) return '';
    try {
      base = decodeURIComponent(source.split('#')[0].split('?')[0].split('/').pop() || '');
    } catch {
      base = source.split('/').pop() || '';
    }
  }
  base = base.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
  if (!base || base.startsWith('blob:')) return '';
  if (/^(output|model|mesh|result|scene|asset|download|file|untitled)$/i.test(base)) return '';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(base) || /^[0-9a-f]{16,}$/i.test(base)) return '';
  return base;
}

/**
 * Classify a PLY header: Gaussian splat (3DGS), triangle mesh, or point cloud.
 * @param {string} headerText first ~4 KB of the file decoded as latin1/utf8
 * @returns {'gaussian'|'mesh'|'points'|'unknown'}
 */
export function classifyPlyHeader(headerText) {
  const text = String(headerText || '');
  if (!/^\s*ply\b/i.test(text)) return 'unknown';
  const end = text.search(/end_header/i);
  const head = (end >= 0 ? text.slice(0, end) : text).toLowerCase();
  if (/property\s+\w+\s+(f_dc_0|scale_0|rot_0)\b/.test(head)
    || /property\s+\w+\s+opacity\b/.test(head)) {
    return 'gaussian';
  }
  const face = head.match(/element\s+face\s+(\d+)/);
  if (face && Number(face[1]) > 0) return 'mesh';
  if (/element\s+vertex\s+\d+/.test(head)) return 'points';
  return 'unknown';
}

const _box = new THREE.Box3();
const _inv = new THREE.Matrix4();

/**
 * Object-local bounds (in `obj`'s own coordinate frame). Works for splats.
 * @param {THREE.Object3D} obj
 * @param {THREE.Box3} [target]
 * @returns {THREE.Box3}
 */
export function computeLocalBounds(obj, target = new THREE.Box3()) {
  computeOwnLocalBounds(obj, target);
  // Linked group (splat + env mesh + collider): combined bounds in the primary's frame.
  const followers = getLinkedFollowers(obj);
  if (followers.length) {
    obj.updateWorldMatrix?.(true, false);
    const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
    const fb = new THREE.Box3();
    for (const { object } of followers) {
      object.updateWorldMatrix?.(true, true);
      computeOwnLocalBounds(object, fb);
      if (fb.isEmpty()) continue;
      const toPrimary = new THREE.Matrix4().multiplyMatrices(inv, object.matrixWorld);
      target.union(fb.clone().applyMatrix4(toPrimary));
    }
  }
  return target;
}

function computeOwnLocalBounds(obj, target = new THREE.Box3()) {
  target.makeEmpty();
  if (!obj) return target;
  if (isSplatObject(obj)) {
    try {
      const b = obj.getBoundingBox?.(true);
      if (b && !b.isEmpty()) return target.copy(b);
    } catch {
      /* splat not initialized */
    }
    return target;
  }
  obj.updateWorldMatrix?.(true, true);
  try {
    _box.setFromObject(obj);
  } catch {
    // Malformed skinned mesh etc.: fall back to raw geometry bounds.
    _box.makeEmpty();
    try {
      _box.setFromObject(obj, false);
    } catch {
      return target;
    }
  }
  if (_box.isEmpty()) return target;
  _inv.copy(obj.matrixWorld).invert();
  return target.copy(_box).applyMatrix4(_inv);
}

/**
 * World AABB from cached local bounds.
 * @param {THREE.Object3D} obj
 * @param {THREE.Box3} localBounds
 * @param {THREE.Box3} [target]
 */
export function localBoundsToWorld(obj, localBounds, target = new THREE.Box3()) {
  if (!obj || !localBounds || localBounds.isEmpty()) return target.makeEmpty();
  obj.updateWorldMatrix?.(true, false);
  return target.copy(localBounds).applyMatrix4(obj.matrixWorld);
}

const _q = new THREE.Quaternion();
const _up = new THREE.Vector3();
const _axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

/**
 * Pivot point in object-local space on the local bounds. "Top"/"Bottom" use the
 * local axis that currently points most along world +Y, so a splat flipped 180°
 * on X still gets its visual top.
 * @param {THREE.Box3} localBounds
 * @param {PivotMode} mode
 * @param {THREE.Quaternion} [worldQuaternion] object's world rotation
 * @param {THREE.Vector3} [target]
 */
export function computeLocalPivot(localBounds, mode, worldQuaternion, target = new THREE.Vector3()) {
  if (!localBounds || localBounds.isEmpty()) return target.set(0, 0, 0);
  localBounds.getCenter(target);
  const m = normalizePivotMode(mode);
  if (m === 'center') return target;
  // world up in object local frame
  _q.copy(worldQuaternion || new THREE.Quaternion()).invert();
  _up.set(0, 1, 0).applyQuaternion(_q);
  let best = 1;
  let bestDot = 0;
  for (let i = 0; i < 3; i += 1) {
    const d = _up.dot(_axes[i]);
    if (Math.abs(d) > Math.abs(bestDot)) {
      bestDot = d;
      best = i;
    }
  }
  const key = ['x', 'y', 'z'][best];
  const wantMax = (m === 'top') === (bestDot >= 0);
  target[key] = wantMax ? localBounds.max[key] : localBounds.min[key];
  return target;
}

/**
 * World-space pivot from local bounds.
 * @param {THREE.Object3D} obj
 * @param {THREE.Box3} localBounds
 * @param {PivotMode} mode
 * @param {THREE.Vector3} [target]
 */
export function computeWorldPivot(obj, localBounds, mode, target = new THREE.Vector3()) {
  obj.updateWorldMatrix?.(true, false);
  obj.getWorldQuaternion(_q2);
  computeLocalPivot(localBounds, mode, _q2, target);
  return target.applyMatrix4(obj.matrixWorld);
}
const _q2 = new THREE.Quaternion();

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();

/**
 * Write a desired world matrix back into obj's local TRS.
 * @param {THREE.Object3D} obj
 * @param {THREE.Matrix4} worldMatrix
 * @param {{ keepScale?: THREE.Vector3 }} [opts]
 */
export function setObjectWorldMatrix(obj, worldMatrix, opts = {}) {
  _m.copy(worldMatrix);
  if (obj.parent) {
    obj.parent.updateWorldMatrix?.(true, false);
    _m2.copy(obj.parent.matrixWorld).invert();
    _m.premultiply(_m2);
  }
  _m.decompose(_pos, _quat, _scl);
  obj.position.copy(_pos);
  obj.quaternion.copy(_quat);
  if (opts.keepScale) obj.scale.copy(opts.keepScale);
  else obj.scale.copy(_scl);
  obj.updateMatrixWorld(true);
}

/**
 * Apply a gizmo-proxy drag to the real object.
 * - translate / rotate: newWorld = (proxyNow · proxyStart⁻¹) · objectStart
 *   → rotation happens about the proxy position (the pivot); translation is pivot-agnostic.
 * - scale: componentwise ratio onto the object's own scale; position untouched
 *   (scale behaves exactly as before — pivot only affects rotation).
 * @param {{
 *   object: THREE.Object3D,
 *   mode: 'translate'|'rotate'|'scale',
 *   objectStartWorld: THREE.Matrix4,
 *   objectStartScale: THREE.Vector3,
 *   proxyStartWorld: THREE.Matrix4,
 *   proxyStartScale: THREE.Vector3,
 *   proxy: THREE.Object3D,
 * }} p
 */
export function applyProxyDelta(p) {
  const { object, mode, proxy } = p;
  const locks = p.locks || null;
  const anyLock = Boolean(locks && (locks[0] || locks[1] || locks[2]));
  if (mode === 'scale') {
    const s = p.proxyStartScale;
    let rx = proxy.scale.x / (s.x || 1);
    let ry = proxy.scale.y / (s.y || 1);
    let rz = proxy.scale.z / (s.z || 1);
    if (anyLock || p.uniform) {
      // Locked axes stay put; uniform scale applies the dragged axis' ratio to every unlocked axis.
      [rx, ry, rz] = constrainScaleRatios([rx, ry, rz], locks, Boolean(p.uniform));
    }
    object.scale.set(
      p.objectStartScale.x * rx,
      p.objectStartScale.y * ry,
      p.objectStartScale.z * rz,
    );
    object.updateMatrixWorld(true);
    return;
  }
  proxy.updateWorldMatrix(true, false);
  const delta = new THREE.Matrix4().copy(p.proxyStartWorld).invert().premultiply(proxy.matrixWorld);
  if (anyLock) constrainDeltaByLocks(delta, mode, locks, p.proxyStartWorld);
  const next = new THREE.Matrix4().multiplyMatrices(delta, p.objectStartWorld);
  setObjectWorldMatrix(object, next, { keepScale: p.objectStartScale });
}

/**
 * Remove locked-axis motion from a gizmo drag delta (world-aligned gizmo axes).
 * Translate: zero the locked components. Rotate: project the rotation vector onto
 * the unlocked axes (a single-axis drag on a locked axis becomes a no-op; the free
 * trackball keeps its unlocked components), still turning about the proxy pivot.
 * @param {THREE.Matrix4} delta mutated in place
 * @param {'translate'|'rotate'} mode
 * @param {boolean[]} locks [x, y, z]
 * @param {THREE.Matrix4} proxyStartWorld
 */
function constrainDeltaByLocks(delta, mode, locks, proxyStartWorld) {
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  delta.decompose(pos, quat, scl);
  if (mode === 'translate') {
    if (locks[0]) pos.x = 0;
    if (locks[1]) pos.y = 0;
    if (locks[2]) pos.z = 0;
    delta.compose(pos, new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
    return;
  }
  // rotate
  const w = Math.min(1, Math.max(-1, quat.w));
  let angle = 2 * Math.acos(w);
  const sinHalf = Math.sqrt(Math.max(0, 1 - w * w));
  const rv = new THREE.Vector3(0, 0, 0);
  if (sinHalf > 1e-9) {
    if (angle > Math.PI) angle -= Math.PI * 2;
    rv.set(quat.x / sinHalf, quat.y / sinHalf, quat.z / sinHalf).multiplyScalar(angle);
  }
  if (locks[0]) rv.x = 0;
  if (locks[1]) rv.y = 0;
  if (locks[2]) rv.z = 0;
  const len = rv.length();
  const q2 = len > 1e-9
    ? new THREE.Quaternion().setFromAxisAngle(rv.clone().divideScalar(len), len)
    : new THREE.Quaternion();
  const pivot = new THREE.Vector3().setFromMatrixPosition(proxyStartWorld);
  const moved = pivot.clone().applyQuaternion(q2);
  const t = pivot.clone().sub(moved); // rotation about the pivot: T = c − R·c
  delta.compose(t, q2, new THREE.Vector3(1, 1, 1));
}

/**
 * Set obj's local quaternion to `nextQuat`, keeping the world-space pivot point fixed.
 * @param {THREE.Object3D} obj
 * @param {THREE.Quaternion} nextQuat
 * @param {THREE.Vector3|null} pivotWorld
 */
export function setQuaternionAboutPivot(obj, nextQuat, pivotWorld) {
  if (!pivotWorld) {
    obj.quaternion.copy(nextQuat);
    obj.updateMatrixWorld(true);
    return;
  }
  obj.updateWorldMatrix?.(true, false);
  const before = obj.matrixWorld.clone();
  const scale = obj.scale.clone();
  obj.quaternion.copy(nextQuat);
  obj.updateMatrixWorld(true);
  const after = obj.matrixWorld.clone();
  const localPivot = pivotWorld.clone().applyMatrix4(before.clone().invert());
  const moved = localPivot.applyMatrix4(after);
  const shift = new THREE.Vector3().subVectors(pivotWorld, moved);
  const worldNext = new THREE.Matrix4().makeTranslation(shift.x, shift.y, shift.z).multiply(after);
  setObjectWorldMatrix(obj, worldNext, { keepScale: scale });
  obj.quaternion.copy(nextQuat);
  obj.updateMatrixWorld(true);
}

/**
 * Rotate obj so its local Euler becomes `nextEuler`, keeping the world-space
 * pivot point fixed (numeric rotate fields in the Adjuster).
 * @param {THREE.Object3D} obj
 * @param {THREE.Euler} nextEuler
 * @param {THREE.Vector3} pivotWorld
 */
export function setRotationAboutPivot(obj, nextEuler, pivotWorld) {
  setQuaternionAboutPivot(obj, new THREE.Quaternion().setFromEuler(nextEuler), pivotWorld);
  obj.rotation.copy(nextEuler);
  obj.updateMatrixWorld(true);
}

/* ------------------------------------------------------------------ */
/* Baseline ("Set as zero") — numbers and resets are relative to this. */
/* ------------------------------------------------------------------ */

/**
 * @typedef {{ position: THREE.Vector3, quaternion: THREE.Quaternion, scale: THREE.Vector3 }} TransformBaseline
 */

/** @param {THREE.Object3D} obj @returns {TransformBaseline} */
function captureBaseline(obj) {
  return {
    position: obj.position.clone(),
    quaternion: obj.quaternion.clone(),
    scale: obj.scale.clone(),
  };
}

/**
 * Baseline for an object; captured from its current pose the first time it is seen
 * (i.e. its pose as loaded — splat orientation fixes, floor anchoring, autoscale).
 * @param {THREE.Object3D} obj
 * @returns {TransformBaseline}
 */
export function ensureTransformBaseline(obj) {
  if (!obj) return null;
  if (!obj.userData.transformBaseline) obj.userData.transformBaseline = captureBaseline(obj);
  return obj.userData.transformBaseline;
}

/** @param {THREE.Object3D} obj @param {TransformBaseline|null} baseline */
export function setTransformBaseline(obj, baseline) {
  if (!obj) return;
  if (!baseline) delete obj.userData.transformBaseline;
  else {
    obj.userData.transformBaseline = {
      position: baseline.position.clone(),
      quaternion: baseline.quaternion.clone(),
      scale: baseline.scale.clone(),
    };
  }
}

/**
 * "Set as zero": current pose becomes the baseline. Object does not move.
 * @param {THREE.Object3D} obj
 * @returns {TransformBaseline|null} previous baseline (for undo)
 */
export function freezeTransformBaseline(obj) {
  if (!obj) return null;
  const prev = obj.userData.transformBaseline || null;
  obj.userData.transformBaseline = captureBaseline(obj);
  return prev;
}

const _relQ = new THREE.Quaternion();
const _relE = new THREE.Euler();
const _bw = new THREE.Vector3();
const _ow = new THREE.Vector3();

function baselineWorldPosition(obj, base, target) {
  target.copy(base.position);
  if (obj.parent) {
    obj.parent.updateWorldMatrix?.(true, false);
    target.applyMatrix4(obj.parent.matrixWorld);
  }
  return target;
}

/**
 * Value shown in the Adjuster for an object, relative to its baseline.
 * translate → offset (local or world units), rotate → radians of baseline⁻¹·q (XYZ Euler),
 * scale → ratio to baseline scale.
 * @param {THREE.Object3D} obj
 * @param {'translate'|'rotate'|'scale'} channel
 * @param {'x'|'y'|'z'} axis
 * @param {'local'|'world'} [space]
 */
export function readRelativeAxis(obj, channel, axis, space = 'local') {
  const base = ensureTransformBaseline(obj);
  if (channel === 'translate') {
    if (space === 'world') {
      obj.updateWorldMatrix?.(true, false);
      obj.getWorldPosition(_ow);
      return _ow[axis] - baselineWorldPosition(obj, base, _bw)[axis];
    }
    return obj.position[axis] - base.position[axis];
  }
  if (channel === 'rotate') {
    _relQ.copy(base.quaternion).invert().multiply(obj.quaternion);
    _relE.setFromQuaternion(_relQ, 'XYZ');
    return _relE[axis];
  }
  return obj.scale[axis] / (base.scale[axis] || 1);
}

/**
 * Write a baseline-relative value (inverse of readRelativeAxis).
 * Rotation turns about `pivotWorld` when given; translate/scale ignore the pivot.
 * @param {THREE.Object3D} obj
 * @param {'translate'|'rotate'|'scale'} channel
 * @param {'x'|'y'|'z'} axis
 * @param {number} value
 * @param {{ space?: 'local'|'world', pivotWorld?: THREE.Vector3|null }} [opts]
 */
export function writeRelativeAxis(obj, channel, axis, value, opts = {}) {
  const base = ensureTransformBaseline(obj);
  const v = Number(value);
  if (!Number.isFinite(v)) return;
  if (channel === 'translate') {
    if (opts.space === 'world') {
      obj.updateWorldMatrix?.(true, false);
      obj.getWorldPosition(_ow);
      _ow[axis] = baselineWorldPosition(obj, base, _bw)[axis] + v;
      if (obj.parent) obj.parent.worldToLocal(_ow);
      obj.position.copy(_ow);
    } else {
      obj.position[axis] = base.position[axis] + v;
    }
    obj.updateMatrixWorld(true);
    return;
  }
  if (channel === 'rotate') {
    _relQ.copy(base.quaternion).invert().multiply(obj.quaternion);
    _relE.setFromQuaternion(_relQ, 'XYZ');
    _relE[axis] = v;
    const next = base.quaternion.clone().multiply(new THREE.Quaternion().setFromEuler(_relE));
    setQuaternionAboutPivot(obj, next, opts.pivotWorld || null);
    return;
  }
  obj.scale[axis] = Math.max(0.001, (base.scale[axis] || 1) * v);
  obj.updateMatrixWorld(true);
}

/**
 * Reset one axis of a channel to the baseline (translate 0, rotate 0, scale 1).
 * @param {THREE.Object3D} obj
 * @param {'translate'|'rotate'|'scale'} channel
 * @param {'x'|'y'|'z'} axis
 * @param {{ space?: 'local'|'world', pivotWorld?: THREE.Vector3|null }} [opts]
 */
export function resetRelativeAxis(obj, channel, axis, opts = {}) {
  if (channel === 'rotate') {
    // Resetting one Euler axis: zero it in baseline-relative Euler space.
    writeRelativeAxis(obj, channel, axis, 0, opts);
    return;
  }
  writeRelativeAxis(obj, channel, axis, channel === 'scale' ? 1 : 0, { ...opts, space: 'local' });
}

/**
 * Reset all three axes of a channel to the baseline.
 * Rotation goes exactly back to the baseline orientation (about the pivot).
 */
export function resetRelativeChannel(obj, channel, opts = {}) {
  const base = ensureTransformBaseline(obj);
  if (channel === 'translate') {
    obj.position.copy(base.position);
    obj.updateMatrixWorld(true);
  } else if (channel === 'rotate') {
    setQuaternionAboutPivot(obj, base.quaternion, opts.pivotWorld || null);
  } else {
    obj.scale.copy(base.scale);
    obj.updateMatrixWorld(true);
  }
}

const _hitBox = new THREE.Box3();
const _hitPt = new THREE.Vector3();

/**
 * Hit-test a viewport root with the given (already set) raycaster.
 * Exact hits: mesh triangles, Spark splat raycast. Points and splats without
 * raycast fall back to bounds (`approx: true`).
 * @param {THREE.Raycaster} raycaster
 * @param {THREE.Object3D} obj
 * @param {THREE.Box3} [localBounds] cached local bounds (for fallback)
 * @returns {{ distance: number, point: THREE.Vector3, approx: boolean }|null}
 */
export function hitTestViewportObject(raycaster, obj, localBounds) {
  const own = hitTestSingleObject(raycaster, obj, localBounds, true);
  // Linked group: visible followers (env mesh) are part of the same object. The
  // invisible collider never hits (its meshes are hidden).
  let best = own;
  for (const { object } of getLinkedFollowers(obj)) {
    const h = hitTestSingleObject(raycaster, object, undefined, false);
    if (!h) continue;
    if (!best || (best.approx && !h.approx) || (best.approx === h.approx && h.distance < best.distance)) {
      best = h;
    }
  }
  return best;
}

function isEffectivelyVisible(node, stopAt) {
  let n = node;
  while (n && n !== stopAt?.parent) {
    if (n.visible === false) return false;
    n = n.parent;
  }
  return true;
}

function hitTestSingleObject(raycaster, obj, localBounds, allowBounds) {
  if (!obj || obj.visible === false) return null;
  let exact = null;
  if (isSplatObject(obj)) {
    try {
      const hits = [];
      obj.raycast?.(raycaster, hits);
      if (hits.length) {
        hits.sort((a, b) => a.distance - b.distance);
        exact = hits[0];
      }
    } catch {
      /* fall back to bounds */
    }
  } else {
    let hits = [];
    try {
      hits = raycaster.intersectObject(obj, true).filter((h) => (
        h.object?.isMesh
        && isEffectivelyVisible(h.object, obj)
        && !h.object.userData?.isBoneHelper
        && !h.object.userData?.isGizmoProxy
      ));
    } catch {
      hits = [];
    }
    if (hits.length) exact = hits[0];
  }
  if (exact) return { distance: exact.distance, point: exact.point.clone(), approx: false };
  // Real meshes need a triangle hit; bounds fallback is only for splats / point clouds.
  if (!allowBounds) return null;
  const kind = classifyViewportObject(obj);
  if (kind !== 'splat' && kind !== 'points' && kind !== 'empty') return null;

  const bounds = localBounds && !localBounds.isEmpty() ? localBounds : computeLocalBounds(obj);
  if (bounds.isEmpty()) return null;
  localBoundsToWorld(obj, bounds, _hitBox);
  // Camera inside a room-sized bbox → every ray "hits"; ignore those.
  if (_hitBox.containsPoint(raycaster.ray.origin)) return null;
  const pt = raycaster.ray.intersectBox(_hitBox, _hitPt);
  if (!pt) return null;
  return { distance: raycaster.ray.origin.distanceTo(pt), point: pt.clone(), approx: true };
}

/**
 * Pick the nearest object: exact hits beat bounds-only hits.
 * @param {THREE.Raycaster} raycaster
 * @param {{ object: THREE.Object3D, localBounds?: THREE.Box3 }[]} entries
 */
export function pickViewportObject(raycaster, entries) {
  let best = null;
  for (const entry of entries || []) {
    const hit = hitTestViewportObject(raycaster, entry.object, entry.localBounds);
    if (!hit) continue;
    if (!best
      || (best.hit.approx && !hit.approx)
      || (best.hit.approx === hit.approx && hit.distance < best.hit.distance)) {
      best = { entry, hit };
    }
  }
  return best;
}
