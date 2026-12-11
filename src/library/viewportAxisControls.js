/**
 * Inspector axis helpers shared by the Adjuster panel, the Adjuster engine and the
 * per-object gizmos (pure functions + one tiny store, no React / Three scene access).
 *
 * - Per-channel X/Y/Z locks (Translate, Rotate, Scale, Skin weight). Locking X in one
 *   channel never locks X in another.
 * - Scale ratio constraints (locks + uniform scale) used by number fields, the
 *   slider and the gizmo drag.
 * - The 1–100 slider that lives inside each X/Y/Z number field: value ↔ percent map.
 */

export const AXES = ['x', 'y', 'z'];
export const LOCK_CHANNELS = ['translate', 'rotate', 'scale', 'weight'];

/** Each press of a "+90°" button adds this many degrees. */
export const ROTATE_STEP_DEGREES = 90;

const AXIS_INDEX = { x: 0, y: 1, z: 2 };
export const axisIndex = (axis) => AXIS_INDEX[axis] ?? -1;

/**
 * Per-channel axis lock store. Locks belong to the channel, not the target:
 * switching channels shows that channel's own locks.
 */
export function createAxisLocks() {
  const state = {};
  for (const c of LOCK_CHANNELS) state[c] = { x: false, y: false, z: false };
  const ok = (channel, axis) => Boolean(state[channel]) && axisIndex(axis) >= 0;
  return {
    isLocked(channel, axis) {
      return ok(channel, axis) ? state[channel][axis] : false;
    },
    set(channel, axis, locked) {
      if (!ok(channel, axis)) return false;
      state[channel][axis] = Boolean(locked);
      return state[channel][axis];
    },
    toggle(channel, axis) {
      if (!ok(channel, axis)) return false;
      state[channel][axis] = !state[channel][axis];
      return state[channel][axis];
    },
    any(channel) {
      return Boolean(state[channel]) && AXES.some((a) => state[channel][a]);
    },
    get(channel) {
      return state[channel] ? { ...state[channel] } : { x: false, y: false, z: false };
    },
    /** [x, y, z] booleans for a channel. */
    array(channel) {
      const s = state[channel] || { x: false, y: false, z: false };
      return [s.x, s.y, s.z];
    },
    clear() {
      for (const c of LOCK_CHANNELS) state[c] = { x: false, y: false, z: false };
    },
  };
}

const MIN_SCALE = 0.001;

/**
 * Apply axis locks and uniform scale to per-axis scale ratios (new / start).
 * - Locked axes always stay at ratio 1 (unchanged).
 * - Uniform: every unlocked axis gets the ratio of the axis that was actually dragged
 *   (the unlocked axis whose ratio is furthest from 1), so the object scales
 *   proportionally.
 * @param {number[]} ratios [x, y, z]
 * @param {boolean[]|null} [locks]
 * @param {boolean} [uniform]
 * @returns {number[]}
 */
export function constrainScaleRatios(ratios, locks = null, uniform = false) {
  const r = [ratios[0], ratios[1], ratios[2]].map((v) => (Number.isFinite(v) && v > 0 ? v : 1));
  const locked = (i) => Boolean(locks && locks[i]);
  if (uniform) {
    let best = -1;
    let mag = 1e-9;
    for (let i = 0; i < 3; i += 1) {
      if (locked(i)) continue;
      const m = Math.abs(Math.log(r[i]));
      if (m > mag) {
        mag = m;
        best = i;
      }
    }
    const f = best >= 0 ? r[best] : 1;
    return r.map((_, i) => (locked(i) ? 1 : f));
  }
  return r.map((v, i) => (locked(i) ? 1 : v));
}

/**
 * New scale values after typing / scrubbing one axis.
 * @param {number[]} current [x, y, z] (ratio for objects, absolute scale for bones)
 * @param {string} axis
 * @param {number} value requested value of `axis`
 * @param {boolean[]|null} locks
 * @param {boolean} uniform
 * @returns {number[]|null} next values, or null when `axis` is locked
 */
