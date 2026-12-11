/**
 * Per-object transform gizmos for every viewport object (GLB/GLTF/FBX/VRM/OBJ,
 * mesh/point PLY, Spark Gaussian splats, world env mesh/splat).
 *
 * - Same TransformControls gizmo as the Adjuster bone gizmo (size 0.85). Exactly one
 *   gizmo per object: double-click select, the right-click menu and the Adjuster
 *   button all show/hide this same gizmo. Every object starts hidden.
 * - Translate / rotate gizmos are world-aligned (default facing; they do not turn
 *   with the object). Scale gizmos follow the object's local axes so the handles
 *   match the stretch direction. Switching Channel updates the orientation immediately.
 *   Rotating still turns the object about the selected pivot.
 * - Right-click (no drag) emits `viewportContextMenu` {uuid|null, clientX, clientY};
 *   the Adjuster renders the menu. Right-drag still pans.
 * - A world splat + its environment mesh + invisible collider are one linked group
 *   (see linkedGroupRegistry.js): one entry here, one gizmo, one pivot (combined bounds).
 * - Pivot (Center / Top / Bottom of the object bounds) places the gizmo; rotation
 *   happens about that point. Translate/scale are pivot-agnostic, and changing the
 *   pivot never moves the object (only the gizmo handle moves).
 *
 * The gizmo drives an invisible proxy Object3D at the pivot; drag deltas are
 * applied back onto the real object (see applyProxyDelta).
 */
import * as THREE from './three.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { captureTransformSnapshot } from './mesh2MotionTransformHistory.js';
import {
  getLinkedFollowers,
  isLinkedFollower,
  refreshViewportColliderLinks,
  resolveGroupPrimary,
  shouldHideColliderFromList,
} from './linkedGroupRegistry.js';
import {
  applyProxyDelta,
  computeLocalBounds,
  computeWorldPivot,
  ensureTransformBaseline,
  normalizePivotMode,
  pickViewportObject,
} from './viewportObjectTransform.js';

const CLICK_SLOP_PX2 = 36;

/**
 * Viewport roots the Adjuster / gizmos can edit.
 * @param {any} sm SceneManager-like
 * @returns {THREE.Object3D[]}
 */
export function listViewportObjects(sm) {
  if (!sm) return [];
  // World splat + env mesh + collider, plus any object with a collision / nav mesh.
  refreshViewportColliderLinks(sm, { onMoved: (p) => sm.objectGizmos?._onLinkedGroupMoved?.(p) });
  const roots = [
    sm.currentModel, sm.currentSplat, sm.headSplatOverlay,
    sm.worldEnvironmentSplat, sm.worldEnvironmentMesh,
    ...(Array.isArray(sm.extraViewportObjects) ? sm.extraViewportObjects : []),
    ...(Array.isArray(sm.worldPropMeshes) ? sm.worldPropMeshes : []),
  ].filter(Boolean);
  const out = [];
  const push = (obj) => {
    if (!obj || out.includes(obj)) return;
    if (!obj.parent) return; // not in the scene
    if (isLinkedFollower(obj)) return; // followers are part of their primary's entry
    if (shouldHideColliderFromList(obj, roots)) return;
    out.push(obj);
  };
  push(sm.currentModel);
  push(sm.currentSplat);
  push(sm.headSplatOverlay);
  push(sm.worldEnvironmentSplat);
  push(sm.worldEnvironmentMesh);
  if (Array.isArray(sm.extraViewportObjects)) sm.extraViewportObjects.forEach(push);
  // Bound / nested attachments that are not in a slot or the extras list.
  for (const o of [...out]) {
    push(o.userData?.boundSplat);
    o.traverse?.((n) => {
      if (n !== o && (n.userData?.isHeadSplatOverlay || n.userData?.skinnedToRig)) push(n);
    });
  }
  // Baseline = pose as first seen (as loaded); resets / "Set as zero" use it.
  out.forEach((o) => ensureTransformBaseline(o));
  return out;
}

export function createSceneManagerObjectGizmos(sceneManager) {
  return new SceneManagerObjectGizmos(sceneManager);
}

