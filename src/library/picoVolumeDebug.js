/**
 * Pico Web App Start Scene volume debug helpers.
 *
 * Volume Start Scene puts the HTML page on the back face of a depth box.
 * Flat UI is expected until content is spatialized. Pico capability matrix
 * marks `xrInnerDepth` / `xrOuterDepth` N — so CSS `--xr-depth` elevation is
 * unreliable; use Reality / BoxEntity for a visible depth cue instead.
 *
 * Enable (opt-in): `?picoVolumeDebug=1` or localStorage `opennexus.picoVolumeDebug=1`
 * Disable: default OFF (baseplate/cube hide so Start Scene keeps normal face size cues)
 */

import { WebSpatialRuntime, enableDebugTool } from '@webspatial/react-sdk'

export const PICO_VOLUME_DEBUG_STORAGE_KEY = 'opennexus.picoVolumeDebug'

/** Capability names we log on SpatialBoot ready (RemoteLog / headset DevTools). */
export const PICO_VOLUME_DEBUG_CAP_KEYS = Object.freeze([
  'VolumeScene',
  'WindowScene',
  'Reality',
  'BoxEntity',
  'SceneGraph',
  'UnlitMaterial',
  'AttachmentEntity',
  '-xr-depth',
  '-xr-back',
  'xrInnerDepth',
  'xrOuterDepth',
  'xrClientDepth',
  'xrOffsetBack',
  'initScene',
  'convertCoordinate',
])

/**
 * @param {{ search?: string, storage?: Storage | null, runtime?: object }} [options]
 */
export function isPicoVolumeDebugEnabled(options = {}) {
  const search =
    options.search ??
    (typeof window !== 'undefined' ? window.location?.search || '' : '')
  let params
  try {
    params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  } catch {
    params = new URLSearchParams()
  }
  const q = params.get('picoVolumeDebug')
  if (q === '0' || q === 'false' || q === 'off') return false
  if (q === '1' || q === 'true' || q === 'on') return true

  const storage =
    options.storage !== undefined
      ? options.storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null
  if (storage) {
    try {
      const stored = storage.getItem(PICO_VOLUME_DEBUG_STORAGE_KEY)
      if (stored === '0' || stored === 'false' || stored === 'off') return false
      if (stored === '1' || stored === 'true' || stored === 'on') return true
    } catch {
      /* ignore */
    }
  }

  // Default OFF — depth probe was confirmation-only; leave Start Scene clean.
  return false
}

/**
 * @param {{ supports?: (name: string) => boolean, ua?: string }} [options]
 */
export function probeWebSpatialVolumeCapabilities(options = {}) {
  const supportsFn =
    options.supports ||
    ((name) => {
      try {
        return Boolean(WebSpatialRuntime?.supports?.(name))
      } catch {
        return false
      }
    })
  const ua =
    options.ua ??
    (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '')
  const picoMatch = ua.match(/PicoWebApp\/([\d.]+)/i)
  const caps = {}
  for (const key of PICO_VOLUME_DEBUG_CAP_KEYS) {
    caps[key] = Boolean(supportsFn(key))
  }
  return {
    picoWebAppVersion: picoMatch ? picoMatch[1] : null,
    caps,
    note:
      caps.xrInnerDepth === false || caps.xrOuterDepth === false
        ? 'Pico: window depth readbacks N — prefer Reality/BoxEntity over --xr-depth'
        : null,
  }
}

/**
 * Show / hide the volume baseplate (floor plate) for depth debugging.
 * @param {boolean} visible
 */
export async function applyVolumeDebugBaseplate(visible) {
  try {
    const spatial = await import('@webspatial/react-sdk/spatial')
    const session = spatial.getSession?.()
    if (!session?.getSpatialScene) {
      return { ok: false, reason: 'no-session' }
    }
    await session.getSpatialScene().updateSpatialProperties({
      baseplateVisibility: visible ? 'visible' : 'hidden',
    })
    return { ok: true, baseplateVisibility: visible ? 'visible' : 'hidden' }
  } catch (error) {
    return { ok: false, reason: error?.message || String(error) }
  }
}

/**
 * Run after SpatialBoot onReady: enable SDK inspect helpers, log caps, show baseplate.
 * @param {{ log?: (...args: any[]) => void, applyBaseplate?: boolean }} [options]
 */
export async function runPicoVolumeDebugOnSpatialReady(options = {}) {
  if (!isPicoVolumeDebugEnabled()) {
    return { skipped: true, reason: 'debug-disabled' }
  }

  const log =
    options.log ||
    ((...args) => {
      if (typeof console !== 'undefined' && console.info) console.info(...args)
    })

  try {
    enableDebugTool()
  } catch {
    /* optional */
  }

  const probe = probeWebSpatialVolumeCapabilities()
  log('[pico-webapp] volume-debug caps', probe)

  let baseplate = { skipped: true }
  if (options.applyBaseplate !== false) {
    baseplate = await applyVolumeDebugBaseplate(true)
    log('[pico-webapp] volume-debug baseplate', baseplate)
  }

  return { skipped: false, probe, baseplate }
}
