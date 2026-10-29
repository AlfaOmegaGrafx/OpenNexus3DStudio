/**
 * Shared Space (Pico Web App native Model) bus.
 * Main OpenNexus viewport, Space-Time XR, Clothing Studio cards, and Companion
 * publish here; PicoViewportPopOut consumes the same events.
 */

export const PICO_SHARED_SPACE_MODEL_EVENT = 'opennexus-viewport-model-source'
export const PICO_SHARED_SPACE_ORBIT_EVENT = 'opennexus-viewport-orbit'
export const PICO_SHARED_SPACE_CLEAR_EVENT = 'opennexus-shared-space-clear'

/** @type {string|null} */
let orbitOwnerKey = null

export function claimPicoSharedSpaceOrbit(key) {
  const id = String(key || '').trim()
  if (!id) return null
  orbitOwnerKey = id
  return orbitOwnerKey
}

export function releasePicoSharedSpaceOrbit(key) {
  if (orbitOwnerKey && orbitOwnerKey === String(key || '')) orbitOwnerKey = null
}

export function picoSharedSpaceOrbitOwner() {
  return orbitOwnerKey
}

export function isPicoSharedSpaceOrbitOwner(key) {
  return Boolean(orbitOwnerKey && orbitOwnerKey === String(key || ''))
}

/**
 * @param {Element|null|undefined} el
 * @returns {{left:number,top:number,width:number,height:number,bottom:number}|null}
 */
export function rectFromElement(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return null
  const r = el.getBoundingClientRect()
  if (!(r.width > 40 && r.height > 40)) return null
  return {
    left: r.left,
    top: r.top,
    width: r.width,
    height: r.height,
    bottom: r.bottom,
  }
}

/** Clothing Studio keep-alive host — Shared Space activates only on card interact. */
export function isPicoSharedSpaceStudioHost(el) {
  return Boolean(el?.closest?.('.studio-route-keepalive'))
}

/** True when a URL can be fetched and baked for Shared Space (ext or job download). */
export function isPicoSharedSpaceFetchUrl(url) {
  const raw = String(url || '').trim()
  if (!raw) return false
  if (raw.startsWith('blob:')) return true
  if (/\/jobs\/[0-9a-f-]{36}\/download/i.test(raw)) return true
  const path = raw.split('?')[0]
  const ext = path.split('.').pop()?.toLowerCase()
  return ext === 'glb' || ext === 'gltf' || ext === 'vrm'
}

/**
 * @param {{
 *   url?: string,
 *   file?: File,
 *   jobId?: string,
 *   motion?: boolean,
 *   anchor?: string,
 *   anchorRect?: {left:number,top:number,width:number,height:number,bottom?:number}|null,
 *   source?: string,
 *   orbitKey?: string,
 * }} detail
 */
export function publishPicoSharedSpaceModel(detail) {
  if (typeof window === 'undefined') return
  const payload = detail && typeof detail === 'object' ? { ...detail } : null
  if (!payload) return
  if (payload.orbitKey) claimPicoSharedSpaceOrbit(payload.orbitKey)
  window.dispatchEvent(new CustomEvent(PICO_SHARED_SPACE_MODEL_EVENT, { detail: payload }))
}

/**
 * @param {{
 *   azimuth?: number,
 *   polar?: number,
 *   distance?: number,
 *   panX?: number,
 *   panY?: number,
 *   panZ?: number,
 * }|null} view
 * @param {string} [orbitKey] when set, only the claimed owner may publish
 */
export function publishPicoSharedSpaceOrbit(view, orbitKey) {
  if (typeof window === 'undefined' || !view) return
  if (orbitKey && !isPicoSharedSpaceOrbitOwner(orbitKey)) return
  window.dispatchEvent(new CustomEvent(PICO_SHARED_SPACE_ORBIT_EVENT, { detail: view }))
}

/** Hide the Shared Space model (e.g. leave a lab). */
export function clearPicoSharedSpace() {
  if (typeof window === 'undefined') return
  orbitOwnerKey = null
  window.dispatchEvent(new CustomEvent(PICO_SHARED_SPACE_CLEAR_EVENT))
}

/**
 * Orbit snapshot from Three.js OrbitControls + camera.
 * @param {import('three').PerspectiveCamera} camera
 * @param {{getAzimuthalAngle:()=>number,getPolarAngle:()=>number,target:{x:number,y:number,z:number}}} controls
 */
export function picoSharedSpaceOrbitFromControls(camera, controls) {
  if (!camera || !controls) return null
  const tx = Number(controls.target?.x) || 0
  const ty = Number(controls.target?.y) || 0
  const tz = Number(controls.target?.z) || 0
  const dx = camera.position.x - tx
  const dy = camera.position.y - ty
  const dz = camera.position.z - tz
  return {
    azimuth: controls.getAzimuthalAngle(),
    polar: controls.getPolarAngle(),
    distance: Math.hypot(dx, dy, dz),
    panX: tx,
    panY: ty,
    panZ: tz,
  }
}
