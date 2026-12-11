/**
 * Transform undo/redo for Adjuster — patterned after Mesh2Motion UndoRedoSystem
 * (scottpetrovic/mesh2motion-app) but scoped to Object3D local transforms.
 */

/**
 * @typedef {{ uuid: string, name: string, position: number[], rotation: number[], scale: number[] }} TransformSnapshot
 */

/**
 * @param {import('three').Object3D} object
 * @returns {TransformSnapshot|null}
 */
export function captureTransformSnapshot(object) {
  if (!object) return null;
  return {
    uuid: object.uuid,
    name: object.name || '',
    position: object.position.toArray(),
    rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
    scale: object.scale.toArray(),
  };
}

/**
 * @param {import('three').Object3D} object
 * @param {TransformSnapshot} snapshot
 */
export function applyTransformSnapshot(object, snapshot) {
  if (!object || !snapshot) return;
  object.position.fromArray(snapshot.position);
  object.rotation.set(snapshot.rotation[0], snapshot.rotation[1], snapshot.rotation[2]);
  object.scale.fromArray(snapshot.scale);
  object.updateMatrixWorld?.(true);
}

/**
 * @param {number} [maxHistory=50]
 */
export function createTransformHistory(maxHistory = 50) {
  /**
   * Entries are either transform snapshot arrays or action objects
   * ({ action: { undo(), redo(), label } }) for delete / baseline changes.
   * @type {Array<TransformSnapshot[]|{action: {undo: Function, redo: Function, label?: string}}>}
   */
  let undoStack = [];
  let redoStack = [];

  const copySnaps = (snapshots) => snapshots.map((s) => ({
    ...s, position: [...s.position], rotation: [...s.rotation], scale: [...s.scale],
  }));

  /** Current state of the same objects an entry touches (so redo restores the right ones). */
  const captureSame = (entry, resolve, captureCurrent) => {
    const out = [];
    for (const snap of entry) {
      const obj = resolve(snap.uuid);
      const cur = obj ? captureTransformSnapshot(obj) : null;
      if (cur) out.push(cur);
    }
    if (out.length) return out;
    return captureCurrent ? captureCurrent() : [];
  };

  const step = (from, to, resolve, captureCurrent, dir) => {
    if (!from.length) return false;
    const entry = from.pop();
    if (!Array.isArray(entry) && entry?.action) {
      if (dir === 'undo') entry.action.undo();
      else entry.action.redo();
      to.push(entry);
      return true;
    }
    const current = captureSame(entry, resolve, captureCurrent);
    if (current?.length) to.push(copySnaps(current));
    entry.forEach((snap) => {
      const obj = resolve(snap.uuid);
      if (obj) applyTransformSnapshot(obj, snap);
    });
    return true;
  };

  return {
    /**
     * @param {TransformSnapshot[]} snapshots
     */
    push(snapshots) {
      if (!snapshots?.length) return;
      undoStack.push(copySnaps(snapshots));
      if (undoStack.length > maxHistory) undoStack.shift();
      redoStack = [];
    },

    /**
     * Undoable non-transform action (delete object, set baseline).
     * @param {{ undo: Function, redo: Function, label?: string }} action
     */
    pushAction(action) {
      if (!action?.undo || !action?.redo) return;
      undoStack.push({ action });
      if (undoStack.length > maxHistory) undoStack.shift();
      redoStack = [];
    },

    /**
     * @param {(uuid: string) => (import('three').Object3D|null|undefined)} resolve
     * @param {() => TransformSnapshot[]} [captureCurrent] fallback when entry objects can't be resolved
     * @returns {boolean}
     */
    undo(resolve, captureCurrent) {
      return step(undoStack, redoStack, resolve, captureCurrent, 'undo');
    },

    /**
     * @param {(uuid: string) => (import('three').Object3D|null|undefined)} resolve
     * @param {() => TransformSnapshot[]} [captureCurrent]
     * @returns {boolean}
     */
    redo(resolve, captureCurrent) {
      return step(redoStack, undoStack, resolve, captureCurrent, 'redo');
    },

    canUndo() {
      return undoStack.length > 0;
    },

    canRedo() {
      return redoStack.length > 0;
    },

    clear() {
      undoStack = [];
      redoStack = [];
    },
  };
}
