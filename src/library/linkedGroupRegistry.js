/**
 * Linked viewport groups: a primary object plus followers that must act as one.
 *
 * Example: a world Gaussian splat (primary) + its baked environment mesh (GLB) +
 * the invisible locomotion/collision mesh. Every transform of the primary (gizmo,
 * numeric edits, resets, Set as zero, Undo/Redo) is mirrored onto the followers by
 * keeping `follower.matrixWorld = primary.matrixWorld · rel`, where `rel` is the
 * relative matrix captured when the link was made.
 *
 * Why a registry instead of re-parenting: the world / physics / XR code expects the
 * env mesh, collider and splat to stay direct children of `worldRoot` and reads them
 * through `sceneManager.worldColliderMesh` etc. The registry leaves the scene graph
 * untouched. Colliders are queried with live `matrixWorld` raycasts (three-mesh-bvh
 * trees live in geometry space), so mirroring the world matrix keeps collision and
 * walk-surface queries consistent with no BVH rebuild.
 *
 * Links live in WeakMaps (not userData) so exporters/serializers never see object
 * cycles.
 */
import * as THREE from './three.js';

/** @typedef {{ object: THREE.Object3D, rel: THREE.Matrix4 }} LinkedFollower */

const groups = new WeakMap(); // primary → { links, last, onMoved, origUpdate }
const primaryOf = new WeakMap(); // follower → primary

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

/** Non-enumerable object reference on userData (keeps JSON export cycle-free). */
export function setHiddenUserRef(obj, key, value) {
  if (!obj?.userData) return;
  Object.defineProperty(obj.userData, key, {
    value,
    enumerable: false,
    configurable: true,
    writable: true,
  });
}

/** @param {THREE.Object3D|null|undefined} obj @returns {LinkedFollower[]} live followers */
export function getLinkedFollowers(obj) {
  const g = obj && groups.get(obj);
  if (!g) return [];
  return g.links.filter((l) => l.object.parent);
}

/** The primary of a linked follower (or the object itself). */
export function resolveGroupPrimary(obj) {
  const p = obj && primaryOf.get(obj);
  return p && p.parent ? p : obj;
}

/** @param {THREE.Object3D|null|undefined} obj */
export function isLinkedFollower(obj) {
  const p = obj && primaryOf.get(obj);
  return Boolean(p && p.parent);
}

/** Primary + live followers. */
export function getGroupMembers(obj) {
  const primary = resolveGroupPrimary(obj);
  if (!primary) return [];
  return [primary, ...getLinkedFollowers(primary).map((l) => l.object)];
}

function writeWorld(follower, worldMatrix) {
  _m.copy(worldMatrix);
  if (follower.parent) {
    follower.parent.updateWorldMatrix?.(true, false);
    _m.premultiply(follower.parent.matrixWorld.clone().invert());
  }
  _m.decompose(_p, _q, _s);
  follower.position.copy(_p);
  follower.quaternion.copy(_q);
  follower.scale.copy(_s);
  follower.updateMatrixWorld(true);
}

