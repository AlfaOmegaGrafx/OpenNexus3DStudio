/**
 * Clothing Studio route visibility (keep-alive).
 *
 * Main.jsx keeps `/studio` React state mounted after the first visit and hides
 * it with display:none when navigating away. Studio TaskMeshPreviews must
 * drop inView / release WebGL; mesh ArrayBuffers stay cached for fast resume.
 */

let studioRouteVisible = false;

/** @type {Set<(visible: boolean) => void>} */
const listeners = new Set();

/** @param {boolean} visible */
export function setStudioRouteVisible(visible) {
  const next = Boolean(visible);
  if (next === studioRouteVisible) return;
  studioRouteVisible = next;
  for (const fn of listeners) {
    try {
      fn(studioRouteVisible);
    } catch {
      /* ignore subscriber errors */
    }
  }
}

export function getStudioRouteVisible() {
  return studioRouteVisible;
}

/** @param {(visible: boolean) => void} fn */
export function subscribeStudioRouteVisible(fn) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
