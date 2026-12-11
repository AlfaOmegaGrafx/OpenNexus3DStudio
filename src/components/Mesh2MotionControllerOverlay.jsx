import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Vector3 } from 'three';
import './Mesh2MotionControllerOverlay.css';
import AdjusterMeshTools from './AdjusterMeshTools.jsx';
import { applyViewportOverlayScale, getViewportUiScaleForWidth } from '../library/viewportLayoutSync.js';
import { createSceneManagerSkinWeightBrush } from '../library/sceneManagerSkinWeightBrush.js';
import { listViewportObjects } from '../library/sceneManagerObjectGizmos.js';
import {
  classifyViewportObject,
  readRelativeAxis,
  labelViewportObjects,
  viewportObjectLabel,
} from '../library/viewportObjectTransform.js';
import {
  ROTATE_STEP_DEGREES,
  SCRUB_THRESHOLD_PX,
  SLIDER_MAX,
  SLIDER_MIN,
  hasAxisSlider,
  scrubSliderPercent,
  sliderPercentFromValue,
  valueFromSliderPercent,
} from '../library/viewportAxisControls.js';
import { buildViewportContextMenu } from '../library/viewportContextMenuModel.js';
import ViewportObjectContextMenu from './ViewportObjectContextMenu.jsx';

const toDeg = (radians) => (radians * 180) / Math.PI;
const toRad = (degrees) => (degrees * Math.PI) / 180;

const AXES = ['x', 'y', 'z'];
const _worldReadScratch = new Vector3();

function getSelectedBoneNode(sceneManager, model) {
  if (!sceneManager?.selectedBone || !model) return null;
  let found = null;
  model.traverse((node) => {
    if (found || !node?.isBone) return;
    if (node.name === sceneManager.selectedBone) {
      found = node;
    }
  });
  return found;
}

function formatAxisDisplay(value, channel) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return channel === 'rotate' ? n.toFixed(1) : n.toFixed(3);
}

const LockIcon = ({ locked }) => (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
    <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
    {locked ? (
      <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    ) : (
      <path d="M5 7V5a3 3 0 0 1 5.6-1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
    )}
  </svg>
);

/**
 * Galaxy XR numeric keyboard: controlled `type=number` + toFixed on every keystroke
 * fights IME/backspace. Draft string + inputMode=decimal commits on blur/Enter.
 *
 * The box also holds the 1–100 slider: a translucent blue fill behind the digits.
 * Press + drag horizontally scrubs it (one Undo entry per drag); a press without
 * movement just focuses the field so you can type as usual.
 */
