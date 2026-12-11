/**
 * Mesh2Motion-style Adjuster session: TransformControls gizmo, pick, focus, undo.
 * Patterns from scottpetrovic/mesh2motion-app (StepEditSkeleton + UndoRedoSystem).
 */
import * as THREE from './three.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import {
  captureTransformSnapshot,
  createTransformHistory,
} from './mesh2MotionTransformHistory.js';
import { computeBoneFocusCamera } from './boneFocusCamera.js';
import { listViewportObjects } from './sceneManagerObjectGizmos.js';
import {
  freezeTransformBaseline,
  pickViewportObject,
  readRelativeAxis,
  resetRelativeAxis,
  resetRelativeChannel,
  setQuaternionAboutPivot,
  setTransformBaseline,
  writeRelativeAxis,
} from './viewportObjectTransform.js';
import {
  AXES,
  ROTATE_STEP_DEGREES,
  axisIndex,
  constrainScaleRatios,
  createAxisLocks,
  nextScaleValues,
} from './viewportAxisControls.js';
import { deleteViewportObject, restoreViewportObject } from './sceneManagerViewportObjects.js';
import { resolveGroupPrimary } from './linkedGroupRegistry.js';

const _world = new THREE.Vector3();
const _bonePos = new THREE.Vector3();
const MIN_SCALE = 0.001;

/**
 * @param {import('./sceneManager.js').SceneManager} sceneManager
 */
export function createSceneManagerMesh2MotionAdjuster(sceneManager) {
  return new SceneManagerMesh2MotionAdjuster(sceneManager);
}

