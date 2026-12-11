/**
 * Multi-object viewport bookkeeping.
 *
 * Rule: adding an object never replaces another object in the viewport — except a
 * new VRM replaces existing VRMs. The newest player-layer load is `currentModel`
 * (animation, rig, render modes, mesh tools follow it); earlier loads stay in the
 * scene as "extras". World env splats / meshes / props that a new world load would
 * have cleared are kept as extras too.
 *
 * Delete removes an object from the scene only (never files) and returns a record
 * that `restoreViewportObject` uses for Undo, so resources are not disposed.
 */
import { disposeSplatMesh } from './sparkSplatManager.js';
import { getLinkedFollowers, resolveGroupPrimary, setHiddenUserRef } from './linkedGroupRegistry.js';

/** Scene-manager fields that can point at a viewport object. */
const SLOTS = [
  'currentModel',
  'currentSplat',
  'headSplatOverlay',
  'worldEnvironmentSplat',
  'worldEnvironmentMesh',
  'worldColliderMesh',
];

/** @param {any} obj */
export function isVrmObject(obj) {
  return Boolean(obj?.userData?.vrm);
}

/** @param {any} sm */
export function getExtraViewportObjects(sm) {
  if (!sm) return [];
  if (!Array.isArray(sm.extraViewportObjects)) sm.extraViewportObjects = [];
  return sm.extraViewportObjects;
}

function addExtra(sm, obj) {
  const extras = getExtraViewportObjects(sm);
  if (obj && !extras.includes(obj)) extras.push(obj);
}

function removeExtra(sm, obj) {
  const extras = getExtraViewportObjects(sm);
  const i = extras.indexOf(obj);
  if (i >= 0) extras.splice(i, 1);
}

function disposeObject(obj) {
  if (!obj) return;
  if (obj.userData?.isGaussianSplat) {
    disposeSplatMesh(obj);
    return;
  }
  obj.traverse?.((child) => {
    if (!child.isMesh && !child.isPoints) return;
    child.geometry?.dispose?.();
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    mats.forEach((m) => m?.dispose?.());
  });
}

/** Remove + dispose permanently (VRM-replaces-VRM only). */
function destroyObject(sm, obj) {
  if (!obj) return;
  sm.objectGizmos?._destroyEntry?.(obj.uuid);
  const bound = obj.userData?.boundSplat;
  if (bound) {
    bound.parent?.remove(bound);
    disposeSplatMesh(bound);
    if (sm.currentSplat === bound) sm.currentSplat = null;
  }
  obj.parent?.remove(obj);
  removeExtra(sm, obj);
  disposeObject(obj);
}

/**
 * Called by loadModel before committing a new player-layer object.
 * @param {any} sm
 * @param {{ incomingIsVrm?: boolean, keptSplat?: any }} opts
 * @returns {{ retained: any[], removed: any[] }}
 */
export function retainViewportObjectsForAdd(sm, opts = {}) {
  const retained = [];
  const removed = [];
  const { incomingIsVrm = false, keptSplat = null } = opts;
  const cur = sm.currentModel;

  if (incomingIsVrm) {
    for (const extra of [...getExtraViewportObjects(sm)]) {
      if (isVrmObject(extra)) {
        destroyObject(sm, extra);
        removed.push(extra);
      }
    }
  }

  if (cur) {
    if (cur === keptSplat) {
      // Player gaussian that the incoming VRM will skin — rebound by loadModel.
    } else if (incomingIsVrm && isVrmObject(cur)) {
      if (sm.currentSplat && sm.currentSplat !== cur && sm.currentSplat.userData?.skinnedToRig) {
        setHiddenUserRef(cur, 'boundSplat', sm.currentSplat);
      }
      destroyObject(sm, cur);
      removed.push(cur);
    } else {
      if (sm.currentSplat && sm.currentSplat !== cur && sm.currentSplat.userData?.skinnedToRig) {
        setHiddenUserRef(cur, 'boundSplat', sm.currentSplat); // splat stays skinned to its retained rig
      }
      addExtra(sm, cur);
      retained.push(cur);
    }
  }
  sm.currentModel = null;
  sm.currentVRM = null;
  if (sm.currentSplat !== keptSplat) sm.currentSplat = null;
  return { retained, removed };
}

/**
 * Called before a world load that would clear the environment: keep the existing
 * env splat / env mesh / props in the scene as extras (collider & nav still reset).
 * @param {any} sm
 */
export function retainWorldEnvironmentForAdd(sm) {
  const retained = [];
  for (const key of ['worldEnvironmentSplat', 'worldEnvironmentMesh']) {
    const obj = sm[key];
    if (obj && obj.parent) {
      obj.visible = true;
      addExtra(sm, obj);
      retained.push(obj);
    }
    sm[key] = null;
  }
  for (const prop of sm.worldPropMeshes || []) {
    if (prop?.parent) {
      addExtra(sm, prop);
      retained.push(prop);
    }
  }
  sm.worldPropMeshes = [];
  return retained;
}