export function AxisNumberField({
  axis,
  channel,
  value,
  disabled,
  locked,
  active,
  percent,
  onFocusAxis,
  onCommit,
  onScrubStart,
  onScrub,
  onScrubEnd,
}) {
  const [draft, setDraft] = useState(() => formatAxisDisplay(value, channel));
  const [editing, setEditing] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const inputRef = useRef(null);
  const wrapRef = useRef(null);
  const scrubRef = useRef(null);
  const suppressCommitRef = useRef(false);
  const sliderOn = percent != null;
  const inert = Boolean(disabled || locked);

  useEffect(() => {
    if (!editing) {
      setDraft(formatAxisDisplay(value, channel));
    }
  }, [value, channel, editing]);

  const commit = () => {
    setEditing(false);
    if (suppressCommitRef.current) {
      // Blur caused by starting a slider drag — nothing was typed.
      suppressCommitRef.current = false;
      setDraft(formatAxisDisplay(value, channel));
      return;
    }
    const trimmed = String(draft).trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
      setDraft(formatAxisDisplay(value, channel));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft(formatAxisDisplay(value, channel));
      return;
    }
    // Focus + blur without typing must not create an Undo entry.
    if (trimmed === formatAxisDisplay(value, channel)) return;
    onCommit(axis, parsed);
  };

  const onPointerDown = (e) => {
    if (!sliderOn || inert) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const w = wrapRef.current?.getBoundingClientRect?.().width || 1;
    scrubRef.current = { startX: e.clientX, startPercent: percent, width: w, active: false };
  };

  const onPointerMove = (e) => {
    const s = scrubRef.current;
    if (!s) return;
    const dx = e.clientX - s.startX;
    if (!s.active) {
      if (Math.abs(dx) < SCRUB_THRESHOLD_PX) return;
      s.active = true;
      suppressCommitRef.current = true;
      setScrubbing(true);
      inputRef.current?.blur?.(); // drop out of typing mode without committing
      suppressCommitRef.current = false;
      setEditing(false);
      window.getSelection?.()?.removeAllRanges?.();
      try {
        wrapRef.current?.setPointerCapture?.(e.pointerId);
      } catch {
        /* pointer capture is best effort */
      }
      onScrubStart?.(axis);
    }
    e.preventDefault();
    onScrub?.(axis, valueFromSliderPercent(channel, scrubSliderPercent(s.startPercent, dx, s.width)));
  };

  const endScrub = (e) => {
    const s = scrubRef.current;
    scrubRef.current = null;
    if (!s?.active) return;
    setScrubbing(false);
    try {
      wrapRef.current?.releasePointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
    onScrubEnd?.(axis);
  };

  const cls = [
    'm2m-axis-field',
    sliderOn ? 'has-slider' : '',
    scrubbing ? 'is-scrubbing' : '',
    locked ? 'is-locked' : '',
  ].filter(Boolean).join(' ');

  return (
    <div
      ref={wrapRef}
      className={cls}
      data-slider-percent={sliderOn ? percent : undefined}
      data-slider-min={sliderOn ? SLIDER_MIN : undefined}
      data-slider-max={sliderOn ? SLIDER_MAX : undefined}
      title={sliderOn && !inert ? `Drag sideways to scrub (${SLIDER_MIN}–${SLIDER_MAX}); click to type a number` : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endScrub}
      onPointerCancel={endScrub}
    >
      {sliderOn && (
        <span
          className="m2m-axis-fill"
          style={{ width: `${percent}%` }}
          aria-hidden="true"
        />
      )}
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        enterKeyHint="done"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className={active ? 'm2m-axis-active' : undefined}
        value={editing ? draft : formatAxisDisplay(value, channel)}
        disabled={inert}
        onFocus={() => {
          suppressCommitRef.current = false;
          setEditing(true);
          setDraft(formatAxisDisplay(value, channel));
          onFocusAxis(axis);
        }}
        onChange={(e) => {
          // Allow digits, sign, decimal — Galaxy numeric pad + backspace
          const next = e.target.value.replace(/[^\d.eE+-]/g, '');
          setDraft(next);
          setEditing(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
            inputRef.current?.blur();
          } else if (e.key === 'Escape') {
            setDraft(formatAxisDisplay(value, channel));
            setEditing(false);
            inputRef.current?.blur();
          }
        }}
        onBlur={commit}
      />
    </div>
  );
}

