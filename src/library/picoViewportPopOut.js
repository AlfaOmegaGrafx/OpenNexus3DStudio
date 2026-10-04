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
 * Same sign at front, back, top, and bottom so shared-space orbit matches the 2D view.
 * @param {number} azimuthRadians
 * @param {number} [_polarRadians] kept for call-site compat; spin no longer depends on polar
 */
export function picoPopOutOrbitYawFromAzimuth(azimuthRadians, _polarRadians = Math.PI / 2) {
  const azimuth = Number(azimuthRadians)
  if (!Number.isFinite(azimuth)) return PICO_POP_OUT_YAW_DEGREES
  return PICO_POP_OUT_YAW_DEGREES + (azimuth * 180) / Math.PI
}

/** Same as {@link picoPopOutOrbitYawFromAzimuth}. */
export function picoPopOutYawFromAzimuth(azimuthRadians) {
  return picoPopOutOrbitYawFromAzimuth(azimuthRadians)
}

/** Level with the viewport floor. A 1 cm drop clipped the feet. */
export const PICO_POP_OUT_DROP_PX = 0

/** Width and height of the shared model against the 2D viewport. Feet stay on the floor. */
export const PICO_POP_OUT_WIDTH_SCALE = 0.64
export const PICO_POP_OUT_HEIGHT_SCALE = 1.05

/** Distance toward the viewer, in CSS px. */
export const PICO_POP_OUT_FORWARD_PX = 360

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
 * Project a world-space orbit pan onto the 2D camera's screen axes.
 * Top/bottom views put pan in XZ; upright views use world Y for screen up.
 * @param {{azimuth?:number,polar?:number,panX?:number,panY?:number,panZ?:number}|null} view
 * @param {typeof PICO_VIEW_REST} [rest]
 * @returns {{alongRight:number,alongUp:number}}
 */
export function picoPopOutScreenPanFromViewer(view, rest = PICO_VIEW_REST) {
  const az = Number.isFinite(Number(view?.azimuth)) ? Number(view.azimuth) : rest.azimuth
  const polar = Number.isFinite(Number(view?.polar)) ? Number(view.polar) : rest.polar
  const px = (Number(view?.panX) || 0) - rest.panX
  const py = (Number(view?.panY) || 0) - rest.panY
  const pz = (Number(view?.panZ) || 0) - (Number(rest.panZ) || 0)
  const sinA = Math.sin(az)
  const cosA = Math.cos(az)
  const sinP = Math.sin(polar)
  const cosP = Math.cos(polar)
  // Y-up orbit camera right (stable at the poles via azimuth).
  const rx = cosA
  const ry = 0
  const rz = -sinA
  // Camera up = offset_hat × right (length 1 for all polar angles).
  const ux = -cosP * sinA
  const uy = sinP
  const uz = -cosP * cosA
  return {
    alongRight: px * rx + py * ry + pz * rz,
    alongUp: px * ux + py * uy + pz * uz,
  }
}

/**
 * Orbit rotation as Ry(yaw) × Rx(pitch). Built from matrix entries so top/bottom
 * view (pitch ±90°) still spins with azimuth — DOMMatrix.rotateSelf gimbal-locks there.
 * @param {number} pitchDegrees
 * @param {number} yawDegrees
 */
export function picoPopOutRotationMatrixFromDegrees(pitchDegrees, yawDegrees) {
  const pitch = (Number(pitchDegrees) || 0) * (Math.PI / 180)
  const yaw = (Number(yawDegrees) || 0) * (Math.PI / 180)
  const cx = Math.cos(pitch)
  const sx = Math.sin(pitch)
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const matrix = new DOMMatrix()
  // Column-major DOMMatrix for R = Ry(yaw) * Rx(pitch)
  matrix.m11 = cy
  matrix.m12 = sy * sx
  matrix.m13 = sy * cx
  matrix.m14 = 0
  matrix.m21 = 0
  matrix.m22 = cx
  matrix.m23 = -sx
  matrix.m24 = 0
  matrix.m31 = -sy
  matrix.m32 = cy * sx
  matrix.m33 = cy * cx
  matrix.m34 = 0
  matrix.m41 = 0
  matrix.m42 = 0
  matrix.m43 = 0
  matrix.m44 = 1
  return matrix
}