/**
 * Is `obj` parented under `root` (inclusive)?
 * @param {any} obj
 * @param {any} root
 */
function isUnder(obj, root) {
  let n = obj;
  while (n) {
    if (n === root) return true;
    n = n.parent;
  }
  return false;
}

/**
 * Head-splat occupants of a body (the slot holds one).
 * @param {any} sm
 * @param {any} body
 * @returns {any[]}
 */
export function findHeadSplatsOnBody(sm, body) {
  if (!sm || !body) return [];
  const out = [];
  const isHeadOnBody = (o) => Boolean(o?.userData?.isHeadSplatOverlay && isUnder(o, body));
  if (isHeadOnBody(sm.headSplatOverlay)) out.push(sm.headSplatOverlay);
  for (const extra of getExtraViewportObjects(sm)) {
    if (isHeadOnBody(extra) && !out.includes(extra)) out.push(extra);
  }
  body.traverse?.((n) => {
    if (isHeadOnBody(n) && !out.includes(n)) out.push(n);
  });
  return out;
}

/**
 * Rig-splat occupants of a skinned model (the slot holds one).
 * @param {any} sm
 * @param {any} model
 * @returns {any[]}
 */
export function findRigSplatsOnModel(sm, model) {
  if (!sm || !model) return [];
  const out = [];
  const isRigOnModel = (o) => {
    if (!o || o === model || !o.userData?.skinnedToRig) return false;
    if (o.userData.skinRoot) return o.userData.skinRoot === model;
    if (model.userData?.boundSplat === o) return true;
    if (isUnder(o, model)) return true;
    // Legacy attaches may lack skinRoot; treat the active rig splat as this model's.
    return sm.currentSplat === o && sm.currentModel === model;
  };
  const candidates = [
    sm.currentSplat,
    model.userData?.boundSplat,
    ...getExtraViewportObjects(sm),
    ...(sm.playerRoot?.children || []),
  ];
  for (const o of candidates) {
    if (isRigOnModel(o) && !out.includes(o)) out.push(o);
  }
  return out;
}

/**
 * Remove previous slot occupants from the viewport (scene only, never disk).
 * Undo restores them and removes `incoming`, so the slot stays at one occupant.
 * @param {any} sm
 * @param {any[]} previous
 * @param {any} incoming
 * @returns {any[]} removed objects
 */
export function replaceSlotOccupants(sm, previous, incoming) {
  const prev = (previous || []).filter((o) => o && o !== incoming);
  if (!prev.length) return [];
  const recs = prev.map((o) => deleteViewportObject(sm, o)).filter(Boolean);
  const adj = sm.mesh2MotionAdjuster;
  if (adj?.history && recs.length) {
    adj.history.pushAction({
      label: 'Replace attachment',
      undo: () => {
        recs._incomingRec = incoming ? deleteViewportObject(sm, incoming) : null;
        recs.forEach((r) => restoreViewportObject(sm, r));
      },
      redo: () => {
        recs.forEach((r, i) => {
          recs[i] = deleteViewportObject(sm, r.object) || r;
        });
        if (recs._incomingRec) restoreViewportObject(sm, recs._incomingRec);
      },
    });
    adj._emitChanged?.();
  }
  return prev;
}

/**
 * Remove extras whose parent is under `root` (explicit Clear actions).
 * @param {any} sm
 * @param {any} root
 */
export function clearExtrasUnder(sm, root) {
  for (const extra of [...getExtraViewportObjects(sm)]) {
    let p = extra.parent;
    let under = !root;
    while (p && !under) {
      if (p === root) under = true;
      p = p.parent;
    }
    if (under || !extra.parent) destroyObject(sm, extra);
  }
}

/**
 * Delete an object from the scene (not from disk). Returns a restore record.
 * @param {any} sm
 * @param {any} obj
 */