export default function Mesh2MotionControllerOverlay({ sceneManager, model, onRunMeshTool }) {
  const [collapsed, setCollapsed] = useState(false);
  const [targetMode, setTargetMode] = useState('object');
  const [channel, setChannel] = useState('translate');
  const [brushRadius, setBrushRadius] = useState(0.04);
  const [paintArmed, setPaintArmed] = useState(false);
  const [space, setSpace] = useState('local');
  const [activeAxis, setActiveAxis] = useState('x');
  const [revision, setRevision] = useState(0);
  const [historyFlags, setHistoryFlags] = useState({ canUndo: false, canRedo: false });
  const [tipsOpen, setTipsOpen] = useState(false);
  const [objectUuid, setObjectUuid] = useState(null);
  const [pivot, setPivot] = useState(() => sceneManager?.objectGizmos?.pivotMode || 'center');
  /** @type {[null|{x:number,y:number,uuid:string|null}, Function]} */
  const [ctxMenu, setCtxMenu] = useState(null);

  const adjuster = sceneManager?.mesh2MotionAdjuster;
  const boneVizOwnedRef = useRef(false);
  const weightMode = channel === 'weight';

  // Galaxy XR: Adjuster mounts after layout sync — force inline scale on appear.
  useEffect(() => {
    if (!model || typeof window === 'undefined') return undefined;
    const apply = () => {
      const vp = document.querySelector('.main-viewport');
      const w = vp?.getBoundingClientRect().width
        || window.visualViewport?.width
        || window.innerWidth
        || 960;
      applyViewportOverlayScale(getViewportUiScaleForWidth(w));
    };
    apply();
    const id = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(id);
  }, [model, collapsed]);

  useEffect(() => {
    if (!sceneManager) return undefined;
    const bump = () => setRevision((n) => n + 1);
    const onTransform = (payload) => {
      bump();
      if (payload) {
        setHistoryFlags({
          canUndo: Boolean(payload.canUndo),
          canRedo: Boolean(payload.canRedo),
        });
        if (payload.space) setSpace(payload.space);
      }
    };
    const onTarget = (payload) => {
      bump();
      if (payload?.kind === 'bone') setTargetMode('bone');
      if (payload?.kind === 'object') {
        setTargetMode('object');
        if (payload.uuid) setObjectUuid(payload.uuid);
      }
      if (payload?.kind == null) {
        /* deselected — keep last mode label */
      }
    };
    sceneManager.on('boneSelected', bump);
    sceneManager.on('boneDeselected', bump);
    sceneManager.on('modelLoaded', bump);
    sceneManager.on('adjusterTransformChanged', onTransform);
    sceneManager.on('adjusterTargetChanged', onTarget);
    sceneManager.on('adjusterLocksChanged', bump);
    sceneManager.on('adjusterSpaceChanged', (p) => {
      if (p?.space) setSpace(p.space);
    });
    const onWeightHistory = (payload) => {
      setHistoryFlags({
        canUndo: Boolean(payload?.canUndo),
        canRedo: Boolean(payload?.canRedo),
      });
    };
    sceneManager.on('skinWeightHistoryChanged', onWeightHistory);
    // Splats / world env objects never become currentModel; refresh on these too.
    const onPivot = (p) => {
      if (p?.pivot) setPivot(p.pivot);
      bump();
    };
    const onPicked = (p) => {
      if (p?.uuid) setObjectUuid(p.uuid);
      bump();
    };
    sceneManager.on('worldLoaded', bump);
    sceneManager.on('modelCleared', bump);
    sceneManager.on('worldEnvironmentVisibilityChanged', bump);
    sceneManager.on('objectGizmoVisibilityChanged', onPicked);
    sceneManager.on('objectGizmoPivotChanged', onPivot);
    sceneManager.on('viewportObjectsChanged', bump);
    const onMenu = (p) => {
      if (!p) return;
      setCtxMenu({ x: p.clientX, y: p.clientY, uuid: p.uuid || null });
    };
    sceneManager.on('viewportContextMenu', onMenu);
    return () => {
      sceneManager.off('viewportObjectsChanged', bump);
      sceneManager.off('viewportContextMenu', onMenu);
      sceneManager.off('worldLoaded', bump);
      sceneManager.off('modelCleared', bump);
      sceneManager.off('worldEnvironmentVisibilityChanged', bump);
      sceneManager.off('objectGizmoVisibilityChanged', onPicked);
      sceneManager.off('objectGizmoPivotChanged', onPivot);
      sceneManager.off('boneSelected', bump);
      sceneManager.off('boneDeselected', bump);
      sceneManager.off('modelLoaded', bump);
      sceneManager.off('adjusterTransformChanged', onTransform);
      sceneManager.off('adjusterTargetChanged', onTarget);
      sceneManager.off('adjusterLocksChanged', bump);
      sceneManager.off('adjusterSpaceChanged', bump);
      sceneManager.off('skinWeightHistoryChanged', onWeightHistory);
    };
  }, [sceneManager]);

  useEffect(() => {
    if (!adjuster || weightMode) return;
    adjuster.setMode(channel);
  }, [adjuster, channel, weightMode]);

  useEffect(() => {
    if (!sceneManager) return undefined;
    if (!sceneManager.skinWeightBrush) {
      sceneManager.skinWeightBrush = createSceneManagerSkinWeightBrush(sceneManager);
    }
    const brush = sceneManager.skinWeightBrush;
    if (!weightMode) {
      brush.disable();
      // Bones only — objects use their own per-object gizmo (no duplicate gizmo).
      if (adjuster?.attachedTarget && adjuster.selectionKind === 'bone' && adjuster.transformControls) {
        adjuster.transformControls.attach(adjuster.attachedTarget);
        adjuster.transformControls.enabled = true;
        const helper = adjuster.transformControls.getHelper?.();
        if (helper) helper.visible = true;
      }
      setHistoryFlags({
        canUndo: Boolean(adjuster?.canUndo?.()),
        canRedo: Boolean(adjuster?.canRedo?.()),
      });
      return undefined;
    }
    const owned = !sceneManager.boneHelpers?.length;
    if (owned) sceneManager.createBoneVisualization?.();
    boneVizOwnedRef.current = owned && sceneManager.renderMode !== 'skeleton';
    brush.setRadius(brushRadius);
    brush.enable();
    adjuster?.transformControls?.detach?.();
    setHistoryFlags({ canUndo: brush.canUndo(), canRedo: brush.canRedo() });
    return () => {
      brush.disable();
      if (boneVizOwnedRef.current) {
        sceneManager.clearBoneVisualization?.();
        boneVizOwnedRef.current = false;
      }
    };
  }, [weightMode, sceneManager, adjuster]);

  useEffect(() => {
    sceneManager?.skinWeightBrush?.setRadius(brushRadius);
  }, [brushRadius, sceneManager]);

  useEffect(() => {
    if (!weightMode) return;
    sceneManager?.skinWeightBrush?.setPaintArmed(paintArmed);
  }, [paintArmed, sceneManager, weightMode]);

  const selectedBoneNode = useMemo(
    () => getSelectedBoneNode(sceneManager, model),
    [sceneManager, model, revision],
  );

  // Every viewport object (GLB/OBJ/FBX/VRM/PLY mesh, splats, point clouds, world env).
  const viewportObjects = useMemo(
    () => listViewportObjects(sceneManager),
    [sceneManager, model, revision],
  );
  // One distinct, bone-free label per object ("Avatar", "Avatar 2", task/file name, …).
  const viewportLabels = useMemo(() => labelViewportObjects(viewportObjects), [viewportObjects]);
  const labelOf = (o) => (o ? viewportLabels.get(o.uuid) || viewportObjectLabel(o) : '');
  const objectTarget = viewportObjects.find((o) => o.uuid === objectUuid)
    || model
    || viewportObjects[0]
    || null;
  const objectGizmos = sceneManager?.objectGizmos || null;
  const gizmoVisible = Boolean(objectTarget && objectGizmos?.isVisible?.(objectTarget));
  const hasBones = Boolean(model) && classifyViewportObject(model) !== 'splat';

  const attached = adjuster?.attachedTarget || null;
  const activeTarget = attached
    || (targetMode === 'bone' ? selectedBoneNode : objectTarget);
  const activeIsBone = adjuster?.selectionKind === 'bone' || (!attached && targetMode === 'bone');
  const activeLabel = activeIsBone
    ? (sceneManager?.selectedBone || attached?.name || 'No bone selected')
    : labelOf(attached || objectTarget);
  const canEdit = Boolean(activeTarget);

  const isObjectEdit = Boolean(activeTarget) && !activeIsBone && !activeTarget.isBone;

  const readAxisValue = (axis) => {
    if (!activeTarget) return 0;
    if (isObjectEdit) {
      // Objects read relative to their baseline ("Set as zero" pose), every format.
      const v = readRelativeAxis(activeTarget, channel, axis, space);
      return channel === 'rotate' ? toDeg(v) : v;
    }
    // USER-GATE world translate: Space=World must show getWorldPosition, not local bone.position
    // (local LeftHand.x is often ~0 even when world x ≈ -0.34).
    if (channel === 'translate') {
      if (space === 'world') {
        activeTarget.updateWorldMatrix?.(true, false);
        activeTarget.getWorldPosition(_worldReadScratch);
        return _worldReadScratch[axis];
      }
      return activeTarget.position[axis];
    }
    if (channel === 'rotate') return toDeg(activeTarget.rotation[axis]);
    return activeTarget.scale[axis];
  };

  const isAxisLocked = (axis) => Boolean(adjuster?.isAxisLocked?.(channel, axis));
  const uniformScale = Boolean(adjuster?.uniformScale);

  const afterEdit = () => {
    setRevision((n) => n + 1);
    setHistoryFlags({
      canUndo: Boolean(adjuster?.canUndo?.()),
      canRedo: Boolean(adjuster?.canRedo?.()),
    });
  };

  /**
   * Number field / nudge / slider write. The Adjuster applies the channel's axis lock
   * (no-op when locked) and Uniform scale, for objects (every format, linked groups)
   * and bones, and records Undo unless `recordHistory` is false.
   */
  const writeAxisValue = (axis, value, { recordHistory = true, ignoreUniform = false } = {}) => {
    if (!activeTarget || !adjuster?.writeAxis) return;
    const n = Number(value) || 0;
    adjuster.writeAxis(activeTarget, channel, axis, channel === 'rotate' ? toRad(n) : n, {
      space,
      recordHistory,
      ignoreUniform,
    });
    afterEdit();
  };

  // Slider scrub: one Undo entry per drag, pushed on pointer-up.
  const scrubStart = () => {
    if (activeTarget) adjuster?.beginEditSession?.(activeTarget);
  };
  const scrubMove = (axis, value) => writeAxisValue(axis, value, { recordHistory: false });
  const scrubEnd = () => {
    adjuster?.endEditSession?.();
    afterEdit();
  };

  const toggleLock = (axis) => {
    adjuster?.toggleAxisLock?.(channel, axis);
    setRevision((n) => n + 1);
  };
  const toggleUniform = () => {
    adjuster?.toggleUniformScale?.();
    setRevision((n) => n + 1);
  };
  const isRotateLocked = (axis) => Boolean(adjuster?.isAxisLocked?.('rotate', axis));
  /** +90° about one axis; every press adds another 90°. */
  const rotateStepClick = (axis) => {
    if (!activeTarget || !adjuster?.rotateByStep) return;
    adjuster.rotateByStep(activeTarget, axis, { space });
    afterEdit();
  };

  const nudge = (axis, direction) => {
    if (isAxisLocked(axis)) return;
    const current = readAxisValue(axis);
    const step = channel === 'translate' ? 0.05 : channel === 'rotate' ? 5 : 0.05;
    writeAxisValue(axis, current + direction * step);
  };

  const toggleNativeSelect = (event) => {
    const element = event.currentTarget;
    if (document.activeElement === element) {
      event.preventDefault();
      element.blur();
    }
  };

  const syncTargetMode = (mode) => {
    setTargetMode(mode);
    if (!sceneManager || !objectTarget) return;
    if (mode === 'bone') {
      if (!model) return;
      // Auto skeleton render when targeting bones (header UI sync via event).
      if (sceneManager.renderMode !== 'skeleton') {
        sceneManager.setRenderMode('skeleton', { focus: false });
      }
      sceneManager.emit?.('adjusterUiRenderMode', { mode: 'skeleton' });
      if (selectedBoneNode) {
        adjuster?.attach(selectedBoneNode, 'bone', { focus: true, space: 'auto' });
      } else if (sceneManager.selectedBone) {
        sceneManager.highlightBone?.(sceneManager.selectedBone);
      }
      return;
    }
    // Object target → solid render (keep camera pose). Splats/point clouds have no
    // solid/wire modes, so leave render mode alone for them.
    const kind = classifyViewportObject(objectTarget);
    if (kind !== 'splat' && kind !== 'points' && sceneManager.renderMode !== 'solid') {
      sceneManager.setRenderMode('solid', { focus: false });
      sceneManager.emit?.('adjusterUiRenderMode', { mode: 'solid' });
    }
    adjuster?.attach(objectTarget, 'object', { focus: false, space: 'auto' });
  };

  const selectObject = (uuid) => {
    setObjectUuid(uuid);
    const next = viewportObjects.find((o) => o.uuid === uuid);
    if (next && targetMode === 'object' && adjuster?.attachedTarget) {
      adjuster.attach(next, 'object', { focus: false, space: 'auto' });
    }
    setRevision((n) => n + 1);
  };

  const onPivotChange = (next) => {
    setPivot(next);
    objectGizmos?.setPivotMode?.(next);
    setRevision((n) => n + 1);
  };

  const syncHistoryFlags = () => setHistoryFlags({
    canUndo: Boolean(weightMode ? sceneManager?.skinWeightBrush?.canUndo?.() : adjuster?.canUndo?.()),
    canRedo: Boolean(weightMode ? sceneManager?.skinWeightBrush?.canRedo?.() : adjuster?.canRedo?.()),
  });

  /** Show/hide the one gizmo of an object (same gizmo double-click shows). */
  const toggleGizmoFor = (obj) => {
    if (!obj || !objectGizmos || !adjuster) return;
    objectGizmos.ensureInitialized?.();
    if (objectGizmos.isVisible(obj)) {
      objectGizmos.hide(obj);
    } else {
      adjuster.attach(obj, 'object', { focus: false, space: 'auto', showGizmo: true });
    }
    setRevision((n) => n + 1);
  };
  const toggleObjectGizmo = () => toggleGizmoFor(activeIsBone ? objectTarget : (attached || objectTarget));

  // Object resets / delete / freeze act on the active object (no attach needed).
  const resetTarget = isObjectEdit ? activeTarget : null;
  const resetAxisClick = (axis) => {
    if (!activeTarget || isAxisLocked(axis)) return;
    if (resetTarget && adjuster?.resetObjectAxis) {
      adjuster.resetObjectAxis(resetTarget, channel, axis);
    } else if (adjuster?.attachedTarget) {
      adjuster.resetAxis(axis);
    } else {
      writeAxisValue(axis, channel === 'scale' ? 1 : 0, { ignoreUniform: true });
    }
    setRevision((n) => n + 1);
    syncHistoryFlags();
  };
  const resetAllClick = () => {
    if (!activeTarget) return;
    if (resetTarget && adjuster?.resetObjectChannel) {
      adjuster.resetObjectChannel(resetTarget, channel);
    } else if (adjuster?.attachedTarget) {
      adjuster.resetAllAxes();
    } else {
      const firstFree = AXES.find((ax) => !isAxisLocked(ax));
      AXES.forEach((ax) => writeAxisValue(ax, channel === 'scale' ? 1 : 0, {
        recordHistory: ax === firstFree,
        ignoreUniform: true,
      }));
    }
    setRevision((n) => n + 1);
    syncHistoryFlags();
  };
  const deleteObjectClick = (obj) => {
    if (!obj || obj.isBone || !adjuster?.deleteObject) return;
    adjuster.deleteObject(obj);
    if (objectUuid === obj.uuid) setObjectUuid(null);
    setRevision((n) => n + 1);
    syncHistoryFlags();
  };
  const freezeObjectClick = (obj) => {
    if (!obj || obj.isBone || !adjuster?.freezeObject) return;
    adjuster.freezeObject(obj);
    setRevision((n) => n + 1);
    syncHistoryFlags();
  };
  const undoClick = () => {
    if (weightMode) sceneManager?.skinWeightBrush?.undo();
    else adjuster?.undo();
    setRevision((n) => n + 1);
    syncHistoryFlags();
  };
  const redoClick = () => {
    if (weightMode) sceneManager?.skinWeightBrush?.redo();
    else adjuster?.redo();
    setRevision((n) => n + 1);
    syncHistoryFlags();
  };

  // Right-click menu ---------------------------------------------------------
  const menuObject = ctxMenu?.uuid ? viewportObjects.find((o) => o.uuid === ctxMenu.uuid) || null : null;
  const menuItems = ctxMenu
    ? buildViewportContextMenu({
      object: menuObject,
      currentModel: model,
      canUndo: historyFlags.canUndo,
      canRedo: historyFlags.canRedo,
      channel,
      pivot,
      targetMode,
      gizmoVisible: Boolean(menuObject && objectGizmos?.isVisible?.(menuObject)),
    })
    : [];
  const closeMenu = useCallback(() => setCtxMenu(null), []);

  // The right-clicked object becomes the selection (gizmo visibility unchanged).
  useEffect(() => {
    if (!ctxMenu?.uuid || !adjuster) return;
    const obj = viewportObjects.find((o) => o.uuid === ctxMenu.uuid);
    if (!obj) return;
    setObjectUuid(obj.uuid);
    if (adjuster.attachedTarget !== obj) {
      adjuster.selectObject?.(obj, { showGizmo: Boolean(objectGizmos?.isVisible?.(obj)) });
    }
    setTargetMode('object');
  }, [ctxMenu]);

  const onMenuAction = (id) => {
    const obj = menuObject;
    if (id === 'undo') return undoClick();
    if (id === 'redo') return redoClick();
    if (!obj) return undefined;
    if (id === 'delete') return deleteObjectClick(obj);
    if (id === 'gizmo') return toggleGizmoFor(obj);
    const [group, value] = id.split(':');
    if (group === 'channel') {
      setChannel(value);
      if (value === 'weight') setTargetMode('bone');
    } else if (group === 'pivot') {
      onPivotChange(value);
    } else if (group === 'target') {
      syncTargetMode(value);
    }
    return undefined;
  };

  const onSpaceChange = (next) => {
    setSpace(next);
    adjuster?.setSpace(next);
  };

  // Only mount when something is loaded — avoids a permanent overlay hit target.
  if (!objectTarget) return null;

  const contextMenu = ctxMenu ? (
    <ViewportObjectContextMenu
      x={ctxMenu.x}
      y={ctxMenu.y}
      title={menuObject ? labelOf(menuObject) : null}
      items={menuItems}
      onAction={onMenuAction}
      onClose={closeMenu}
    />
  ) : null;

  return (
    <>
    {contextMenu}
    <div className={`m2m-overlay ${collapsed ? 'collapsed' : ''} ${weightMode ? 'is-weight' : ''}`}>
      <div className="m2m-header">
        <strong>Adjuster</strong>
        <button
          type="button"
          className={tipsOpen ? 'is-on' : ''}
          title="Tips"
          onClick={() => setTipsOpen((open) => !open)}
        >
          Tips
        </button>
        <span className="m2m-header-spacer" />
        <button type="button" onClick={() => setCollapsed((v) => !v)}>
          {collapsed ? 'Expand' : 'Collapse'}
        </button>
      </div>
      {tipsOpen && (
        <div className="m2m-tips-pop">
          <p>Double-click a mesh to toggle solid and the previous view. Click a bone to select it.</p>
          <p>Right-click an object (mesh, splat, point cloud) for its menu: Delete, Undo/Redo, Channel, Pivot, Target and Show/Hide gizmo. Double-click also shows its gizmo. Esc or clicking empty space deselects.</p>
          <p>The gizmo keeps world facing. Pivot sets where it sits and only changes rotation. &quot;Set as zero&quot; makes the current pose the new 0 (resets return to it).</p>
          <p>Click a bone in the viewport or in Bone Structure, then adjust it here.</p>
          <p>Camera orbits the view. Paint drags weights onto the selected bone. Blue is none, yellow is partial, red is full.</p>
          <p>Smooth iterations apply to Instant Meshes. Curvature cap and island size apply to AutoUV.</p>
        </div>
      )}

      {!collapsed && (
        <>
          <div className="m2m-toolbar">
            <button
              type="button"
              title="Undo"
              disabled={!historyFlags.canUndo}
              onClick={undoClick}
            >
              Undo
            </button>
            <button
              type="button"
              title="Redo"
              disabled={!historyFlags.canRedo}
              onClick={redoClick}
            >
              Redo
            </button>
            <button
              type="button"
              title="Deselect — clear selection (camera stays put)"
              onClick={() => adjuster?.detach({ restoreWorld: true, focus: false })}
            >
              Deselect
            </button>
          </div>

          <div className="m2m-field">
            <label>Target</label>
            <select
              value={targetMode}
              onMouseDown={toggleNativeSelect}
              onTouchStart={toggleNativeSelect}
              onChange={(e) => syncTargetMode(e.target.value)}
            >
              <option value="object">Object</option>
              <option value="bone" disabled={!hasBones}>Bone</option>
            </select>
          </div>

          {viewportObjects.length > 1 && (
            <div className="m2m-field">
              <label>Object</label>
              <select
                value={objectTarget?.uuid || ''}
                onMouseDown={toggleNativeSelect}
                onTouchStart={toggleNativeSelect}
                onChange={(e) => selectObject(e.target.value)}
              >
                {viewportObjects.map((o) => (
                  <option key={o.uuid} value={o.uuid}>{labelOf(o)}</option>
                ))}
              </select>
            </div>
          )}

          <div className="m2m-field">
            <label>Channel</label>
            <select
              value={channel}
              onMouseDown={toggleNativeSelect}
              onTouchStart={toggleNativeSelect}
              onChange={(e) => {
                const next = e.target.value;
                setChannel(next);
                if (next === 'weight') setTargetMode('bone');
              }}
            >
              <option value="translate">Translate</option>
              <option value="rotate">Rotate</option>
              <option value="scale">Scale</option>
              <option value="weight">Skin weight</option>
            </select>
          </div>

          {weightMode ? (
            <>
              <div className="m2m-target-name" title={activeLabel}>
                {activeLabel}
              </div>
              <div className="m2m-toolbar">
                <button
                  type="button"
                  className={!paintArmed ? 'is-on' : ''}
                  onClick={() => setPaintArmed(false)}
                >
                  Camera
                </button>
                <button
                  type="button"
                  className={paintArmed ? 'is-on' : ''}
                  onClick={() => setPaintArmed(true)}
                >
                  Paint
                </button>
              </div>
              <div className="m2m-field">
                <label htmlFor="m2m-weight-brush">Brush {(brushRadius * 100).toFixed(1)} cm</label>
                <input
                  id="m2m-weight-brush"
                  className="m2m-brush-range"
                  type="range"
                  min="0.01"
                  max="0.2"
                  step="0.005"
                  value={brushRadius}
                  onChange={(e) => setBrushRadius(Number(e.target.value))}
                />
              </div>
            </>
          ) : (
            <>
          <div className="m2m-toolbar">
            <button
              type="button"
              className={uniformScale ? 'is-on' : ''}
              aria-pressed={uniformScale}
              disabled={!canEdit}
              title="Uniform scale: changing X, Y or Z scale (number, slider or gizmo) scales every unlocked axis proportionally"
              onClick={toggleUniform}
            >
              Uniform scale{uniformScale ? ': on' : ''}
            </button>
          </div>

          <div className="m2m-field">
            <label>Space</label>
            <select
              value={space}
              onMouseDown={toggleNativeSelect}
              onTouchStart={toggleNativeSelect}
              onChange={(e) => onSpaceChange(e.target.value)}
            >
              <option value="local">Object / Local</option>
              <option value="world">World</option>
            </select>
          </div>

          <div className="m2m-field">
            <label>Pivot</label>
            <select
              value={pivot}
              title="Where the object gizmo sits. Only affects rotation."
              onMouseDown={toggleNativeSelect}
              onTouchStart={toggleNativeSelect}
              onChange={(e) => onPivotChange(e.target.value)}
            >
              <option value="center">Center</option>
              <option value="top">Top</option>
              <option value="bottom">Bottom</option>
            </select>
          </div>

          <div className="m2m-toolbar">
            <button
              type="button"
              className={gizmoVisible ? 'is-on' : ''}
              disabled={!objectTarget}
              title="Show/hide this object's gizmo (same as right-clicking the object)"
              onClick={toggleObjectGizmo}
            >
              {gizmoVisible ? 'Hide gizmo' : 'Show gizmo'}
            </button>
          </div>

          <div className="m2m-target-name" title={activeLabel}>
            {activeLabel}
          </div>

          {AXES.map((axis) => {
            const locked = isAxisLocked(axis);
            const value = readAxisValue(axis);
            const percent = hasAxisSlider(channel) ? sliderPercentFromValue(channel, value) : null;
            return (
              <div className={`m2m-axis-row${locked ? ' is-locked' : ''}`} key={axis}>
                <span className="axis-label">{axis.toUpperCase()}</span>
                <button type="button" onClick={() => nudge(axis, -1)} disabled={!canEdit || locked}>−</button>
                <AxisNumberField
                  axis={axis}
                  channel={channel}
                  value={value}
                  percent={percent}
                  disabled={!canEdit}
                  locked={locked}
                  active={activeAxis === axis}
                  onFocusAxis={setActiveAxis}
                  onCommit={(ax, val) => writeAxisValue(ax, val)}
                  onScrubStart={scrubStart}
                  onScrub={scrubMove}
                  onScrubEnd={scrubEnd}
                />
                <button type="button" onClick={() => nudge(axis, 1)} disabled={!canEdit || locked}>+</button>
                <button
                  type="button"
                  className={`m2m-lock${locked ? ' is-locked' : ''}`}
                  aria-pressed={locked}
                  disabled={!canEdit}
                  title={locked
                    ? `${axis.toUpperCase()} is locked on ${channel} — click to unlock`
                    : `Lock ${axis.toUpperCase()} on ${channel} (other channels keep their own locks)`}
                  onClick={() => toggleLock(axis)}
                >
                  <LockIcon locked={locked} />
                </button>
              </div>
            );
          })}

          <div className="m2m-toolbar m2m-grid3 m2m-rotate-steps" role="group" aria-label={`Rotate +${ROTATE_STEP_DEGREES} degrees`}>
            {AXES.map((ax) => {
              const locked = isRotateLocked(ax);
              return (
                <button
                  key={ax}
                  type="button"
                  className={locked ? 'is-locked' : ''}
                  disabled={!canEdit || locked}
                  title={locked
                    ? `${ax.toUpperCase()} is locked on Rotate`
                    : `Rotate +${ROTATE_STEP_DEGREES}° about ${ax.toUpperCase()} (each press adds another ${ROTATE_STEP_DEGREES}°${isObjectEdit ? `; pivot: ${pivot}` : ''})`}
                  onClick={() => rotateStepClick(ax)}
                >
                  +{ROTATE_STEP_DEGREES}° {ax.toUpperCase()}
                </button>
              );
            })}
          </div>

          <div className="m2m-toolbar m2m-grid3">
            {AXES.map((ax) => (
              <button
                key={ax}
                type="button"
                className={isAxisLocked(ax) ? 'is-locked' : ''}
                disabled={!canEdit || isAxisLocked(ax)}
                title={isAxisLocked(ax)
                  ? `${ax.toUpperCase()} is locked on ${channel}`
                  : `Reset ${channel} ${ax.toUpperCase()} to ${channel === 'scale' ? '1' : '0'} (baseline)`}
                onClick={() => resetAxisClick(ax)}
              >
                Reset {ax.toUpperCase()}
              </button>
            ))}
            <button
              type="button"
              className="m2m-span-all"
              disabled={!canEdit}
              title={`Reset X/Y/Z of ${channel} to the baseline (locked axes stay as they are)`}
              onClick={resetAllClick}
            >
              Reset all
            </button>
          </div>

          <div className="m2m-toolbar">
            <button
              type="button"
              disabled={!isObjectEdit}
              title="Freeze transform: the current position, rotation and scale become the new zero (0, 0, 0 / scale 1). The object does not move."
              onClick={() => freezeObjectClick(activeTarget)}
            >
              Set as zero
            </button>
            <button
              type="button"
              className="m2m-danger"
              disabled={!isObjectEdit}
              title="Remove this object from the viewport (not from disk). Undo restores it."
              onClick={() => deleteObjectClick(activeTarget)}
            >
              Delete
            </button>
          </div>

            </>
          )}
          <div className="m2m-retopo-panel">
            <AdjusterMeshTools disabled={!model} onRun={onRunMeshTool} />
          </div>
        </>
      )}
    </div>
    </>
  );
}
