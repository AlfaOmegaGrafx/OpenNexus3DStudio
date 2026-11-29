/**
 * Immersive XR avatar locomotion clips — Idle / Walking / Running / Waving.
 *
 * Uses the same Studio animation-panel Mixamo FBX paths (loot-assets) plus
 * Running from lora-assets (panel has Idle/Walking/Waving only).
 *
 * Space-Time plays these whenever the walker body is visible.
 * OpenNexus uses them for Move: Avatar and third-person view.
 *
 * USER-LOCKED 2026-11-29 (`Unlock opennexus-loco-anims-20261129`): numbered
 * loot Idle/Walking must be real FBX. Formal Web App dies if Vite serves SPA
 * HTML for `/loot-assets/animations/*.fbx` (restart Vite after replacing files).
 */
import { AnimationManager } from './animationManager.js';
import {
  applyDeadzone,
  readLeftThumbstickAxes,
} from './sceneManagerXrAxes.js';
import { readTriggerPressed } from './sceneManagerXrGamepadButtons.js';
import {
  ensureStudioAnimationEntries,
  resolveCanonicalStudioAnimationEntries,
} from './studioAnimations.js';

/** Right controller B (xr-standard secondary button). */
export const XR_WAVE_BUTTON_B = 5;

/** Studio panel clips + run fallback. */
export const XR_LOCO_RUN_PATH = '/lora-assets/animations/Running.fbx';

/**
 * AnimationManager advances the mixer by this fixed step per `update()`.
 * OpenNexus immersive playback is driven only by AnimationManager's built-in
 * `setInterval(..., 1000/30)` — one update per 30 Hz tick at speed 1.
 * Space-Time XR must use that same cadence (do not also tick from XR frames).
 */
export const ANIM_MANAGER_MIXER_DELTA = 1 / 30;

/**
 * Mixamo Idle/Walk jaw + morph tracks overwrite mic lip-sync visemes every mixer tick.
 * OpenNexus attach() strips these; Space-Time bindVrm() leaves clips intact.
 */
const FACE_LOCO_TRACK_RE =
  /jaw|mouth|chin|tongue|viseme|blink|eyeBlink|morphTargetInfluences|\[aa\]|\[oh\]|\[ee\]|\[ih\]|\[ou\]|sil\b|lip/i;

/** Mixamo hips translation lifts the walker off the walk mesh (breaks STXR foot plant). */
const HIPS_ROOT_MOTION_RE = /hips.*\.position$/i;

/**
 * @param {import('three').AnimationClip|null|undefined} clip
 * @returns {number} tracks removed
 */
export function stripFaceTracksFromLocoClip(clip) {
  if (!clip?.tracks?.length) return 0;
  const before = clip.tracks.length;
  clip.tracks = clip.tracks.filter((t) => !FACE_LOCO_TRACK_RE.test(String(t?.name || '')));
  return before - clip.tracks.length;
}

/**
 * Mute jaw/mouth tracks on the active AnimationManager clips (OpenNexus lip-sync).
 * @param {import('./animationManager').AnimationManager|null|undefined} animationManager
 * @returns {number}
 */
export function muteLocoAnimFaceTracks(animationManager) {
  if (!animationManager) return 0;
  let removed = 0;
  removed += stripFaceTracksFromLocoClip(animationManager.currentClip);
  const controls = animationManager.animationControls || [];
  for (const control of controls) {
    for (const anim of control.animations || []) {
      removed += stripFaceTracksFromLocoClip(anim);
    }
    for (const action of control.actions || []) {
      try {
        removed += stripFaceTracksFromLocoClip(action.getClip?.());
      } catch {
        /* ignore */
      }
    }
  }
  return removed;
}

/**
 * @param {import('three').AnimationClip|null|undefined} clip
 * @returns {number}
 */
export function stripHipsRootMotionFromLocoClip(clip) {
  if (!clip?.tracks?.length) return 0;
  const before = clip.tracks.length;
  clip.tracks = clip.tracks.filter((t) => !HIPS_ROOT_MOTION_RE.test(String(t?.name || '')));
  return before - clip.tracks.length;
}

/**
 * Space-Time XR: drop hips translation so walk-surface snap keeps feet planted.
 * @param {import('./animationManager').AnimationManager|null|undefined} animationManager
 * @returns {number}
 */
export function muteLocoAnimHipsRootMotion(animationManager) {
  if (!animationManager) return 0;
  let removed = 0;
  removed += stripHipsRootMotionFromLocoClip(animationManager.currentClip);
  const controls = animationManager.animationControls || [];
  for (const control of controls) {
    for (const anim of control.animations || []) {
      removed += stripHipsRootMotionFromLocoClip(anim);
    }
    for (const action of control.actions || []) {
      try {
        removed += stripHipsRootMotionFromLocoClip(action.getClip?.());
      } catch {
        /* ignore */
      }
    }
  }
  return removed;
}