function deleteOne(sm, obj) {
  if (!obj) return null;
  const parent = obj.parent;
  const index = parent ? parent.children.indexOf(obj) : -1;
  const slots = SLOTS.filter((k) => sm[k] === obj);
  const wasExtra = getExtraViewportObjects(sm).includes(obj);
  const wasCurrentVRM = slots.includes('currentModel') && sm.currentVRM && sm.currentVRM === obj.userData?.vrm;
  const bound = obj.userData?.boundSplat || (slots.includes('currentModel') && sm.currentSplat
    && sm.currentSplat !== obj && sm.currentSplat.userData?.skinnedToRig ? sm.currentSplat : null);
  const boundParent = bound?.parent || null;

  const adj = sm.mesh2MotionAdjuster;
  if (adj?.attachedTarget) {
    let n = adj.attachedTarget;
    let inside = false;
    while (n) {
      if (n === obj) inside = true;
      n = n.parent;
    }
    if (inside) adj.detach?.({ restoreWorld: false, focus: false });
  }
  sm.objectGizmos?.hide?.(obj);

  for (const k of slots) sm[k] = null;
  if (slots.includes('currentModel')) {
    if (wasCurrentVRM) sm.currentVRM = null;
    if (bound && sm.currentSplat === bound) sm.currentSplat = null;
  }
  removeExtra(sm, obj);
  parent?.remove(obj);
  if (bound) bound.parent?.remove(bound);

  let promoted = null;
  if (slots.includes('currentModel')) {
    // Keep Studio features working: promote the newest remaining player object.
    const extras = getExtraViewportObjects(sm);
    for (let i = extras.length - 1; i >= 0; i -= 1) {
      const cand = extras[i];
      if (cand.parent && !cand.userData?.isWorldEnvironment && !cand.userData?.isHeadSplatOverlay
        && cand !== sm.worldEnvironmentSplat && cand !== sm.worldEnvironmentMesh) {
        promoted = cand;
        break;
      }
    }
    if (promoted) {
      removeExtra(sm, promoted);
      sm.currentModel = promoted;
      if (isVrmObject(promoted)) sm.currentVRM = promoted.userData.vrm;
      sm.emit?.('modelLoaded', { model: promoted });
    } else {
      sm.emit?.('modelCleared');
    }
  }
  if (slots.some((k) => k.startsWith('world'))) {
    sm.emit?.('worldEnvironmentVisibilityChanged', sm.getWorldEnvironmentLayerVisibility?.() || {});
  }
  sm.emit?.('viewportObjectsChanged', { removed: obj.uuid });
  return { object: obj, parent, index, slots, wasExtra, wasCurrentVRM, bound, boundParent, promoted };
}

/**
 * Delete an object from the scene (not from disk). A linked group (world splat +
 * env mesh + collider) is deleted as one; asking for any member deletes them all.
 * @param {any} sm
 * @param {any} obj
 */
export function deleteViewportObject(sm, obj) {
  if (!obj) return null;
  const primary = resolveGroupPrimary(obj);
  const followers = getLinkedFollowers(primary).map((l) => l.object);
  const rec = deleteOne(sm, primary);
  if (!rec) return null;
  rec.followers = followers.map((f) => deleteOne(sm, f)).filter(Boolean);
  if (rec.followers.length) {
    sm.emit?.('worldEnvironmentVisibilityChanged', sm.getWorldEnvironmentLayerVisibility?.() || {});
  }
  return rec;
}

/**
 * Undo a delete (restores the whole linked group).
 * @param {any} sm
 * @param {ReturnType<typeof deleteViewportObject>} rec
 */
export function restoreViewportObject(sm, rec) {
  if (!rec?.object) return;
  restoreOne(sm, rec);
  for (const f of [...(rec.followers || [])].reverse()) restoreOne(sm, f);
  if (rec.followers?.length) {
    sm.emit?.('worldEnvironmentVisibilityChanged', sm.getWorldEnvironmentLayerVisibility?.() || {});
  }
}

function restoreOne(sm, rec) {
  if (!rec?.object) return;
  const { object: obj, parent, index } = rec;
  if (parent) {
    parent.add(obj);
    // keep original child order where possible
    const kids = parent.children;
    const cur = kids.indexOf(obj);
    if (index >= 0 && index < kids.length && cur !== index) {
      kids.splice(cur, 1);
      kids.splice(index, 0, obj);
    }
  }
  if (rec.bound && rec.boundParent) rec.boundParent.add(rec.bound);
  let modelChanged = false;
  for (const k of rec.slots) {
    const occupant = sm[k];
    if (occupant && occupant !== obj) addExtra(sm, occupant);
    sm[k] = obj;
    if (k === 'currentModel') modelChanged = true;
  }
  if (modelChanged) {
    if (rec.promoted && rec.promoted !== obj) addExtra(sm, rec.promoted);
    sm.currentVRM = isVrmObject(obj) ? obj.userData.vrm : null;
    if (rec.bound) sm.currentSplat = rec.bound;
    sm.emit?.('modelLoaded', { model: obj });
  }
  if (rec.wasExtra || !rec.slots.length) addExtra(sm, obj);
  if (rec.slots.some((k) => k.startsWith('world'))) {
    sm.emit?.('worldEnvironmentVisibilityChanged', sm.getWorldEnvironmentLayerVisibility?.() || {});
  }
  sm.emit?.('viewportObjectsChanged', { restored: obj.uuid });
}
