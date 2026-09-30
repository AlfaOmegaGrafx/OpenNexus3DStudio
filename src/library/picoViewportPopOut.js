/**
 * Native WebSpatial Model loader on Pico only fetches plain http on 127.0.0.1
 * (self-signed https and blob: both fail in SpatializedStatic3DView).
 * Task meshes stay on the DGX API; the headset reaches them via adb reverse :7842.
 */

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const PICO_NATIVE_MODEL_ORIGIN = 'http://127.0.0.1:7842'

const JOB_IN_URL = /\/api\/v1\/system\/jobs\/([0-9a-f-]{36})\/download/i

/** Build the loopback download URL the native 3D loader can fetch, or null. */
export function nativePicoModelUrlFromJobId(jobId) {
  const id = String(jobId || '').trim()
  if (!JOB_ID.test(id)) return null
  return `${PICO_NATIVE_MODEL_ORIGIN}/api/v1/system/jobs/${id}/download`
}

/** Rewrite a Vite/proxy job download URL into the loopback URL, or null. */
export function nativePicoModelUrlFromAssetUrl(url) {
  const match = String(url || '').match(JOB_IN_URL)
  if (!match) return null
  return nativePicoModelUrlFromJobId(match[1])
}

export function isPicoSpatialModelName(name) {
  const ext = String(name || '').split('?')[0].split('.').pop()?.toLowerCase()
  return ext === 'glb' || ext === 'gltf' || ext === 'vrm'
}

/**
 * Pico's native 3D loader accepts a .glb URL. A .vrm file is the same container,
 * so the cache name uses .glb or the headset reports a load failure.
 */
export function picoSpatialCacheFilename(name) {
  const base = String(name || 'model.glb').split(/[/\\]/).pop() || 'model.glb'
  return base.replace(/\.vrm$/i, '.glb')
}

/** The loaded mesh faces away until this yaw is applied. */
export const PICO_POP_OUT_YAW_DEGREES = 180

/** Level with the viewport floor. A 1 cm drop clipped the feet. */
export const PICO_POP_OUT_DROP_PX = 0

/** Distance toward the viewer. Twice the previous 216 px placement. */
export const PICO_POP_OUT_FORWARD_PX = 432

export const PICO_POP_OUT_BRIGHTNESS = 1

/** Light slider 0–2 → color-texture strength on the shared-space model (slider 1 → 0.5). */
export function picoPopOutEmissiveGain(lightUi = 1) {
  const ui = Math.min(2, Math.max(0, Number(lightUi) || 0))
  return 0.5 * ui
}

/**
 * Box for the pop-out, feet on the bottom of the 3D viewport (the floor of the view).
 * @param {{left:number,top:number,width:number,height:number,bottom?:number}|null} rect
 */
/**
 * True when a controller button is held. Pico also starts a drag when the
 * headset walks into the model; that drag has no controller button, so it is ignored.
 * When no gamepad is visible, spatial gestures stay allowed.
 * @param {Array<{connected?: boolean, buttons?: Array<{pressed?: boolean, value?: number}|null>}|null>|null|undefined} gamepads
 */
export function picoPopOutControllerGesture(gamepads) {
  let present = false
  let held = false
  const list = Array.from(gamepads || [])
  for (const pad of list) {
    if (!pad || pad.connected === false) continue
    present = true
    for (const button of pad.buttons || []) {
      if (button && (button.pressed || Number(button.value) > 0.4)) held = true
    }
  }
  if (!present) return true
  return held
}

/**
 * 2D viewer: primary drag orbits, grip pans.
 * Grip is button 1. Any other controller drag orbits.
 * @param {Array<{connected?: boolean, buttons?: Array<{pressed?: boolean, value?: number}|null>}|null>|null|undefined} gamepads
 * @returns {'orbit'|'pan'|null}
 */
export function picoPopOutNavMode(gamepads) {
  const list = Array.from(gamepads || [])
  let grip = false
  for (const pad of list) {
    if (!pad || pad.connected === false) continue
    const squeeze = (pad.buttons || [])[1]
    if (squeeze && (squeeze.pressed || Number(squeeze.value) > 0.4)) grip = true
  }
  if (grip) return 'pan'
  return 'orbit'
}

/**
 * Same angles as OrbitControls left-drag: rotateLeft/rotateUp use 2π * pixels / viewport height.
 * @param {{x?:number,y?:number}|null|undefined} translation
 * @param {number} viewportHeight
 */
