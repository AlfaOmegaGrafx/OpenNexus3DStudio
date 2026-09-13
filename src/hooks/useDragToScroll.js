import { useRef, useCallback } from 'react';

/** Slightly low so grab feels responsive without eating clicks. */
const DRAG_THRESHOLD_PX = 4;

const DEFAULT_INTERACTIVE_SELECTOR = [
  'button',
  'select',
  'input',
  'textarea',
  'a',
  '[contenteditable="true"]',
  '[role="slider"]',
  '[data-no-drag-scroll]',
  // Clothing Studio / Task Manager 3D OrbitControls + React Flow pan/node drag
  'canvas',
  '.task-mesh-preview',
  '.task-mesh-preview-canvas',
  '.react-flow',
  '.react-flow__pane',
  '.react-flow__node',
  '.react-flow__minimap',
  '.studio-graph-host',
].join(', ');

const TEXT_SELECT_TAGS = new Set([
  'P',
  'SPAN',
  'LABEL',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'TD',
  'TH',
  'CODE',
  'STRONG',
  'EM',
  'SMALL',
  'B',
  'I',
  'U',
  'DT',
  'DD',
]);

function isInteractiveDragTarget(target, selector) {
  return Boolean(target?.closest?.(selector));
}

/**
 * True only when the pointer is on real text content the user might want to highlight.
 * Padding / chrome / empty space around text → grab-scroll instead.
 * Uses the element under the pointer (not a distant section ancestor).
 */
function isTextSelectableTarget(target) {
  if (!target) return false;
  let el = target;
  if (el.nodeType === Node.TEXT_NODE) {
    if (!(el.textContent || '').trim()) return false;
    el = el.parentElement;
  }
  if (!el || el.nodeType !== Node.ELEMENT_NODE || !el.closest) return false;
  if (el.closest('[data-allow-text-select]')) return true;
  if (el.closest('[data-no-text-select]')) return false;
  // Direct hit only — do not treat a whole section as "text" via closest().
  if (!TEXT_SELECT_TAGS.has(el.tagName)) return false;
  return Boolean((el.textContent || '').trim());
}

function clearWindowSelection() {
  const sel = window.getSelection?.();
  if (sel && sel.rangeCount) sel.removeAllRanges();
}

function hasTextSelection() {
  const sel = window.getSelection?.();
  return Boolean(sel && sel.type === 'Range' && sel.toString().length > 0);
}

/** Soft axis bias — still prefers scroll axis but no longer finicky. */
function exceedsScrollDragThreshold(axis, dx, dy) {
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (axis === 'x') {
    return adx >= DRAG_THRESHOLD_PX && adx >= ady * 0.85;
  }
  if (axis === 'y') {
    return ady >= DRAG_THRESHOLD_PX && ady >= adx * 0.85;
  }
  return Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX;
}

/**
 * Pointer drag + wheel helper for overflow scroll regions.
 * Grab-scroll wins on chrome/padding; text highlight only when pointer starts on text.
 * @param {'x' | 'y' | 'both'} axis
 */
export function useDragToScroll({
  axis = 'x',
  interactiveSelector = DEFAULT_INTERACTIVE_SELECTOR,
  disabled = false,
  draggingClassName = 'is-drag-scrolling',
} = {}) {
  const scrollRef = useRef(null);
  const dragRef = useRef(null);

  const clearDrag = useCallback(
    (pointerId) => {
      const el = scrollRef.current;
      const state = dragRef.current;
      if (!state) return;
      if (state.active && pointerId != null && el?.hasPointerCapture?.(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
      dragRef.current = null;
      if (draggingClassName) {
        el?.classList.remove(draggingClassName);
      }
    },
    [draggingClassName],
  );

  const activateDrag = useCallback(
    (el, e) => {
      if (!dragRef.current || dragRef.current.active) return;
      dragRef.current.active = true;
      clearWindowSelection();
      el.setPointerCapture(e.pointerId);
      if (draggingClassName) {
        el.classList.add(draggingClassName);
      }
    },
    [draggingClassName],
  );

  const onPointerDown = useCallback(
    (e) => {
      if (disabled) return;
      const el = scrollRef.current;
      if (!el || e.button !== 0 || isInteractiveDragTarget(e.target, interactiveSelector)) {
        return;
      }

      const preferTextSelect = isTextSelectableTarget(e.target);
      if (!preferTextSelect) {
        // Grab intent — block native selection so drag feels strong, not finicky.
        clearWindowSelection();
        e.preventDefault();
      }

      dragRef.current = {
        active: false,
        preferTextSelect,
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: el.scrollLeft,
        scrollTop: el.scrollTop,
      };
    },
    [disabled, interactiveSelector],
  );

  const onPointerMove = useCallback(
    (e) => {
      const el = scrollRef.current;
      const state = dragRef.current;
      if (!el || !state) return;

      if (!state.active) {
        const dx = e.clientX - state.startX;
        const dy = e.clientY - state.startY;
        if (!exceedsScrollDragThreshold(axis, dx, dy)) return;

        // Started on text: only steal if we already have a selection and
        // movement is clearly scroll-dominant; otherwise let highlight finish.
        if (state.preferTextSelect && hasTextSelection()) {
          dragRef.current = null;
          return;
        }
        if (state.preferTextSelect && !hasTextSelection()) {
          // Text press but user dragged — treat as grab-scroll.
          clearWindowSelection();
        }
        activateDrag(el, e);
      }

      if (!dragRef.current?.active) return;
      e.preventDefault();
      e.stopPropagation();
      if (axis === 'x' || axis === 'both') {
        el.scrollLeft = state.scrollLeft - (e.clientX - state.startX);
      }
      if (axis === 'y' || axis === 'both') {
        el.scrollTop = state.scrollTop - (e.clientY - state.startY);
      }
    },
    [axis, activateDrag],
  );

  const onPointerUp = useCallback(
    (e) => {
      clearDrag(e.pointerId);
    },
    [clearDrag],
  );

  const onPointerCancel = useCallback(
    (e) => {
      clearDrag(e.pointerId);
    },
    [clearDrag],
  );

  const onWheel = useCallback(
    (e) => {
      if (disabled) return;
      const el = scrollRef.current;
      if (!el) return;

      e.stopPropagation();

      if (axis === 'x') {
        const maxScroll = el.scrollWidth - el.clientWidth;
        if (maxScroll <= 0) {
          e.preventDefault();
          return;
        }
        const { deltaX, deltaY } = e;
        let scrollDelta = 0;
        if (Math.abs(deltaX) > Math.abs(deltaY)) {
          scrollDelta = deltaX;
        } else if (e.shiftKey && deltaY !== 0) {
          scrollDelta = deltaY;
        } else if (deltaY !== 0) {
          scrollDelta = deltaY;
        }
        if (scrollDelta === 0) return;
        e.preventDefault();
        el.scrollLeft += scrollDelta;
        return;
      }

      if (axis === 'y') {
        // Native wheel scroll; only isolate from the 3D viewport / page.
        return;
      }
    },
    [axis, disabled],
  );

  return {
    scrollRef,
    scrollHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onWheel,
    },
  };
}