export class SceneManagerMesh2MotionAdjuster {
  /**
   * @param {import('./sceneManager.js').SceneManager} sceneManager
   */
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    /** @type {TransformControls|null} */
    this.transformControls = null;
    /** @type {import('three').Object3D|null} */
    this.attachedTarget = null;
    /** @type {'object'|'bone'|null} */
    this.selectionKind = null;
    /** @type {'local'|'world'} */
    this.space = 'local';
    /** @type {'translate'|'rotate'|'scale'} */
    this.mode = 'translate';
    this.history = createTransformHistory(50);
    this._pickingEnabled = true;
    this._dragSnapshot = null;
    this._clickHandler = null;
    this._dblClickHandler = null;
    this._pointerDownHandler = null;
    this._suppressClickUntil = 0;
    /** @type {string|null} render mode before double-click → solid object */
    this._renderModeBeforeObject = null;
    /** Per-channel X/Y/Z locks (Translate / Rotate / Scale / Skin weight). */
    this.axisLocks = createAxisLocks();
    /** Scale channel: changing one axis scales every unlocked axis proportionally. */
    this.uniformScale = false;
    /** @type {{ target: any, snap: any }|null} one Undo entry for a slider scrub */
    this._editSession = null;
    this._dragStartWorld = null;
  }

  ensureInitialized() {
    const sm = this.sceneManager;
    if (this.transformControls || !sm?.camera || !sm?.renderer || !sm?.scene) return;

    const tc = new TransformControls(sm.camera, sm.renderer.domElement);
    tc.setSize(0.85);
    tc.setSpace(this.space);
    tc.setMode(this.mode);
    tc.addEventListener('dragging-changed', (event) => {
      if (sm.controls) sm.controls.enabled = !event.value;
      if (event.value) {
        this._dragSnapshot = this._captureAttached();
        const t = this.attachedTarget;
        if (t && this.selectionKind === 'bone') {
          t.updateWorldMatrix?.(true, false);
          this._dragStartWorld = t.getWorldPosition(new THREE.Vector3());
        }
      } else if (this._dragSnapshot?.length) {
        this.history.push(this._dragSnapshot);
        this._dragSnapshot = null;
        this._emitChanged();
      }
      this._suppressClickUntil = performance.now() + 250;
    });
    tc.addEventListener('objectChange', () => {
      this._constrainBoneGizmo();
      this._emitChanged();
    });

    // TransformControls root helper must be in the scene (three r152+).
    sm.scene.add(tc.getHelper());
    this.transformControls = tc;
    this._bindPickListeners();
  }

  dispose() {
    this.detach();
    this._unbindPickListeners();
    const sm = this.sceneManager;
    if (this.transformControls) {
      const helper = this.transformControls.getHelper();
      sm?.scene?.remove(helper);
      this.transformControls.dispose?.();
      this.transformControls = null;
    }
    this.history.clear();
  }

  /**
   * @param {'translate'|'rotate'|'scale'} mode
   */
  setMode(mode) {
    this.mode = mode;
    this.transformControls?.setMode(mode);
    this.sceneManager?.objectGizmos?.setMode?.(mode);
  }

  /**
   * @param {'local'|'world'} space
   */
  setSpace(space) {
    this.space = space;
    this.transformControls?.setSpace(space);
    this.sceneManager?.objectGizmos?.setSpace?.(space);
    this.sceneManager.emit?.('adjusterSpaceChanged', { space });
  }

  /**
   * Auto: selection → local (object space); none → world.
   * @param {'auto'|'local'|'world'} [preference='auto']
   */
  applySpacePreference(preference = 'auto') {
    if (preference === 'local' || preference === 'world') {
      this.setSpace(preference);
      return;
    }
    this.setSpace(this.attachedTarget ? 'local' : 'world');
  }

  /**
   * @param {import('three').Object3D|null} target
   * @param {'object'|'bone'|null} kind
   * @param {{ focus?: boolean, space?: 'auto'|'local'|'world' }} [opts]
   */
  attach(target, kind, opts = {}) {
    this.ensureInitialized();
    const sm = this.sceneManager;
    if (!this.transformControls) return;

    if (!target) {
      this.detach({ restoreWorld: true, focus: opts.focus !== false });
      return;
    }

    // Linked group (world splat + env mesh + collider): always act on the primary.
    if (kind === 'object') target = resolveGroupPrimary(target);
    const prev = this.attachedTarget;
    const prevKind = this.selectionKind;
    this.attachedTarget = target;
    this.selectionKind = kind;
    if (kind === 'object') {
      // One gizmo per object: objects use the per-object gizmo, never this one.
      this._hideOwnGizmo();
      if (prev && prevKind === 'object' && prev !== target && this._autoShownGizmo === prev) {
        sm.objectGizmos?.hide?.(prev);
      }
      if (opts.showGizmo !== false && !sm.skinWeightBrush?.enabled) {
        sm.objectGizmos?.ensureInitialized?.();
        sm.objectGizmos?.show?.(target);
        this._autoShownGizmo = target;
      }
    } else {
      sm.objectGizmos?.hideAncestorsOf?.(target);
      this.transformControls.attach(target);
      if (sm.skinWeightBrush?.enabled) {
        this.transformControls.detach();
      } else {
        this.transformControls.enabled = true;
        const helper = this.transformControls.getHelper();
        if (helper) helper.visible = true;
      }
    }
    this.applySpacePreference(opts.space ?? 'auto');

    // Camera moves only when explicitly requested (e.g. bone pick zoom).
    if (opts.focus === true) {
      this.focusOnAttached();
    }

    sm.emit?.('adjusterTargetChanged', {
      kind,
      name: target.name || null,
      uuid: target.uuid,
    });
    this._emitChanged();
  }

  /**
   * @param {{ restoreWorld?: boolean, focus?: boolean }} [opts]
   */
  _hideOwnGizmo() {
    if (!this.transformControls) return;
    this.transformControls.detach();
    this.transformControls.enabled = false;
    const helper = this.transformControls.getHelper();
    if (helper) helper.visible = false;
  }

  /**
   * Select an object without necessarily showing its gizmo (right-click menu).
   * @param {import('three').Object3D} obj
   * @param {{ showGizmo?: boolean }} [opts]
   */
  selectObject(obj, opts = {}) {
    if (!obj) return;
    this.attach(obj, 'object', { focus: false, space: 'auto', showGizmo: opts.showGizmo === true });
  }

  detach(opts = {}) {
    const sm = this.sceneManager;
    this._hideOwnGizmo();
    // Deselect clears gizmo state for every format (all object gizmos hide).
    sm?.objectGizmos?.hideAll?.();
    this._autoShownGizmo = null;
    this.attachedTarget = null;
    this.selectionKind = null;

    if (opts.restoreWorld) {
      this.setSpace('world');
      // Never auto-move the camera on deselect — only clear selection / gizmo.
    }

    this._restoreRenderModeBeforeObject();

    sm.deselectBone?.();
    sm.deselectAllBones?.();
    sm.emit?.('adjusterTargetChanged', { kind: null, name: null, uuid: null });
    this._emitChanged();
  }

  focusOnAttached() {
    const sm = this.sceneManager;
    const target = this.attachedTarget;
    if (!target || !sm?.camera || !sm?.controls) return;

    if (this.selectionKind === 'bone' || target.isBone) {
      const name = target.name || '';
      target.updateWorldMatrix?.(true, false);
      target.getWorldPosition(_world);
      sm._boneZoomToken = (sm._boneZoomToken || 0) + 1;
      sm._syncBoneHelperWorldPositions?.();
      this._zoomToWorldPoint(_world, name);
      return;
    }

    sm.focusOnModel?.();
  }

  /**
   * Restore render mode saved when entering object (solid) via double-click.
   */
  _restoreRenderModeBeforeObject() {
    const sm = this.sceneManager;
    const prev = this._renderModeBeforeObject;
    if (!prev || !sm) return;
    this._renderModeBeforeObject = null;
    if (sm.renderMode === prev) return;
    sm.setRenderMode?.(prev, { focus: false });
    sm.emit?.('adjusterUiRenderMode', { mode: prev });
  }

  /**
   * Center bone in the free viewport; preserve orbit direction.
   * @param {import('three').Vector3} worldPoint
   * @param {string} [boneName]
   */
  _zoomToWorldPoint(worldPoint, boneName = '') {
    const sm = this.sceneManager;
    if (!sm?.camera || !sm?.controls) return;
    const { endCam, endTarget } = computeBoneFocusCamera({
      camera: sm.camera,
      controlsTarget: sm.controls.target,
      boneWorld: worldPoint,
      boneName,
      canvas: sm.renderer?.domElement || null,
    });
    const startCam = sm.camera.position.clone();
    const startLook = sm.controls.target.clone();
    const start = performance.now();
    const duration = 450;
    const token = (this._zoomToken = (this._zoomToken || 0) + 1);
    const tick = (now) => {
      if (token !== this._zoomToken) return;
      const t = Math.min(1, (now - start) / duration);
      const ease = 1 - (1 - t) ** 3;
      sm.camera.position.lerpVectors(startCam, endCam, ease);
      sm.controls.target.lerpVectors(startLook, endTarget, ease);
      sm.controls.update();
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /**
   * @returns {TransformSnapshot[]}
   */
  _captureAttached() {
    const out = [];
    const snap = captureTransformSnapshot(this.attachedTarget);
    if (snap) out.push(snap);
    // Per-object gizmo edits share this history; capture their target for redo too.
    const extra = this._lastGizmoTarget;
    if (extra && extra !== this.attachedTarget) {
      const s2 = captureTransformSnapshot(extra);
      if (s2) out.push(s2);
    }
    return out;
  }

  /**
   * @param {string} uuid
   */
  _resolveUuid(uuid) {
    if (this.attachedTarget?.uuid === uuid) return this.attachedTarget;
    const model = this.sceneManager.currentModel;
    if (model?.uuid === uuid) return model;
    let found = null;
    model?.traverse((node) => {
      if (!found && node.uuid === uuid) found = node;
    });
    if (!found) {
      found = listViewportObjects(this.sceneManager).find((o) => o.uuid === uuid) || null;
    }
    return found;
  }

  pushHistoryBeforeEdit(target = null) {
    if (target) {
      const snap = captureTransformSnapshot(target);
      if (snap) this.history.push([snap]);
      this._lastGizmoTarget = target;
      return;
    }
    const snaps = this._captureAttached();
    if (snaps.length) this.history.push(snaps);
  }

  _pivotFor(obj) {
    return this.sceneManager?.objectGizmos?.getPivotWorld?.(obj) || null;
  }

  _isObjectTarget(obj) {
    return Boolean(obj) && !obj.isBone && this.selectionKind !== 'bone';
  }

  /**
   * Reset one axis of a channel on an object to its baseline (any format).
   * @param {import('three').Object3D} obj
   * @param {'translate'|'rotate'|'scale'} channel
   * @param {'x'|'y'|'z'} axis
   */
  resetObjectAxis(obj, channel, axis) {
    if (!obj) return;
    if (this.isAxisLocked(channel, axis)) return; // locked axes never reset
    obj = resolveGroupPrimary(obj);
    this.pushHistoryBeforeEdit(obj);
    resetRelativeAxis(obj, channel, axis, { pivotWorld: channel === 'rotate' ? this._pivotFor(obj) : null });
    this.refresh();
    this._emitChanged();
  }

  /** Reset all axes of a channel on an object to its baseline. */
  resetObjectChannel(obj, channel) {
    if (!obj) return;
    const locks = this.axisLocks.array(channel);
    if (locks.every(Boolean)) return; // everything locked: nothing to reset
    obj = resolveGroupPrimary(obj);
    this.pushHistoryBeforeEdit(obj);
    const pivotWorld = channel === 'rotate' ? this._pivotFor(obj) : null;
    if (locks.some(Boolean)) {
      // Reset All skips locked axes.
      AXES.forEach((ax, i) => {
        if (!locks[i]) resetRelativeAxis(obj, channel, ax, { pivotWorld });
      });
    } else {
      resetRelativeChannel(obj, channel, { pivotWorld });
    }
    this.refresh();
    this._emitChanged();
  }

  /** "Set as zero": current pose becomes the baseline (undoable; object does not move). */
  freezeObject(obj) {
    if (!obj) return;
    obj = resolveGroupPrimary(obj);
    const prev = freezeTransformBaseline(obj);
    const next = obj.userData.transformBaseline;
    this.history.pushAction({
      label: 'Set as zero',
      undo: () => setTransformBaseline(obj, prev),
      redo: () => setTransformBaseline(obj, next),
    });
    this._emitChanged();
  }

  /** Delete an object from the viewport (scene only). Undo restores it. */
  deleteObject(obj) {
    const sm = this.sceneManager;
    if (!obj || obj.isBone) return false;
    obj = resolveGroupPrimary(obj);
    let rec = deleteViewportObject(sm, obj);
    if (!rec) return false;
    this.history.pushAction({
      label: 'Delete object',
      undo: () => {
        restoreViewportObject(sm, rec);
      },
      redo: () => {
        rec = deleteViewportObject(sm, obj) || rec;
      },
    });
    this._emitChanged();
    return true;
  }

  undo() {
    const ok = this.history.undo(
      (uuid) => this._resolveUuid(uuid),
      () => this._captureAttached(),
    );
    if (ok) {
      this.refresh();
      this._emitChanged();
    }
    return ok;
  }

  redo() {
    const ok = this.history.redo(
      (uuid) => this._resolveUuid(uuid),
      () => this._captureAttached(),
    );
    if (ok) {
      this.refresh();
      this._emitChanged();
    }
    return ok;
  }

  canUndo() {
    return this.history.canUndo();
  }

  canRedo() {
    return this.history.canRedo();
  }

  /**
   * Reset one axis of the current mode on the attached target.
   * @param {'x'|'y'|'z'} axis
   */
  resetAxis(axis) {
    const target = this.attachedTarget;
    if (!target) return;
    if (this._isObjectTarget(target)) {
      this.resetObjectAxis(target, this.mode, axis);
      return;
    }
    if (this.isAxisLocked(this.mode, axis)) return;
    this.pushHistoryBeforeEdit();
    if (this.mode === 'translate') target.position[axis] = 0;
    else if (this.mode === 'rotate') target.rotation[axis] = 0;
    else target.scale[axis] = 1;
    target.updateMatrixWorld?.(true);
    this._emitChanged();
  }

  resetAllAxes() {
    const target = this.attachedTarget;
    if (!target) return;
    if (this._isObjectTarget(target)) {
      this.resetObjectChannel(target, this.mode);
      return;
    }
    const locks = this.axisLocks.array(this.mode);
    if (locks.every(Boolean)) return;
    this.pushHistoryBeforeEdit();
    AXES.forEach((ax, i) => {
      if (locks[i]) return; // Reset All skips locked axes
      if (this.mode === 'translate') target.position[ax] = 0;
      else if (this.mode === 'rotate') target.rotation[ax] = 0;
      else target.scale[ax] = 1;
    });
    target.updateMatrixWorld?.(true);
    this._emitChanged();
  }

  // ───────────────────────── axis locks / uniform scale ─────────────────────────

  /** @param {'translate'|'rotate'|'scale'|'weight'} channel @param {'x'|'y'|'z'} axis */
  isAxisLocked(channel, axis) {
    return this.axisLocks.isLocked(channel, axis);
  }

  setAxisLock(channel, axis, locked) {
    this.axisLocks.set(channel, axis, locked);
    this._emitLocksChanged();
    return this.axisLocks.isLocked(channel, axis);
  }

  toggleAxisLock(channel, axis) {
    const v = this.axisLocks.toggle(channel, axis);
    this._emitLocksChanged();
    return v;
  }

  setUniformScale(on) {
    this.uniformScale = Boolean(on);
    this._emitLocksChanged();
    return this.uniformScale;
  }

  toggleUniformScale() {
    return this.setUniformScale(!this.uniformScale);
  }

  _emitLocksChanged() {
    this.sceneManager.emit?.('adjusterLocksChanged', {
      uniformScale: this.uniformScale,
      locks: {
        translate: this.axisLocks.get('translate'),
        rotate: this.axisLocks.get('rotate'),
        scale: this.axisLocks.get('scale'),
        weight: this.axisLocks.get('weight'),
      },
    });
  }

  _isBoneTarget(target) {
    return Boolean(target) && (target.isBone || this.selectionKind === 'bone');
  }

  /**
   * Write one axis of a channel (number field, nudge buttons, slider scrub).
   * Honors the channel's axis lock and, on Scale, Uniform scale. Units: translate in
   * scene units, rotate in RADIANS, scale as a ratio to the baseline (objects) or the
   * absolute scale (bones). Objects are relative to their "Set as zero" baseline.
   * @param {import('three').Object3D} target
   * @param {'translate'|'rotate'|'scale'} channel
   * @param {'x'|'y'|'z'} axis
   * @param {number} value
   * @param {{ space?: 'local'|'world', recordHistory?: boolean, ignoreUniform?: boolean }} [opts]
   * @returns {boolean} true when something was written (false: locked / invalid)
   */
  writeAxis(target, channel, axis, value, opts = {}) {
    if (!target || axisIndex(axis) < 0) return false;
    if (this.isAxisLocked(channel, axis)) return false;
    const n = Number(value);
    if (!Number.isFinite(n)) return false;
    const recordHistory = opts.recordHistory !== false;
    const space = opts.space || this.space;
    const locks = this.axisLocks.array('scale');
    const uniform = this.uniformScale && !opts.ignoreUniform;

    if (!this._isBoneTarget(target)) {
      target = resolveGroupPrimary(target);
      if (recordHistory) this.pushHistoryBeforeEdit(target);
      if (channel === 'scale') {
        const cur = AXES.map((a) => readRelativeAxis(target, 'scale', a));
        const next = nextScaleValues(cur, axis, n, locks, uniform);
        AXES.forEach((a, i) => {
          if (next && next[i] !== cur[i]) writeRelativeAxis(target, 'scale', a, next[i]);
        });
      } else {
        writeRelativeAxis(target, channel, axis, n, {
          space,
          pivotWorld: channel === 'rotate' ? this._pivotFor(target) : null,
        });
      }
    } else {
      if (recordHistory) this.pushHistoryBeforeEdit(target === this.attachedTarget ? null : target);
      if (channel === 'translate') {
        if (space === 'world') {
          target.updateWorldMatrix?.(true, false);
          target.getWorldPosition(_bonePos);
          _bonePos[axis] = n;
          if (target.parent) {
            target.parent.updateWorldMatrix?.(true, false);
            target.parent.worldToLocal(_bonePos);
          }
          target.position.copy(_bonePos);
        } else {
          target.position[axis] = n;
        }
      } else if (channel === 'rotate') {
        target.rotation[axis] = n;
      } else {
        const cur = AXES.map((a) => target.scale[a]);
        const next = nextScaleValues(cur, axis, Math.max(MIN_SCALE, n), locks, uniform);
        if (next) AXES.forEach((a, i) => { target.scale[a] = next[i]; });
      }
      target.updateMatrixWorld?.(true);
    }
    this.refresh();
    this._emitChanged();
    return true;
  }

  /**
   * Dedicated "+90°" button: add `degrees` (default +90) to the target's rotation about
   * X, Y or Z. Every press adds another 90° (cumulative: 90, 180, 270, 360 = back).
   * - Space = Local: about the object's own axis. Space = World: about the world axis.
   * - Objects (any format, splats, linked groups) turn about the selected Pivot;
   *   bones turn about their own joint.
   * - No-op when that axis is locked on the Rotate channel.
   * - One Undo entry per press.
   * @returns {boolean} true when applied
   */
  rotateByStep(target, axis, opts = {}) {
    if (!target || axisIndex(axis) < 0) return false;
    if (this.isAxisLocked('rotate', axis)) return false;
    const degrees = Number.isFinite(opts.degrees) ? opts.degrees : ROTATE_STEP_DEGREES;
    const space = opts.space || this.space;
    const isBone = this._isBoneTarget(target);
    if (!isBone) target = resolveGroupPrimary(target);
    if (opts.recordHistory !== false) {
      this.pushHistoryBeforeEdit(isBone && target === this.attachedTarget ? null : target);
    }
    const unit = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
    const step = new THREE.Quaternion().setFromAxisAngle(unit, THREE.MathUtils.degToRad(degrees));
    let next;
    if (space === 'world') {
      const parentQ = new THREE.Quaternion();
      if (target.parent) {
        target.parent.updateWorldMatrix?.(true, false);
        target.parent.getWorldQuaternion(parentQ);
      }
      next = parentQ.clone().invert().multiply(step).multiply(parentQ).multiply(target.quaternion);
    } else {
      next = target.quaternion.clone().multiply(step);
    }
    if (isBone) {
      target.quaternion.copy(next);
      target.updateMatrixWorld?.(true);
    } else {
      setQuaternionAboutPivot(target, next, this._pivotFor(target));
    }
    this.refresh();
    this._emitChanged();
    return true;
  }

  /** Start one Undo entry for a multi-step edit (slider scrub). */
  beginEditSession(target) {
    if (!target) return;
    const t = this._isBoneTarget(target) ? target : resolveGroupPrimary(target);
    this._editSession = { target: t, snap: captureTransformSnapshot(t) };
  }

  /** Push the session's single Undo entry when something actually changed. */
  endEditSession() {
    const sess = this._editSession;
    this._editSession = null;
    if (!sess?.snap) return false;
    const now = captureTransformSnapshot(sess.target);
    const same = JSON.stringify(now) === JSON.stringify(sess.snap);
    if (same) return false;
    this.history.push([sess.snap]);
    this._lastGizmoTarget = sess.target;
    this._emitChanged();
    return true;
  }

  /** Apply axis locks / uniform scale to a bone being dragged with the Adjuster gizmo. */
  _constrainBoneGizmo() {
    const t = this.attachedTarget;
    const snap = this._dragSnapshot?.[0];
    if (!t || this.selectionKind !== 'bone' || !snap || snap.uuid !== t.uuid) return;
    const mode = this.mode;
    const locks = this.axisLocks.array(mode);
    const uniform = mode === 'scale' && this.uniformScale;
    if (!uniform && !locks.some(Boolean)) return;
    if (mode === 'translate') {
      if (this.space === 'world' && this._dragStartWorld) {
        t.updateWorldMatrix?.(true, false);
        t.getWorldPosition(_bonePos);
        AXES.forEach((a, i) => { if (locks[i]) _bonePos[a] = this._dragStartWorld[a]; });
        if (t.parent) {
          t.parent.updateWorldMatrix?.(true, false);
          t.parent.worldToLocal(_bonePos);
        }
        t.position.copy(_bonePos);
      } else {
        AXES.forEach((a, i) => { if (locks[i]) t.position[a] = snap.position[i]; });
      }
    } else if (mode === 'rotate') {
      AXES.forEach((a, i) => { if (locks[i]) t.rotation[a] = snap.rotation[i]; });
    } else {
      const ratios = AXES.map((a, i) => t.scale[a] / (snap.scale[i] || 1));
      const out = constrainScaleRatios(ratios, locks, uniform);
      AXES.forEach((a, i) => { t.scale[a] = Math.max(MIN_SCALE, snap.scale[i] * out[i]); });
    }
    t.updateMatrixWorld?.(true);
  }

  _emitChanged() {
    this.sceneManager.emit?.('adjusterTransformChanged', {
      kind: this.selectionKind,
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      space: this.space,
      mode: this.mode,
    });
  }

  _bindPickListeners() {
    const el = this._pickElement();
    if (!el || this._clickHandler) return;

    this._pointerDownPos = null;
    this._pointerDownHandler = (event) => {
      this._pointerDownPos = { x: event.clientX, y: event.clientY };
    };
    this._clickHandler = (event) => {
      // Ignore click that followed an orbit drag.
      if (this._pointerDownPos) {
        const dx = event.clientX - this._pointerDownPos.x;
        const dy = event.clientY - this._pointerDownPos.y;
        this._pointerDownPos = null;
        if ((dx * dx + dy * dy) > 36) return;
      }
      // detail === 2 is the second click of a double-click; skip (dblclick handles mesh).
      if (event.detail > 1) return;
      this.handleViewportClick(event);
    };
    this._dblClickHandler = (event) => {
      if (this._pointerDownPos) {
        const dx = event.clientX - this._pointerDownPos.x;
        const dy = event.clientY - this._pointerDownPos.y;
        this._pointerDownPos = null;
        if ((dx * dx + dy * dy) > 36) return;
      }
      this.handleViewportDoubleClick(event);
    };
    el.addEventListener('pointerdown', this._pointerDownHandler);
    el.addEventListener('click', this._clickHandler);
    el.addEventListener('dblclick', this._dblClickHandler);
    // Esc deselects (same as clicking empty space) unless typing in a field.
    this._keyHandler = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const t = event.target;
      const tag = t?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return;
      if (!this.attachedTarget) return;
      this.detach({ restoreWorld: true, focus: false });
    };
    if (typeof window !== 'undefined') window.addEventListener('keydown', this._keyHandler);
  }

  _pickElement() {
    const sm = this.sceneManager;
    return sm?.renderer?.domElement || sm?.container || sm?.sceneHostElement || null;
  }

  _unbindPickListeners() {
    const el = this._pickElement();
    if (el && this._clickHandler) {
      el.removeEventListener('click', this._clickHandler);
    }
    if (el && this._dblClickHandler) {
      el.removeEventListener('dblclick', this._dblClickHandler);
    }
    if (el && this._pointerDownHandler) {
      el.removeEventListener('pointerdown', this._pointerDownHandler);
    }
    if (this._keyHandler && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._keyHandler);
    }
    this._keyHandler = null;
    this._clickHandler = null;
    this._dblClickHandler = null;
    this._pointerDownHandler = null;
  }

  /**
   * @param {MouseEvent} event
   * @returns {{ mouse: import('three').Vector2, host: Element } | null}
   */
  _rayFromEvent(event) {
    const sm = this.sceneManager;
    const host = sm?.container || sm?.sceneHostElement || sm?.renderer?.domElement;
    if (!sm?.camera || !host) return null;
    if (!sm.raycaster) sm.raycaster = new THREE.Raycaster();
    const rect = host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const mouse = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    sm.raycaster.setFromCamera(mouse, sm.camera);
    return { mouse, host };
  }

  /**
   * Double-click mesh:
   * - non-solid → solid + select object (remembers prior mode)
   * - solid again → restore the render mode left behind
   * @param {MouseEvent} event
   */
  handleViewportDoubleClick(event) {
    if (!this._pickingEnabled) return;
    if (this.sceneManager.skinWeightBrush?.enabled) return;
    if (performance.now() < this._suppressClickUntil) return;
    if (this.transformControls?.dragging) return;
    if (!this._rayFromEvent(event)) return;

    const sm = this.sceneManager;
    const model = sm.currentModel;

    const meshHits = model
      ? sm.raycaster.intersectObject(model, true)
        .filter((h) => h.object?.isMesh && !h.object.userData?.isBoneHelper)
      : [];
    if (meshHits.length === 0) {
      // Splats, point clouds, world env mesh/splat: select without render-mode swap.
      const picked = pickViewportObject(
        sm.raycaster,
        listViewportObjects(sm).map((object) => ({ object })),
      );
      if (!picked) return;
      event.stopPropagation?.();
      event.preventDefault?.();
      this.attach(picked.entry.object, 'object', { focus: false, space: 'auto' });
      return;
    }

    event.stopPropagation?.();
    event.preventDefault?.();

    // Second double-click while solid → return to previous render mode.
    if (sm.renderMode === 'solid' && this._renderModeBeforeObject) {
      this._restoreRenderModeBeforeObject();
      return;
    }

    if (sm.renderMode && sm.renderMode !== 'solid') {
      this._renderModeBeforeObject = sm.renderMode;
      sm.setRenderMode?.('solid', { focus: false });
      sm.emit?.('adjusterUiRenderMode', { mode: 'solid' });
    }
    this.attach(model, 'object', { focus: false, space: 'auto' });
  }

  /**
   * Single-click: bone helpers only. Mesh pick is double-click in every render mode.
   * @param {MouseEvent} event
   */
  handleViewportClick(event) {
    if (!this._pickingEnabled) return;
    if (performance.now() < this._suppressClickUntil) return;
    if (this.transformControls?.dragging) return;
    if (!this._rayFromEvent(event)) return;

    const sm = this.sceneManager;

    if (sm.boneHelpers?.length) {
      const boneHits = sm.raycaster.intersectObjects(sm.boneHelpers, false);
      if (boneHits.length > 0) {
        const helper = boneHits[0].object;
        const boneName = helper.userData?.boneName;
        const bone = helper.userData?.originalBone
          || this._findBoneByName(boneName);
        if (bone) {
          event.stopPropagation?.();
          this._restoreRenderModeBeforeObject();
          sm.selectBone?.(boneName);
          if (sm.renderMode !== 'skeleton') {
            sm.setRenderMode?.('skeleton', { focus: false });
          }
          sm.emit?.('adjusterUiRenderMode', { mode: 'skeleton' });
          // Always focus — Head/eyes preserve distance; others use classic offset.
          this.attach(bone, 'bone', { focus: true, space: 'auto' });
          return;
        }
      }
    }

    // Any render mode: single-click mesh does nothing (double-click selects object).
    const model = sm.currentModel;
    if (model) {
      const meshHits = sm.raycaster.intersectObject(model, true)
        .filter((h) => h.object?.isMesh && !h.object.userData?.isBoneHelper);
      if (meshHits.length > 0) {
        return;
      }
    }
    // Splat / point cloud / world object under the cursor is not "empty space".
    const otherHit = pickViewportObject(
      sm.raycaster,
      listViewportObjects(sm).map((object) => ({ object })),
    );
    if (otherHit && !otherHit.hit.approx) return;

    // Empty space → deselect only (do not move camera); restore prior render mode.
    if (this.sceneManager.skinWeightBrush?.enabled) return;
    this.detach({ restoreWorld: true, focus: false });
  }

  /**
   * @param {string} boneName
   */
  _findBoneByName(boneName) {
    if (!boneName || !this.sceneManager.currentModel) return null;
    let found = null;
    this.sceneManager.currentModel.traverse((node) => {
      if (!found && node.isBone && node.name === boneName) found = node;
    });
    return found;
  }

  /**
   * Keep gizmo in sync after external numeric edits.
   */
  refresh() {
    if (this.sceneManager.skinWeightBrush?.enabled) return;
    // Only bones use this gizmo; object gizmos re-sync themselves every frame.
    if (this.attachedTarget && this.selectionKind === 'bone' && this.transformControls) {
      this.transformControls.attach(this.attachedTarget);
    }
  }
}
