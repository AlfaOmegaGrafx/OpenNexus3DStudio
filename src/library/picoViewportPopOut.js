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

/** The loaded mesh faces away until this yaw is applied. Orbit azimuth is added on top. */
export const PICO_POP_OUT_YAW_DEGREES = 180

/**
 * Three.js polar angle is measured from +Y (OrbitControls.getPolarAngle / Spherical.phi).
 * The angle above the horizon is π/2 − polar. That is the 2D view's forward-back tilt.
 * @param {number} polarRadians
 */
export function picoPopOutPitchFromPolar(polarRadians) {
  const polar = Number(polarRadians)
  if (!Number.isFinite(polar)) return 0
  return ((Math.PI / 2) - polar) * (180 / Math.PI)
}

/**
 * Azimuth is OrbitControls.getAzimuthalAngle, radians from +Z toward +X.
 * 180 faces the mesh at the user when the camera sits on +Z.
 * @param {number} azimuthRadians
 */
export function picoPopOutYawFromAzimuth(azimuthRadians) {
  const azimuth = Number(azimuthRadians)
  if (!Number.isFinite(azimuth)) return PICO_POP_OUT_YAW_DEGREES
  return PICO_POP_OUT_YAW_DEGREES - (azimuth * 180) / Math.PI
}

/** Level with the viewport floor. A 1 cm drop clipped the feet. */
export const PICO_POP_OUT_DROP_PX = 0

/** Distance toward the viewer. Twice the previous 216 px placement. */
export const PICO_POP_OUT_FORWARD_PX = 432

export const PICO_POP_OUT_BRIGHTNESS = 1

/** Default desktop camera (0, 2.5, 2.5) looking at (0, 1, 0). */
export const PICO_VIEW_REST = {
  azimuth: 0,
  polar: Math.acos(1.5 / Math.hypot(1.5, 2.5)),
  distance: Math.hypot(1.5, 2.5),
  panX: 0,
  panY: 1,
  panZ: 0,
}

/** How far a 1 m viewer pan/zoom moves the shared-space model, in CSS px. */
export const PICO_VIEW_PX_PER_METER = 280

/**
 * Pose that matches the 2D orbit camera. Shared-space edits do not use this in reverse.
 * @param {{azimuth?:number,polar?:number,distance?:number,panX?:number,panY?:number}|null} view
 * @param {typeof PICO_VIEW_REST} [rest]
 */
export function picoPopOutMatrixFromViewer(view, rest = PICO_VIEW_REST) {
  const azimuth = Number(view?.azimuth)
  const polar = Number(view?.polar)
  const distance = Number(view?.distance)
  const yaw = picoPopOutYawFromAzimuth(Number.isFinite(azimuth) ? azimuth : rest.azimuth)
  const pitch = picoPopOutPitchFromPolar(Number.isFinite(polar) ? polar : rest.polar)
  const matrix = new DOMMatrix()
  matrix.rotateSelf(pitch, yaw, 0)
  const dx = -((Number(view?.panX) || 0) - rest.panX) * PICO_VIEW_PX_PER_METER
  const dy = ((Number(view?.panY) || 0) - rest.panY) * PICO_VIEW_PX_PER_METER
  const dz = (rest.distance - (Number.isFinite(distance) ? distance : rest.distance)) * PICO_VIEW_PX_PER_METER
  return new DOMMatrix().translate(dx, dy, dz).multiply(matrix)
}

/** Reset camera is (0, 2.5, 2.5) looking at the origin, not the load-time look point. */
export function picoPopOutIsCameraReset(view) {
  if (!view) return false
  const panX = Number(view.panX) || 0
  const panY = Number(view.panY) || 0
  const panZ = Number(view.panZ) || 0
  const distance = Number(view.distance)
  const polar = Number(view.polar)
  const azimuth = Number(view.azimuth)
  if (![distance, polar, azimuth].every(Number.isFinite)) return false
  return Math.abs(panX) < 0.05
    && Math.abs(panY) < 0.05
    && Math.abs(panZ) < 0.05
    && Math.abs(distance - Math.hypot(2.5, 2.5)) < 0.08
    && Math.abs(polar - Math.PI / 4) < 0.08
    && Math.abs(azimuth) < 0.08
}

const STICK_DEAD = 0.18
const TRIGGER_ON = 0.45
/** One meter of controller motion, in the shared-space model's CSS pixels. */
export const PICO_HAND_PX_PER_METER = 800

function triggerDown(pad) {
  const button = pad?.buttons?.[0]
  return !!(button?.pressed || Number(button?.value) > TRIGGER_ON)
}