export function nextScaleValues(current, axis, value, locks = null, uniform = false) {
  const i = axisIndex(axis);
  if (i < 0 || (locks && locks[i])) return null;
  const v = Math.max(MIN_SCALE, Number(value) || MIN_SCALE);
  const next = [current[0], current[1], current[2]];
  if (!uniform) {
    next[i] = v;
    return next;
  }
  const f = v / (current[i] || 1);
  for (let k = 0; k < 3; k += 1) {
    if (locks && locks[k]) continue;
    next[k] = Math.max(MIN_SCALE, current[k] * f);
  }
  next[i] = v;
  return next;
}

// ───────────────────────── 1–100 slider inside each XYZ number field ─────────────────────────

export const SLIDER_MIN = 1;
export const SLIDER_MAX = 100;
/** Pixels of horizontal movement before a press becomes a scrub (below it = click to type). */
export const SCRUB_THRESHOLD_PX = 3;

/**
 * What 1 and 100 mean per channel (values are what the number field shows):
 *   translate  1 → −5   100 → +5   (linear, units; 0 sits at ≈50)
 *   rotate     1 → −180° 100 → +180° (linear; 0° sits at ≈50)
 *   scale      1 → ×0.1  100 → ×10  (logarithmic; ×1 sits at ≈50)
 * Skin weight has no XYZ fields, so it has no slider.
 */
export const SLIDER_RANGES = {
  translate: { min: -5, max: 5, log: false },
  rotate: { min: -180, max: 180, log: false },
  scale: { min: 0.1, max: 10, log: true },
};

export const hasAxisSlider = (channel) => Boolean(SLIDER_RANGES[channel]);

/** Clamp to [1, 100] (rounded to 2 decimals so the bar does not jitter). */
export function clampSliderPercent(p) {
  const n = Number(p);
  if (!Number.isFinite(n)) return SLIDER_MIN;
  return Math.round(Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, n)) * 100) / 100;
}

/**
 * @param {string} channel
 * @param {number} value value shown in the number field
 * @returns {number|null} percent in [1, 100], null when the channel has no slider
 */
export function sliderPercentFromValue(channel, value) {
  const r = SLIDER_RANGES[channel];
  const v = Number(value);
  if (!r || !Number.isFinite(v)) return r ? SLIDER_MIN : null;
  let t;
  if (r.log) {
    const lo = Math.log(r.min);
    const hi = Math.log(r.max);
    t = (Math.log(Math.max(v, r.min * 0.0001)) - lo) / (hi - lo);
  } else {
    t = (v - r.min) / (r.max - r.min);
  }
  return clampSliderPercent(SLIDER_MIN + t * (SLIDER_MAX - SLIDER_MIN));
}

/**
 * @param {string} channel
 * @param {number} percent any number; clamped to [1, 100]
 * @returns {number|null} value for the number field
 */
export function valueFromSliderPercent(channel, percent) {
  const r = SLIDER_RANGES[channel];
  if (!r) return null;
  const p = clampSliderPercent(percent);
  const t = (p - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN);
  if (r.log) {
    const lo = Math.log(r.min);
    const hi = Math.log(r.max);
    return Math.exp(lo + t * (hi - lo));
  }
  return r.min + t * (r.max - r.min);
}

/**
 * Relative scrub: pressing never changes the value; dragging moves the fill from
 * where it started by `dx / width` of the full 1–100 span.
 * @param {number} startPercent percent at pointer-down
 * @param {number} dx horizontal pixels moved since pointer-down
 * @param {number} widthPx slider width in pixels
 */
export function scrubSliderPercent(startPercent, dx, widthPx) {
  const w = Math.max(1, Number(widthPx) || 1);
  return clampSliderPercent((Number(startPercent) || SLIDER_MIN) + (dx / w) * (SLIDER_MAX - SLIDER_MIN));
}