/**
 * @param {number} azimuthRadians
 * @param {number} polarRadians
 */
export function picoPopOutRotationMatrix(azimuthRadians, polarRadians) {
  const polar = Number(polarRadians)
  const pol = Number.isFinite(polar) ? polar : Math.PI / 2
  return picoPopOutRotationMatrixFromDegrees(
    picoPopOutPitchFromPolar(pol),
    picoPopOutOrbitYawFromAzimuth(azimuthRadians, pol),
  )
}

/**
 * Pose that matches the 2D orbit camera. Shared-space edits do not use this in reverse.
 * @param {{azimuth?:number,polar?:number,distance?:number,panX?:number,panY?:number,panZ?:number}|null} view
 * @param {typeof PICO_VIEW_REST} [rest]
 */
export function picoPopOutMatrixFromViewer(view, rest = PICO_VIEW_REST) {
  const azimuth = Number(view?.azimuth)
  const polar = Number(view?.polar)
  const distance = Number(view?.distance)
  const az = Number.isFinite(azimuth) ? azimuth : rest.azimuth
  const pol = Number.isFinite(polar) ? polar : rest.polar
  const matrix = picoPopOutRotationMatrixFromDegrees(
    picoPopOutPitchFromPolar(Number.isFinite(polar) ? polar : rest.polar),
    picoPopOutOrbitYawFromAzimuth(
      Number.isFinite(azimuth) ? azimuth : rest.azimuth,
      Number.isFinite(polar) ? polar : rest.polar,
    ),
  )
  // Keep verify-script upright yaw call shape.
  void picoPopOutYawFromAzimuth(Number.isFinite(azimuth) ? azimuth : rest.azimuth)
  const { alongRight, alongUp } = picoPopOutScreenPanFromViewer(
    { ...view, azimuth: az, polar: pol },
    rest,
  )
  // Negate screen-right so left on the 2D screen stays left when facing away.
  const dx = -alongRight * PICO_VIEW_PX_PER_METER
  const dy = alongUp * PICO_VIEW_PX_PER_METER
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

/** Light slider 0–2 → color-texture strength on the shared-space model (slider 1 → 0.5). */
export function picoPopOutEmissiveGain(lightUi = 1) {
  const ui = Math.min(2, Math.max(0, Number(lightUi) || 0))
  return 0.5 * ui
}

/** Facing that matches the normal 2D camera. */
export function picoPopOutSeatMatrix() {
  return picoPopOutRotationMatrix(PICO_VIEW_REST.azimuth, PICO_VIEW_REST.polar)
}

/**
 * Box for the pop-out, feet on the bottom of the 3D viewport (the floor of the view).
 * @param {{left:number,top:number,width:number,height:number,bottom?:number}|null} rect
 */
export function picoPopOutFloorBox(rect, innerWidth, innerHeight, dropPx = PICO_POP_OUT_DROP_PX) {
  const view =
    rect && rect.width > 80 && rect.height > 80
      ? rect
      : { left: 0, top: 0, width: innerWidth, height: innerHeight }
  const bottom = Number.isFinite(view.bottom) ? view.bottom : view.top + view.height
  const width = Math.round(view.width * PICO_POP_OUT_WIDTH_SCALE)
  const height = Math.round(view.height * PICO_POP_OUT_HEIGHT_SCALE)
  const feet = bottom + dropPx
  return {
    left: Math.round(view.left + (view.width - width) / 2),
    top: Math.round(feet - height),
    width,
    height,
  }
}