function sameElements(a, b) {
  if (!a || !b) return false;
  for (let i = 0; i < 16; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Re-pose followers from the primary's current world matrix (no-op if unchanged).
 * @param {THREE.Object3D} primary
 * @returns {boolean} true when followers moved
 */
export function syncLinkedFollowers(primary) {
  const g = groups.get(primary);
  if (!g) return false;
  const pm = primary.matrixWorld.elements;
  if (sameElements(g.last, pm)) return false;
  g.last = pm.slice();
  for (const link of g.links) {
    if (!link.object.parent) continue;
    _m.multiplyMatrices(primary.matrixWorld, link.rel);
    writeWorld(link.object, _m);
  }
  g.onMoved?.(primary);
  return true;
}

function installSync(primary, g) {
  if (g.installed) return;
  const orig = primary.updateMatrixWorld;
  g.origOwn = Object.prototype.hasOwnProperty.call(primary, 'updateMatrixWorld') ? orig : null;
  primary.updateMatrixWorld = function updateMatrixWorldLinked(force) {
    orig.call(this, force);
    syncLinkedFollowers(this);
  };
  g.installed = true;
}

/**
 * Link followers to a primary so they transform together.
 * Safe to call repeatedly; already-linked followers keep their relative pose.
 * @param {THREE.Object3D} primary
 * @param {THREE.Object3D[]} followers
 * @param {{ onMoved?: (primary: THREE.Object3D) => void }} [opts]
 * @returns {LinkedFollower[]} links created now
 */
export function linkViewportObjects(primary, followers, opts = {}) {
  if (!primary) return [];
  let g = groups.get(primary);
  if (!g) {
    g = { links: [], last: null, onMoved: null, installed: false, origOwn: null };
    groups.set(primary, g);
  }
  if (opts.onMoved) g.onMoved = opts.onMoved;
  primary.updateWorldMatrix?.(true, false);
  const created = [];
  for (const f of followers || []) {
    if (!f || f === primary || !f.parent) continue;
    if (primaryOf.get(f) === primary && g.links.some((l) => l.object === f)) continue;
    f.updateWorldMatrix?.(true, false);
    const rel = new THREE.Matrix4()
      .copy(primary.matrixWorld)
      .invert()
      .multiply(f.matrixWorld);
    const link = { object: f, rel };
    g.links.push(link);
    primaryOf.set(f, primary);
    created.push(link);
  }
  g.last = primary.matrixWorld.elements.slice();
  installSync(primary, g);
  return created;
}

/** Remove one follower, or the whole group when `follower` is omitted. */
export function unlinkViewportObjects(primary, follower = null) {
  const g = primary && groups.get(primary);
  if (!g) return;
  const keep = [];
  for (const l of g.links) {
    if (!follower || l.object === follower) primaryOf.delete(l.object);
    else keep.push(l);
  }
  g.links = keep;
  if (!keep.length) {
    if (g.installed) {
      if (g.origOwn) primary.updateMatrixWorld = g.origOwn;
      else delete primary.updateMatrixWorld;
    }
    groups.delete(primary);
  }
}

/**
 * Link a world's env splat / env mesh / locomotion collider into one group.
 * Primary = env splat, else env mesh. Called lazily (idempotent).
 * @param {any} sm SceneManager-like
 * @param {{ onMoved?: Function }} [opts]
 */
export function refreshWorldLinks(sm, opts = {}) {
  if (!sm) return null;
  const splat = sm.worldEnvironmentSplat?.parent ? sm.worldEnvironmentSplat : null;
  const mesh = sm.worldEnvironmentMesh?.parent ? sm.worldEnvironmentMesh : null;
  const collider = sm.worldColliderMesh?.parent ? sm.worldColliderMesh : null;
  const primary = splat || mesh;
  if (!primary) return null;
  const followers = [];
  if (splat && mesh) followers.push(mesh);
  if (collider) followers.push(collider);
  const todo = followers.filter((f) => primaryOf.get(f) !== primary);
  if (todo.length || !groups.has(primary)) {
    linkViewportObjects(primary, todo, opts);
  } else if (opts.onMoved) {
    groups.get(primary).onMoved = opts.onMoved;
  }
  return primary;
}

/** userData keys that may hold a collider / nav / physics mesh reference. */
const COLLIDER_REF_KEYS = [
  'colliderMesh',
  'collisionMesh',
  'navMesh',
  'navigationMesh',
  'physicsMesh',
  'boundCollider',
  'collider',
];

/** Unreal / DCC / Studio prefixes: UCX_ convex, UBX_ box, USP_ sphere, UCP_ capsule. */
const COLLIDER_PREFIX =
  /^(UCX_|UBX_|USP_|UCP_|UCL_|COL_|COLLIDER_|COLLISION_|NAVMESH_|NAV_MESH_|PHYS(?:ICS)?_|HITBOX_|HIT_BOX_)/i;
const COLLIDER_SUFFIX =
  /(_COL(?:LIDER)?|_COLLISION|_NAVMESH|_NAV_MESH|_PHYS(?:ICS)?|_HITBOX|_UCX)$/i;
const COLLIDER_EXACT =
  /^(collision|collider|navmesh|nav[_ -]?mesh|physics[_ -]?mesh|hitbox|ucx)$/i;

function baseName(name) {
  return String(name || '').trim().replace(/\.\d+$/, '');
}

/** True when a node name looks like a collision / nav / physics mesh, not a visual mesh. */
export function isColliderLikeName(name) {
  const n = baseName(name);
  if (!n) return false;
  return COLLIDER_PREFIX.test(n) || COLLIDER_SUFFIX.test(n) || COLLIDER_EXACT.test(n);
}

function isHelperNode(node) {
  if (!node) return true;
  if (node.isBone || node.isLine || node.isLineSegments || node.isCamera || node.isLight) return true;
  if (node.userData?.isBoneHelper || node.userData?.isHelper || node.userData?.isGizmo) return true;
  let n = node;
  while (n) {
    const name = String(n.name || '');
    if (name === '__attachedRigArmature__' || name.includes('TransformControls') || /Helper$/.test(name)) {
      return true;
    }
    if (n.userData?.isBoneHelper || n.userData?.isHelper) return true;
    n = n.parent;
  }
  return false;
}

function isUnder(obj, root) {
  let n = obj;
  while (n) {
    if (n === root) return true;
    n = n.parent;
  }
  return false;
}

function hasColliderFlag(obj) {
  const u = obj?.userData;
  return Boolean(
    u?.isWorldCollider
    || u?.isCollider
    || u?.isCollisionMesh
    || u?.isNavMesh
    || u?.isNavigationMesh
    || u?.isPhysicsMesh
    || u?.isLocomotionCollider
    || u?.isEmbeddedCollider,
  );
}

/**
 * A collision / nav / physics mesh (or a group of them).
 * Invisible-only is accepted for descendants (embedded GLB nodes) and for objects
 * already flagged; a nameless invisible root is not, so a hidden import stays selectable.
 * @param {THREE.Object3D|null|undefined} obj
 * @param {{ allowInvisible?: boolean }} [opts]
 */
export function isColliderLikeObject(obj, opts = {}) {
  if (!obj || isHelperNode(obj)) return false;
  if (hasColliderFlag(obj) || isColliderLikeName(obj.name)) return true;
  if (opts.allowInvisible === false) return false;
  // Descendants (and explicit allowInvisible): a fully hidden mesh/group is a collider.
  if (opts.allowInvisible && obj.visible === false) {
    let mesh = false;
    obj.traverse?.((n) => {
      if (n.isMesh) mesh = true;
    });
    return mesh || obj.isMesh;
  }
  return false;
}

function markCollider(obj, embedded) {
  if (!obj?.userData) return;
  obj.userData.isCollider = true;
  if (embedded) obj.userData.isEmbeddedCollider = true;
}

/**
 * Mark collider-named or invisible mesh descendants of `root`.
 * They already follow via the scene graph, so they are not re-linked (that would
 * double-apply the parent's transform). Callers skip them in the Object list.
 * @param {THREE.Object3D|null|undefined} root
 * @returns {THREE.Object3D[]}
 */
export function markEmbeddedColliders(root) {
  if (!root) return [];
  const found = [];
  root.traverse?.((n) => {
    if (n === root || isHelperNode(n)) return;
    if (!isColliderLikeObject(n, { allowInvisible: true })) return;
    // Only mark mesh nodes or groups whose name/flag identifies them (not every
    // intermediate group on the way to an invisible mesh).
    if (n.isMesh || hasColliderFlag(n) || isColliderLikeName(n.name) || n.visible === false) {
      markCollider(n, true);
      found.push(n);
    }
  });
  return found;
}

function refCollider(value) {
  if (!value || typeof value !== 'object') return null;
  if (value.isObject3D || value.isMesh || value.parent || value.uuid) return value;
  return null;
}

function namesPair(primary, collider) {
  const names = [primary.name, primary.userData?.sourceName, primary.userData?.sceneName]
    .map((n) => baseName(n))
    .filter(Boolean);
  if (!names.length) return false;
  const c = baseName(collider.name);
  if (!c) return false;
  const stripped = c.replace(COLLIDER_PREFIX, '').replace(COLLIDER_SUFFIX, '');
  const cNorm = c.toLowerCase();
  const sNorm = stripped.toLowerCase();
  return names.some((p) => {
    const n = p.toLowerCase();
    return sNorm === n || cNorm === n || cNorm === `ucx_${n}` || cNorm.startsWith(`${n}_`);
  });
}

/**
 * Colliders already parented under `primary` or sitting beside it (siblings / refs)
 * that should act as one with it.
 * @param {THREE.Object3D} primary
 * @param {THREE.Object3D[]} [candidates] other objects in the same scene (extras, props)
 * @returns {THREE.Object3D[]}
 */
export function findAttachedColliders(primary, candidates = []) {
  if (!primary) return [];
  const out = [];
  const add = (c) => {
    if (!c || c === primary || !c.parent || out.includes(c)) return;
    // Descendants already follow the parent — do not also matrix-link them.
    if (isUnder(c, primary)) return;
    out.push(c);
  };
  const ud = primary.userData || {};
  for (const key of COLLIDER_REF_KEYS) add(refCollider(ud[key]));
  const pool = new Set(candidates.filter(Boolean));
  primary.parent?.children?.forEach((c) => pool.add(c));
  for (const c of pool) {
    if (c === primary || isHelperNode(c) || isUnder(c, primary)) continue;
    if (primaryOf.get(c) && primaryOf.get(c) !== primary) continue;
    // Only refs ON the candidate that point at this visual object (colliderFor /
    // attachedTo). A visual object's own colliderMesh ref is read above — using
    // it the other way around would make the visual a follower of its collider.
    const pointsAt = c.userData?.colliderFor === primary
      || c.userData?.attachedTo === primary;
    if (pointsAt || (isColliderLikeObject(c) && namesPair(primary, c))) add(c);
  }
  return out;
}

/**
 * Attach a collider / nav / physics mesh to a visible object so they act as one.
 * Embedded (already a child) → mark only. Sibling or loose object → linkViewportObjects.
 * @param {THREE.Object3D} primary
 * @param {THREE.Object3D} collider
 * @param {{ onMoved?: Function }} [opts]
 * @returns {{ mode: 'embedded'|'linked', primary: THREE.Object3D, collider: THREE.Object3D }|null}
 */
export function attachColliderToObject(primary, collider, opts = {}) {
  if (!primary || !collider || collider === primary) return null;
  if (isUnder(collider, primary)) {
    markCollider(collider, true);
    return { mode: 'embedded', primary, collider };
  }
  if (!collider.parent) return null;
  markCollider(collider, false);
  setHiddenUserRef(primary, 'colliderMesh', collider);
  linkViewportObjects(primary, [collider], opts);
  return { mode: 'linked', primary, collider };
}

/**
 * Discover and attach colliders for one object (idempotent).
 * @param {THREE.Object3D} obj
 * @param {THREE.Object3D[]} [candidates]
 * @param {{ onMoved?: Function }} [opts]
 * @returns {THREE.Object3D[]} newly or already attached loose colliders
 */
export function refreshObjectColliderLinks(obj, candidates = [], opts = {}) {
  if (!obj?.parent) return [];
  markEmbeddedColliders(obj);
  const attached = findAttachedColliders(obj, candidates);
  for (const c of attached) attachColliderToObject(obj, c, opts);
  return attached;
}

function collectScanRoots(sm) {
  const out = [];
  const push = (o) => {
    if (o?.parent && !out.includes(o)) out.push(o);
  };
  push(sm.currentModel);
  push(sm.currentSplat);
  push(sm.headSplatOverlay);
  push(sm.worldEnvironmentSplat);
  push(sm.worldEnvironmentMesh);
  if (Array.isArray(sm.extraViewportObjects)) sm.extraViewportObjects.forEach(push);
  if (Array.isArray(sm.worldPropMeshes)) sm.worldPropMeshes.forEach(push);
  return out;
}

/**
 * Generic hook: link every viewport object that has an invisible collision / nav /
 * physics mesh (world packages, props, imported GLBs with UCX_ / *_collider nodes
 * or a bound collider mesh). Idempotent; call from listViewportObjects and loaders.
 * @param {any} sm
 * @param {{ onMoved?: Function }} [opts]
 */
export function refreshViewportColliderLinks(sm, opts = {}) {
  if (!sm) return;
  refreshWorldLinks(sm, opts);
  const roots = collectScanRoots(sm);
  for (const o of roots) {
    // Colliders and already-linked followers are never the visual primary.
    // (A standalone collider with no partner stays unlist-hidden and unlinked.)
    if (isLinkedFollower(o) || isColliderLikeObject(o)) continue;
    refreshObjectColliderLinks(o, roots, opts);
  }
}

/**
 * Hide collider-only objects from the Object list when they belong to a visual primary
 * (linked follower, marked embedded child, or collider-like descendant / partner).
 * A collider imported on its own (no visual partner) stays listed.
 * @param {THREE.Object3D} obj
 * @param {THREE.Object3D[]} [listedOrRoots]
 */
export function shouldHideColliderFromList(obj, listedOrRoots = []) {
  if (!obj) return false;
  if (isLinkedFollower(obj)) return true;
  if (obj.userData?.isEmbeddedCollider) return true;
  if (!isColliderLikeObject(obj) && !hasColliderFlag(obj) && !isColliderLikeName(obj.name)) return false;
  for (const root of listedOrRoots) {
    if (!root || root === obj) continue;
    if (isUnder(obj, root)) return true;
    if (primaryOf.get(obj) === root) return true;
  }
  return false;
}
