/**
 * Pure model for the viewport right-click menu (enablement + checked state).
 */
import { classifyViewportObject } from './viewportObjectTransform.js';

/**
 * @param {import('three').Object3D|null} obj
 */
export function objectRigInfo(obj) {
  let bones = 0;
  let skinned = false;
  obj?.traverse?.((n) => {
    if (n.isBone) bones += 1;
    if (n.isSkinnedMesh) skinned = true;
  });
  return { bones, skinned };
}

/**
 * @param {{
 *   object: import('three').Object3D|null,   // right-clicked object (null = empty space)
 *   currentModel?: import('three').Object3D|null,
 *   canUndo?: boolean, canRedo?: boolean,
 *   channel?: 'translate'|'rotate'|'scale'|'weight',
 *   pivot?: 'center'|'top'|'bottom',
 *   targetMode?: 'object'|'bone',
 *   gizmoVisible?: boolean,
 * }} s
 * @returns {Array<{ id: string, label: string, group?: string, checked?: boolean, disabled?: boolean, separator?: boolean }>}
 */
export function buildViewportContextMenu(s) {
  const obj = s.object || null;
  const history = [
    { id: 'undo', label: 'Undo', disabled: !s.canUndo },
    { id: 'redo', label: 'Redo', disabled: !s.canRedo },
  ];
  if (!obj) return history; // empty space: reduced menu

  const kind = classifyViewportObject(obj);
  const { bones, skinned } = objectRigInfo(obj);
  // Bone tools (skeleton helpers, skin-weight brush) run on the active model only.
  const isActive = Boolean(s.currentModel) && s.currentModel === obj;
  const boneOk = isActive && bones > 0 && kind !== 'splat' && kind !== 'points';
  const weightOk = boneOk && skinned;
  const channel = s.channel || 'translate';
  const pivot = s.pivot || 'center';
  const target = s.targetMode || 'object';

  return [
    { id: 'delete', label: 'Delete' },
    ...history,
    { id: 'sep1', separator: true },
    { id: 'channel:translate', group: 'Channel', label: 'Translate', checked: channel === 'translate' },
    { id: 'channel:rotate', group: 'Channel', label: 'Rotate', checked: channel === 'rotate' },
    { id: 'channel:scale', group: 'Channel', label: 'Scale', checked: channel === 'scale' },
    { id: 'channel:weight', group: 'Channel', label: 'Skin weight', checked: channel === 'weight', disabled: !weightOk },
    { id: 'sep2', separator: true },
    { id: 'pivot:center', group: 'Pivot', label: 'Center', checked: pivot === 'center' },
    { id: 'pivot:top', group: 'Pivot', label: 'Top', checked: pivot === 'top' },
    { id: 'pivot:bottom', group: 'Pivot', label: 'Bottom', checked: pivot === 'bottom' },
    { id: 'sep3', separator: true },
    { id: 'target:object', group: 'Target', label: 'Object', checked: target === 'object' },
    { id: 'target:bone', group: 'Target', label: 'Bone', checked: target === 'bone', disabled: !boneOk },
    { id: 'sep4', separator: true },
    { id: 'gizmo', label: s.gizmoVisible ? 'Hide gizmo' : 'Show gizmo' },
  ];
}

/**
 * Keep a menu of size w×h fully on-screen near (x, y).
 */
export function clampMenuPosition(x, y, w, h, vw, vh, margin = 4) {
  let left = x;
  let top = y;
  if (left + w + margin > vw) left = Math.max(margin, x - w);
  if (top + h + margin > vh) top = Math.max(margin, vh - h - margin);
  left = Math.max(margin, Math.min(left, vw - w - margin));
  top = Math.max(margin, top);
  return { left, top };
}