function gripDown(pad) {
  const button = pad?.buttons?.[1]
  return !!(button?.pressed || Number(button?.value) > TRIGGER_ON)
}

/**
 * @param {{hand?:string,id?:string}|null|undefined} pad
 * @param {number} index
 * @param {number} padCount
 * @returns {'left'|'right'|'unknown'}
 */
export function picoPopOutControllerHand(pad, index, padCount) {
  const hand = String(pad?.hand || '').toLowerCase()
  if (hand === 'left' || hand === 'right') return hand
  const id = String(pad?.id || '').toLowerCase()
  if (id.includes('left')) return 'left'
  if (id.includes('right')) return 'right'
  const slot = Number.isInteger(pad?.index) ? pad.index : index
  if (padCount >= 1) return slot % 2 === 0 ? 'right' : 'left'
  return 'unknown'
}

/**
 * Physical controller position in meters, when the page exposes it.
 * @param {{pose?:{hasPosition?:boolean,position?:ArrayLike<number>}}|null} pad
 */
export function picoPopOutHandPosition(pad) {
  const pose = pad?.pose
  const position = pose?.position
  if (!position || position.length < 3) return null
  if (pose.hasPosition === false) return null
  const x = Number(position[0])
  const y = Number(position[1])
  const z = Number(position[2])
  if (![x, y, z].every(Number.isFinite)) return null
  return { x, y, z }
}

/**
 * Left trigger pans, right trigger rotates, both triggers zoom.
 * No connected pads means a plain drag still rotates.
 * @returns {'pan'|'orbit'|'dolly'|null}
 */
export function picoPopOutTriggerMode(gamepads) {
  const list = Array.from(gamepads || []).filter((pad) => pad && pad.connected !== false)
  if (list.length === 0) return 'orbit'
  let left = false
  let right = false
  let unknown = false
  list.forEach((pad, index) => {
    if (!triggerDown(pad)) return
    const hand = picoPopOutControllerHand(pad, index, list.length)
    if (hand === 'left') left = true
    else if (hand === 'right') right = true
    else unknown = true
  })
  if (left && right) return 'dolly'
  if (left) return 'pan'
  if (right) return 'orbit'
  if (unknown) return 'orbit'
  if (list.some(gripDown)) return 'pan'
  return null
}

/**
 * Zoom factor from one sample of controller motion.
 * Up or toward the user zooms in.
 */
export function picoPopOutZoomFromMove(dx, dy, dz) {
  const dist = Math.hypot(Number(dx) || 0, Number(dy) || 0, Number(dz) || 0)
  if (dist < 0.0008) return 1
  const toward = (Number(dy) || 0) - (Number(dz) || 0)
  const sign = toward === 0 ? 1 : Math.sign(toward)
  return 1 + sign * Math.min(dist, 0.4) * 2.5
}

function stickAxis(value) {
  const n = Number(value) || 0
  return Math.abs(n) < STICK_DEAD ? 0 : n
}

/**
 * Alternative when the triggers are not held: left stick pans, right stick orbits or zooms, grip pans.
 * @param {Array<{connected?:boolean,axes?:number[],buttons?:Array<{pressed?:boolean,value?:number}>}>|null} gamepads
 * @returns {{mode:'pan'|'orbit'|'dolly',x:number,y:number}|null}
 */
export function picoPopOutStickCommand(gamepads) {
  const list = Array.from(gamepads || []).filter((pad) => pad && pad.connected !== false)
  const found = []
  list.forEach((pad, index) => {
    const axes = pad.axes || []
    const hand = picoPopOutControllerHand(pad, index, list.length)
    const grip = gripDown(pad)
    const pairs = axes.length > 3
      ? [
          { hand: 'left', x: stickAxis(axes[0]), y: stickAxis(axes[1]) },
          { hand: 'right', x: stickAxis(axes[2]), y: stickAxis(axes[3]) },
        ]
      : [{ hand, x: stickAxis(axes[0]), y: stickAxis(axes[1]) }]
    pairs.forEach((pair) => {
      if (pair.x === 0 && pair.y === 0) return
      if (grip || pair.hand === 'left') found.push({ mode: 'pan', x: pair.x, y: pair.y, rank: grip ? 3 : 2 })
      else found.push({ mode: 'orbit', x: pair.x, y: pair.y, rank: 1 })
    })
  })
  found.sort((a, b) => b.rank - a.rank)
  return found[0] || null
}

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
  matrix.rotateSelf(
    picoPopOutPitchFromPolar(PICO_VIEW_REST.polar),
    picoPopOutYawFromAzimuth(PICO_VIEW_REST.azimuth),
    0,
  )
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