export function picoPopOutOrbitAngles(translation, viewportHeight = 720) {
  const height = viewportHeight > 1 ? viewportHeight : 720
  const dx = Number(translation?.x) || 0
  const dy = Number(translation?.y) || 0
  return {
    yawDeg: -(360 * dx) / height,
    pitchDeg: -(360 * dy) / height,
  }
}

/**
 * Orbit the model the way the 2D viewer orbits the camera.
 * @param {DOMMatrix} start
 * @param {{x?:number,y?:number}|null|undefined} translation
 * @param {number} viewportHeight
 */
export function picoPopOutOrbitMatrix(start, translation, viewportHeight = 720) {
  const { yawDeg, pitchDeg } = picoPopOutOrbitAngles(translation, viewportHeight)
  const spin = new DOMMatrix()
  spin.rotateSelf(pitchDeg, yawDeg, 0)
  return spin.multiply(start)
}

/**
 * Zoom like the 2D viewer wheel: larger magnification brings the model toward the viewer.
 * @param {DOMMatrix} start
 * @param {number} magnification
 */
export function picoPopOutDollyMatrix(start, magnification) {
  const mag = Number(magnification)
  const factor = Number.isFinite(mag) && mag > 0 ? mag : 1
  const deltaZ = (factor - 1) * 280
  return new DOMMatrix().translate(0, 0, deltaZ).multiply(start)
}

/** Facing the window. Pico's orbit mode is not available, so gestures start from this. */
export function picoPopOutSeatMatrix() {
  const matrix = new DOMMatrix()
  matrix.rotateSelf(0, PICO_POP_OUT_YAW_DEGREES, 0)
  return matrix
}

/**
 * Move the model in the room. translation3D is the offset since the gesture began.
 * @param {DOMMatrix} start
 * @param {{x?:number,y?:number,z?:number}|null|undefined} translation
 */
export function picoPopOutDragMatrix(start, translation) {
  const shift = new DOMMatrix().translate(
    Number(translation?.x) || 0,
    Number(translation?.y) || 0,
    Number(translation?.z) || 0,
  )
  return shift.multiply(start)
}

function matrixFromQuaternion(quaternion) {
  const x = Number(quaternion?.x) || 0
  const y = Number(quaternion?.y) || 0
  const z = Number(quaternion?.z) || 0
  const w = Number.isFinite(Number(quaternion?.w)) ? Number(quaternion.w) : 1
  const matrix = new DOMMatrix()
  matrix.m11 = 1 - 2 * (y * y + z * z)
  matrix.m12 = 2 * (x * y + z * w)
  matrix.m13 = 2 * (x * z - y * w)
  matrix.m21 = 2 * (x * y - z * w)
  matrix.m22 = 1 - 2 * (x * x + z * z)
  matrix.m23 = 2 * (y * z + x * w)
  matrix.m31 = 2 * (x * z + y * w)
  matrix.m32 = 2 * (y * z - x * w)
  matrix.m33 = 1 - 2 * (x * x + y * y)
  return matrix
}

/**
 * Turn the model. The quaternion is the turn since the gesture began.
 * @param {DOMMatrix} start
 * @param {{x?:number,y?:number,z?:number,w?:number}|null|undefined} quaternion
 */
export function picoPopOutRotateMatrix(start, quaternion) {
  return matrixFromQuaternion(quaternion).multiply(start)
}

/**
 * Pinch-scale in the model's own space. magnification is relative to the gesture start.
 * @param {DOMMatrix} start
 * @param {number} magnification
 */
export function picoPopOutMagnifyMatrix(start, magnification) {
  const scale = Number(magnification)
  const factor = Number.isFinite(scale) && scale > 0 ? scale : 1
  return DOMMatrix.fromMatrix(start).scale(factor, factor, factor)
}

export function picoPopOutFloorBox(rect, innerWidth, innerHeight, dropPx = PICO_POP_OUT_DROP_PX) {
  const view =
    rect && rect.width > 80 && rect.height > 80
      ? rect
      : { left: 0, top: 0, width: innerWidth, height: innerHeight }
  const bottom = Number.isFinite(view.bottom) ? view.bottom : view.top + view.height
  const width = Math.round(view.width * 0.64)
  const height = Math.round(view.height * 1.05)
  const feet = bottom + dropPx
  return {
    left: Math.round(view.left + (view.width - width) / 2),
    top: Math.round(feet - height),
    width,
    height,
  }
}