/**
 * Legacy helper — XR-frame speed scaling was removed (it double-advanced with the
 * AnimationManager 30 Hz interval and made STXR clips ~2× OpenNexus immersive).
 * Kept for tests / callers; always returns 1 (OpenNexus cadence).
 * @param {number} [_deltaSeconds]
 * @returns {number}
 */
export function resolveLocoAnimMixerSpeed(_deltaSeconds) {
  return 1;
}

/**
 * @param {Array<{ name: string, path: string }>} [entries]
 * @returns {{ idle: {name:string,path:string}|null, walk: {name:string,path:string}|null, run: {name:string,path:string}|null, wave: {name:string,path:string}|null }}
 */
export function resolveXrLocomotionAnimClips(entries) {
  const list = Array.isArray(entries) && entries.length
    ? entries
    : resolveCanonicalStudioAnimationEntries();
  const find = (re) => list.find((e) => re.test(String(e.name || ''))) || null;
  return {
    idle: find(/^idle$/i) || find(/idle/i),
    walk: find(/^walking$/i) || find(/walk/i),
    wave: find(/^waving$/i) || find(/wave/i),
    run: { name: 'Running', path: XR_LOCO_RUN_PATH },
  };
}

/**
 * @param {import('./sceneManagerXrInput.js').XrPointerState[]} pointers
 */
export function readXrLeftStickMoving(pointers) {
  const left = pointers?.find((p) => p.handedness === 'left') || null;
  if (!left) return false;
  const axes = readLeftThumbstickAxes(left);
  return applyDeadzone(axes.x) !== 0 || applyDeadzone(axes.y) !== 0;
}

/**
 * @param {import('./sceneManagerXrInput.js').XrPointerState[]} pointers
 */
export function readXrSprintTrigger(pointers) {
  if (!pointers?.length) return false;
  for (const p of pointers) {
    if (p?.connected && p.inputSource && readTriggerPressed(p.inputSource)) {
      return true;
    }
  }
  return false;
}

/**
 * Right B — wave oneshot.
 * @param {import('./sceneManagerXrInput.js').XrPointerState[]} pointers
 */
export function readXrWaveButtonB(pointers) {
  const right = pointers?.find((p) => p.handedness === 'right') || null;
  if (!right?.connected || !right.inputSource?.gamepad) return false;
  const b = right.inputSource.gamepad.buttons?.[XR_WAVE_BUTTON_B];
  return !!(b?.pressed || (typeof b?.value === 'number' && b.value > 0.5));
}

/**
 * @param {{ moving: boolean, sprint: boolean, waveEdge: boolean }} input
 * @returns {'idle'|'walk'|'run'|'wave'}
 */
export function resolveXrLocomotionAnimState(input) {
  if (input?.waveEdge) return 'wave';
  if (!input?.moving) return 'idle';
  if (input.sprint) return 'run';
  return 'walk';
}

export class XrAvatarLocomotionAnims {
  constructor() {
    /** @type {import('./animationManager').AnimationManager|null} */
    this._am = null;
    /** @type {ReturnType<typeof resolveXrLocomotionAnimClips>|null} */
    this._clips = null;
    /** @type {'idle'|'walk'|'run'|'wave'|null} */
    this._state = null;
    this._waveUntilMs = 0;
    this._prevWave = false;
    this._playToken = 0;
    this._ownsManager = false;
    this._preloadStarted = false;
    /** OpenNexus attach: strip jaw/mouth so mic lip-sync owns the face. */
    this._preserveFaceForLipSync = false;
  }

  /**
   * Attach an existing AnimationManager (main OpenNexus character).
   * @param {import('./animationManager').AnimationManager|null|undefined} animationManager
   */
  attach(animationManager) {
    if (!animationManager) return false;
    this._disposeOwnedManager();
    this._am = animationManager;
    this._ownsManager = false;
    this._preserveFaceForLipSync = true;
    ensureStudioAnimationEntries(animationManager);
    this._clips = resolveXrLocomotionAnimClips(
      animationManager._studioAnimationEntries,
    );
    this._state = null;
    this._waveUntilMs = 0;
    this._prevWave = false;
    void this.preload();
    return true;
  }

  /**
   * Create a dedicated AnimationManager for a Space-Time walker VRM.
   * @param {import('@pixiv/three-vrm').VRM|null|undefined} vrm
   */
  bindVrm(vrm) {
    if (!vrm) return false;
    this._disposeOwnedManager();
    const am = new AnimationManager();
    am.paused = true;
    am.setPrimaryAnimationVrm(vrm);
    am.addVRM(vrm);
    this._am = am;
    this._ownsManager = true;
    this._preserveFaceForLipSync = false;
    this._tickAccum = 0;
    ensureStudioAnimationEntries(am);
    this._clips = resolveXrLocomotionAnimClips(am._studioAnimationEntries);
    this._state = null;
    this._waveUntilMs = 0;
    this._prevWave = false;
    void this.preload();
    console.info('[spacetime-xr] walker locomotion bound');
    return true;
  }

  /** @returns {import('./animationManager').AnimationManager|null} */
  get animationManager() {
    return this._am;
  }