export class SceneManagerObjectGizmos {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    /** @type {Map<string, any>} */
    this.entries = new Map();
    /** @type {import('./viewportObjectTransform.js').PivotMode} */
    this.pivotMode = 'center';
    /** @type {'translate'|'rotate'|'scale'} */
    this.mode = 'translate';
    /** Object gizmos are always world-aligned (default facing). */
    this.space = 'world';
    this._rightDown = null;
    this._raf = 0;
    this._bound = false;
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onContextMenu = this._onContextMenu.bind(this);
    this._tick = this._tick.bind(this);
    this._onSceneChanged = () => {
      refreshViewportColliderLinks(this.sceneManager, {
        onMoved: (p) => this._onLinkedGroupMoved(p),
      });
      this.prune();
    };
    this._floorTimer = 0;
  }

  /**
   * A linked group moved (gizmo, numbers, reset, undo…). The collider is queried by
   * live world raycasts, so nothing needs rebuilding; only refresh the XR floor
   * alignment (debounced) so a headset session stays seated on the moved collider.
   */
  _onLinkedGroupMoved(primary) {
    const sm = this.sceneManager;
    sm.emit?.('linkedGroupMoved', { uuid: primary.uuid });
    if (!sm.xrSession || typeof setTimeout !== 'function') return;
    if (!getLinkedFollowers(primary).some((l) => l.object.userData?.isWorldCollider)) return;
    clearTimeout(this._floorTimer);
    this._floorTimer = setTimeout(() => {
      this._floorTimer = 0;
      try {
        sm._applyXrFloorAlignmentIfActive?.();
      } catch (err) {
        console.warn('[Gizmo] XR floor re-align failed:', err?.message || err);
      }
    }, 200);
  }

  ensureInitialized() {
    if (this._bound) return;
    const el = this._element();
    if (!el) return;
    el.addEventListener('pointerdown', this._onPointerDown);
    el.addEventListener('pointerup', this._onPointerUp);
    el.addEventListener('contextmenu', this._onContextMenu);
    const sm = this.sceneManager;
    sm.on?.('modelLoaded', this._onSceneChanged);
    sm.on?.('modelCleared', this._onSceneChanged);
    sm.on?.('worldLoaded', this._onSceneChanged);
    sm.on?.('viewportObjectsChanged', this._onSceneChanged);
    sm.on?.('worldColliderLoaded', this._onSceneChanged);
    sm.on?.('worldEnvironmentMeshLoaded', this._onSceneChanged);
    this._bound = true;
  }

  dispose() {
    const el = this._element();
    if (el && this._bound) {
      el.removeEventListener('pointerdown', this._onPointerDown);
      el.removeEventListener('pointerup', this._onPointerUp);
      el.removeEventListener('contextmenu', this._onContextMenu);
    }
    const sm = this.sceneManager;
    sm.off?.('modelLoaded', this._onSceneChanged);
    sm.off?.('modelCleared', this._onSceneChanged);
    sm.off?.('worldLoaded', this._onSceneChanged);
    sm.off?.('viewportObjectsChanged', this._onSceneChanged);
    sm.off?.('worldColliderLoaded', this._onSceneChanged);
    sm.off?.('worldEnvironmentMeshLoaded', this._onSceneChanged);
    clearTimeout(this._floorTimer);
    this._bound = false;
    for (const uuid of [...this.entries.keys()]) this._destroyEntry(uuid);
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _element() {
    const sm = this.sceneManager;
    return sm?.renderer?.domElement || null;
  }

  listObjects() {
    return listViewportObjects(this.sceneManager);
  }

  /** @param {THREE.Object3D} obj */
  findByUuid(uuid) {
    if (this.entries.has(uuid)) return this.entries.get(uuid).object;
    return this.listObjects().find((o) => o.uuid === uuid) || null;
  }

  _entry(obj, create = true) {
    let e = this.entries.get(obj.uuid);
    if (!e && create) {
      e = { object: obj, visible: false, tc: null, proxy: null, localBounds: null, drag: null };
      this.entries.set(obj.uuid, e);
    }
    return e || null;
  }

  _bounds(e, refresh = false) {
    if (!e.localBounds || refresh || e.localBounds.isEmpty()) {
      e.localBounds = computeLocalBounds(e.object);
    }
    return e.localBounds;
  }

  _ensureGizmo(e) {
    const sm = this.sceneManager;
    if (e.tc || !sm?.camera || !sm?.renderer || !sm?.scene) return Boolean(e.tc);
    const proxy = new THREE.Object3D();
    proxy.name = `GizmoPivot:${e.object.name || e.object.uuid.slice(0, 8)}`;
    proxy.userData.isGizmoProxy = true;
    sm.scene.add(proxy);
    const tc = new TransformControls(sm.camera, sm.renderer.domElement);
    tc.setSize(0.85);
    tc.setSpace('world');
    tc.setMode(this.mode);
    const helper = tc.getHelper();
    helper.userData.isGizmoProxy = true;
    sm.scene.add(helper);
    tc.addEventListener('dragging-changed', (event) => {
      if (sm.controls) sm.controls.enabled = !event.value;
      const adj = sm.mesh2MotionAdjuster;
      if (adj) adj._suppressClickUntil = performance.now() + 250;
      if (event.value) this._beginDrag(e);
      else this._endDrag(e);
    });
    tc.addEventListener('objectChange', () => {
      if (!e.drag) return;
      const adj = sm.mesh2MotionAdjuster;
      applyProxyDelta({
        object: e.object,
        mode: e.drag.mode,
        proxy: e.proxy,
        objectStartWorld: e.drag.objectStartWorld,
        objectStartScale: e.drag.objectStartScale,
        proxyStartWorld: e.drag.proxyStartWorld,
        proxyStartScale: e.drag.proxyStartScale,
        // Per-channel axis locks + uniform scale (Adjuster panel) also bind the gizmo.
        locks: adj?.axisLocks?.array?.(e.drag.mode) || null,
        uniform: e.drag.mode === 'scale' && Boolean(adj?.uniformScale),
      });
      sm.mesh2MotionAdjuster?.refresh?.();
    });
    e.tc = tc;
    e.proxy = proxy;
    return true;
  }

  _beginDrag(e) {
    const obj = e.object;
    obj.updateWorldMatrix(true, false);
    e.proxy.updateWorldMatrix(true, false);
    e.drag = {
      mode: this.mode,
      snapshot: captureTransformSnapshot(obj),
      objectStartWorld: obj.matrixWorld.clone(),
      objectStartScale: obj.scale.clone(),
      proxyStartWorld: e.proxy.matrixWorld.clone(),
      proxyStartScale: e.proxy.scale.clone(),
    };
  }

  _endDrag(e) {
    const drag = e.drag;
    e.drag = null;
    if (!drag) return;
    const adj = this.sceneManager.mesh2MotionAdjuster;
    if (adj?.history && drag.snapshot) {
      adj.history.push([drag.snapshot]);
      adj._lastGizmoTarget = e.object;
      adj._emitChanged?.();
    }
    this.syncProxy(e);
    this.sceneManager.emit?.('objectGizmoChanged', { uuid: e.object.uuid });
  }

  /**
   * Place the proxy at the pivot, unit scale.
   * Translate / rotate: world-aligned (default facing).
   * Scale: object's local axes, so the handles match the stretch direction.
   */
  syncProxy(e) {
    if (!e?.proxy || e.drag) return;
    const obj = e.object;
    const bounds = this._bounds(e);
    computeWorldPivot(obj, bounds, this.pivotMode, e.proxy.position);
    if (this.mode === 'scale') obj.getWorldQuaternion(e.proxy.quaternion);
    else e.proxy.quaternion.identity();
    e.proxy.scale.set(1, 1, 1);
    e.proxy.updateMatrixWorld(true);
  }

  _gizmoSpace() {
    return this.mode === 'scale' ? 'local' : 'world';
  }

  isVisible(obj) {
    const o = resolveGroupPrimary(obj);
    return Boolean(o && this.entries.get(o.uuid)?.visible);
  }

  show(obj) {
    if (!obj) return false;
    obj = resolveGroupPrimary(obj); // a linked follower shows its group's one gizmo
    const e = this._entry(obj);
    if (!this._ensureGizmo(e)) return false;
    this._bounds(e, true);
    this.syncProxy(e);
    e.tc.attach(e.proxy);
    e.tc.enabled = true;
    e.tc.getHelper().visible = true;
    e.visible = true;
    this._startLoop();
    this._emitVisibility(e);
    return true;
  }

  hide(obj) {
    const o = resolveGroupPrimary(obj);
    const e = o && this.entries.get(o.uuid);
    if (!e) return;
    if (e.tc) {
      e.tc.detach();
      e.tc.enabled = false;
      e.tc.getHelper().visible = false;
    }
    e.visible = false;
    e.drag = null;
    this._emitVisibility(e);
  }

  toggle(obj) {
    if (!obj) return false;
    obj = resolveGroupPrimary(obj);
    if (this.isVisible(obj)) {
      this.hide(obj);
      return false;
    }
    return this.show(obj);
  }

  hideAll() {
    for (const e of this.entries.values()) this.hide(e.object);
  }

  _emitVisibility(e) {
    this.sceneManager.emit?.('objectGizmoVisibilityChanged', {
      uuid: e.object.uuid,
      visible: e.visible,
      visibleCount: [...this.entries.values()].filter((x) => x.visible).length,
    });
  }

  /** @param {'center'|'top'|'bottom'} mode */
  setPivotMode(mode) {
    this.pivotMode = normalizePivotMode(mode);
    for (const e of this.entries.values()) this.syncProxy(e);
    this.sceneManager.emit?.('objectGizmoPivotChanged', { pivot: this.pivotMode });
  }

  /** World pivot point for an object (used by Adjuster numeric rotation). */
  getPivotWorld(obj, target = new THREE.Vector3()) {
    const e = this._entry(obj);
    return computeWorldPivot(obj, this._bounds(e), this.pivotMode, target);
  }

  /** @param {'translate'|'rotate'|'scale'} mode */
  setMode(mode) {
    if (mode !== 'translate' && mode !== 'rotate' && mode !== 'scale') return;
    this.mode = mode;
    const space = this._gizmoSpace();
    for (const e of this.entries.values()) {
      e.tc?.setMode(mode);
      e.tc?.setSpace(space);
      this.syncProxy(e);
    }
  }

  /**
   * Translate / rotate stay world-aligned regardless of the Adjuster Space setting
   * (that setting still drives bone gizmos and the numeric translate fields).
   * Scale uses local space so the handles follow the object's axes.
   */
  setSpace() {
    const space = this._gizmoSpace();
    for (const e of this.entries.values()) e.tc?.setSpace(space);
  }

  /** Hide gizmos of any object that contains `node` (e.g. when a bone is selected). */
  hideAncestorsOf(node) {
    for (const e of this.entries.values()) {
      if (!e.visible) continue;
      let n = node;
      while (n) {
        if (n === e.object) {
          this.hide(e.object);
          break;
        }
        n = n.parent;
      }
    }
  }

  /** Drop gizmos for objects that left the scene; refresh bounds for the rest. */
  prune() {
    const live = new Set(this.listObjects().map((o) => o.uuid));
    for (const [uuid, e] of [...this.entries]) {
      if (!live.has(uuid) || !e.object.parent) this._destroyEntry(uuid);
      else e.localBounds = null;
    }
  }

  _destroyEntry(uuid) {
    const e = this.entries.get(uuid);
    if (!e) return;
    const sm = this.sceneManager;
    if (e.tc) {
      e.tc.detach();
      sm?.scene?.remove(e.tc.getHelper());
      e.tc.dispose?.();
    }
    if (e.proxy) sm?.scene?.remove(e.proxy);
    this.entries.delete(uuid);
    if (e.visible) {
      e.visible = false;
      this._emitVisibility(e);
    }
  }

  _startLoop() {
    if (this._raf || typeof requestAnimationFrame !== 'function') return;
    this._raf = requestAnimationFrame(this._tick);
  }

  _tick() {
    this._raf = 0;
    let any = false;
    for (const e of this.entries.values()) {
      if (!e.visible) continue;
      if (!e.object.parent) continue;
      any = true;
      if (!e.tc?.dragging) this.syncProxy(e);
    }
    if (any) this._raf = requestAnimationFrame(this._tick);
  }

  /**
   * @param {MouseEvent} event
   * @returns {THREE.Object3D|null}
   */
  pickAt(event) {
    const sm = this.sceneManager;
    const host = sm?.container || sm?.sceneHostElement || sm?.renderer?.domElement;
    if (!sm?.camera || !host) return null;
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    if (!sm.raycaster) sm.raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    sm.raycaster.setFromCamera(mouse, sm.camera);
    const entries = this.listObjects().map((object) => {
      const e = this._entry(object);
      return { object, localBounds: this._bounds(e) };
    });
    return pickViewportObject(sm.raycaster, entries)?.entry.object || null;
  }

  _onPointerDown(event) {
    if (event.button !== 2) return;
    this._rightDown = { x: event.clientX, y: event.clientY };
  }

  _onPointerUp(event) {
    if (event.button !== 2 || !this._rightDown) return;
    const dx = event.clientX - this._rightDown.x;
    const dy = event.clientY - this._rightDown.y;
    this._rightDown = null;
    if (dx * dx + dy * dy > CLICK_SLOP_PX2) return; // right-drag = pan, no menu
    if (!this.listObjects().length) return;
    const obj = this.pickAt(event);
    this.sceneManager.emit?.('viewportContextMenu', {
      uuid: obj?.uuid || null,
      clientX: event.clientX,
      clientY: event.clientY,
    });
  }

  _onContextMenu(event) {
    // Our menu replaces the browser menu over the viewport while objects exist.
    if (this.listObjects().length) event.preventDefault();
  }
}
