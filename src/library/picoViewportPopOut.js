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

export const PICO_POP_OUT_BRIGHTNESS = 3.4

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