  /** Clip the owner headset is playing: idle, walk, run, or wave. */
  currentAnim() {
    const state = this._state;
    if (state === 'walk' || state === 'run' || state === 'wave') return state;
    return 'idle';
  }

  /**
   * Play the clip a remote peer announced. Used by 2D and immersive presence.
   * @param {string} name
   */
  playNamed(name) {
    const key = name === 'walk' || name === 'run' || name === 'wave' ? name : 'idle';
    this._desired = key;
    if (!this._am || !this._clips) return;
    if (this._state === key) return;
    this._state = key;
    void this._playClip(key);
  }

  async preload() {
    if (!this._am || !this._clips || this._preloadStarted) return;
    this._preloadStarted = true;
    const first = this._desired || 'idle';
    const key = this._clips[first] ? first : 'idle';
    if (!this._clips[key]) return;
    await this._playClip(key);
    if (!this._state) this._state = key;
  }

  /**
   * Advance the Space-Time mixer from the XR frame.
   * bindVrm() pauses the AnimationManager interval because that timer does not
   * run on the headset. One step per 1/30 s keeps speed at 1.
   * OpenNexus attach() leaves the interval running and does not call this.
   * @param {number} [_deltaSeconds]
   */
  tickMixer(_deltaSeconds) {
    const am = this._am;
    if (!am?.paused) return;
    const dt = Number.isFinite(_deltaSeconds) && _deltaSeconds > 0 ? _deltaSeconds : 0;
    this._tickAccum = (this._tickAccum || 0) + dt;
    if (this._tickAccum < ANIM_MANAGER_MIXER_DELTA) return;
    this._tickAccum -= ANIM_MANAGER_MIXER_DELTA;
    if (this._tickAccum > 0.1) this._tickAccum = 0;
    am.update(true);
  }

  /**
   * @param {import('./sceneManagerXrInput.js').XrPointerState[]} pointers
   * @param {{ enabled: boolean, nowMs?: number, moving?: boolean, sprint?: boolean }} options
   */
  updateFromPointers(pointers, options = {}) {
    const enabled = !!options.enabled;
    if (!this._am || !this._clips) return;

    if (!enabled) {
      this._prevWave = false;
      if (this._state && this._state !== 'idle') {
        this._state = 'idle';
        void this._playClip('idle');
      }
      return;
    }

    const now =
      typeof options.nowMs === 'number'
        ? options.nowMs
        : typeof performance !== 'undefined'
          ? performance.now()
          : Date.now();

    const wavePressed = readXrWaveButtonB(pointers);
    const waveEdge = wavePressed && !this._prevWave;
    this._prevWave = wavePressed;

    if (this._state === 'wave' && now < this._waveUntilMs && !waveEdge) {
      return;
    }

    const moving =
      typeof options.moving === 'boolean'
        ? options.moving
        : readXrLeftStickMoving(pointers);
    const sprint =
      typeof options.sprint === 'boolean'
        ? options.sprint
        : moving && readXrSprintTrigger(pointers);
    const next = resolveXrLocomotionAnimState({ moving, sprint, waveEdge });

    if (next === 'wave') {
      this._state = 'wave';
      void this._playClip('wave').then(() => {
        const dur = this._am?.getCurrentClipDuration?.() || 2.2;
        this._waveUntilMs = now + Math.max(0.6, dur) * 1000;
      });
      return;
    }

    if (next !== this._state) {
      this._state = next;
      void this._playClip(next);
    }
  }

  reset() {
    this._state = null;
    this._waveUntilMs = 0;
    this._prevWave = false;
    this._playToken += 1;
  }

  dispose() {
    this.reset();
    this._disposeOwnedManager();
    this._am = null;
    this._clips = null;
    this._preloadStarted = false;
  }

  _disposeOwnedManager() {
    if (this._ownsManager && this._am) {
      try {
        this._am.clearCurrentAnimations?.();
      } catch {
        /* ignore */
      }
    }
    if (this._ownsManager) {
      this._am = null;
    }
    this._ownsManager = false;
    this._preloadStarted = false;
  }

  /**
   * @param {'idle'|'walk'|'run'|'wave'} key
   */
  async _playClip(key) {
    const clip = this._clips?.[key];
    const am = this._am;
    if (!clip?.path || !am) return;
    const token = ++this._playToken;
    try {
      await am.loadAnimation(clip.path, false, 0, true, '', clip.name);
      if (token !== this._playToken) return;
      if (this._preserveFaceForLipSync) {
        muteLocoAnimFaceTracks(am);
      }
      // Space-Time owned mixer: remove hips root motion so walk-surface snap keeps feet down.
      if (this._ownsManager) {
        muteLocoAnimHipsRootMotion(am);
      }
      am.play?.();
      am.setSpeed?.(1);
      am.triggerPrimarySync?.();
    } catch (err) {
      console.warn(
        '[xr-loco-anim] failed to load',
        clip.name,
        err?.message || err,
      );
    }
  }
}
