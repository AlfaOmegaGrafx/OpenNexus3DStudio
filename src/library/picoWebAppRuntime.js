/**
 * PICO OS 6 Web Runtime detection (public UA / display-mode facts).
 * Feature-detect first; UA strings are fallbacks from PICO Web docs.
 *
 * Runtimes: PICO Browser (tabs) vs Web App Runtime (standalone / WebSpatial)
 * vs WebView (embedded). WebSpatial APIs only exist in Web App Runtime.
 */

export const PICO_LAB_PATH_PREFIXES = [
  '/studio',
  '/xr',
  '/companion',
  '/spacetime-xr',
]

/**
 * WebSpatial Start Scene / lab volume — main viewport pops into Shared Space
 * (real-world passthrough around a depth-bearing container). Start Scene can
 * only be set via the Web App Manifest (`xr_main_scene`); named lab windows
 * use `initScene` + matching `window.open(..., name)`.
 *
 * @see https://webspatial.dev/docs/concepts/spatial-scenes
 */
export const OPENNEXUS_WEBSPATIAL_VOLUME_SIZE = Object.freeze({
  width: '1.4m',
  height: '1.0m',
  depth: '0.8m',
})

export const OPENNEXUS_WEBSPATIAL_WINDOW_SIZE = Object.freeze({
  width: '1.2m',
  height: '0.9m',
})

/** Manifest fragment for `xr_main_scene` (volume Start Scene). */
export function buildOpenNexusXrMainSceneConfig() {
  return {
    type: 'volume',
    default_size: { ...OPENNEXUS_WEBSPATIAL_VOLUME_SIZE },
    baseplateVisibility: 'hidden',
    worldScaling: 'automatic',
    worldAlignment: 'gravityAligned',
  }
}

/** Stable `window.open` target name for a lab path (must match `initScene`). */
export function picoSpatialWindowName(pathname) {
  const path = String(pathname || '').split('?')[0]
  if (path === '/spacetime-xr' || path.startsWith('/spacetime-xr/')) return 'spacetime-xr'
  if (path === '/studio' || path.startsWith('/studio/')) return 'clothing-studio'
  if (path === '/companion' || path.startsWith('/companion/')) return 'companion'
  if (path === '/xr' || path.startsWith('/xr/')) return 'xr-lab'
  if (path === '/' || path === '') return 'opennexus-main'
  return 'opennexus-lab'
}

/** Labs that should open as depth volumes (viewport / immersive), not flat GUI windows. */
export function picoLabSceneType(pathname) {
  const path = String(pathname || '').split('?')[0]
  if (path === '/spacetime-xr' || path.startsWith('/spacetime-xr/')) return 'volume'
  if (path === '/xr' || path.startsWith('/xr/')) return 'volume'
  return 'window'
}

export function readUserAgent(ua) {
  return String(ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '') ?? '')
}

export function detectPicoWebRuntime(options = {}) {
  const ua = readUserAgent(options.userAgent)
  const matchMedia =
    options.matchMedia ||
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? (query) => window.matchMedia(query)
      : () => ({ matches: false }))

  const standalone =
    Boolean(options.standalone) ||
    matchMedia('(display-mode: standalone)').matches ||
    matchMedia('(display-mode: minimal-ui)').matches

  const isPicoWebApp = /PicoWebApp\//i.test(ua)
  const isPicoBrowser = /PicoBrowser\//i.test(ua) && !isPicoWebApp
  const isWebView = /([; ]wv[); ]|; wv\))/i.test(ua) || /\)\s+wv\s/i.test(ua)
  const hasWebSpatialUa = /WebSpatial\//i.test(ua)
  const isXrUa = /(^|[; ])VR( |;|\))/.test(ua) || /Mobile VR/i.test(ua)

  let webRuntime = 'desktop'
  if (isPicoWebApp || (standalone && hasWebSpatialUa)) webRuntime = 'webapp'
  else if (isPicoBrowser) webRuntime = 'browser'
  else if (isWebView) webRuntime = 'webview'
  else if (standalone) webRuntime = 'pwa'

  return {
    ua,
    isPicoWebApp,
    isPicoBrowser,
    isWebView,
    hasWebSpatialUa,
    isXrUa,
    displayModeStandalone: standalone,
    webRuntime,
    /** True when lab links should open as extra spatial windows (not SPA in-tab). */
    useSpatialLabWindows: webRuntime === 'webapp' || (webRuntime === 'pwa' && standalone),
  }
}

export function isPicoLabPath(pathname) {
  const path = String(pathname || '').split('?')[0]
  return PICO_LAB_PATH_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  )
}

/** Chromium installability needs a SW fetch handler. Desktop Vite HMR must not get one. */
export function shouldRegisterPicoWebAppServiceWorker(runtime) {
  const kind = runtime?.webRuntime
  return kind === 'browser' || kind === 'webapp'
}

/** Pico Web App / Browser do not share desktop localStorage; turn RemoteLog on from UA. */
export function shouldEnablePicoRemoteLog(runtime) {
  const kind = runtime?.webRuntime
  return kind === 'browser' || kind === 'webapp'
}

/** True only in PICO Web App Runtime (Shared Space / WebSpatial) — not PICO Browser tabs. */
export function isPicoWebAppRuntime(runtime) {
  return runtime?.webRuntime === 'webapp' || runtime?.isPicoWebApp === true
}

/**
 * Immersive WebXR (`immersive-vr`) on Web App Runtime leaves Shared Space for
 * `XrHostActivityShell` (dual tray / no clean return to WebAppActivity). Callers should
 * warn in UI/logs; PICO Browser and non-Pico clients are unaffected.
 */
export function shouldWarnPicoWebAppImmersiveVr(runtime) {
  return isPicoWebAppRuntime(runtime)
}

/**
 * Prefer this origin for Install / service worker / Web App start_url on the headset when
 * using `adb reverse tcp:3000 tcp:3000`. Surface Vite is **HTTPS-only** — plain
 * `http://127.0.0.1:3000` closes the connection (blank Web App page / ERR_CONNECTION_REFUSED
 * if reverse is missing). Self-signed `https://192.168.1.32:3000/sw.js` often hits SecurityError
 * until the cert is trusted.
 *
 * HARD: colon before port (`:3000`), never a period (`127.0.0.1.3000`).
 * Run `bash scripts/ensure-pico-webapp-reverse.sh` before Pico Web App sessions.
 */
export function preferredPicoInstallOrigin() {
  return 'https://127.0.0.1:3000'
}

export function registerPicoWebAppServiceWorker(options = {}) {
  const runtime = options.runtime || detectPicoWebRuntime()
  if (!shouldRegisterPicoWebAppServiceWorker(runtime)) return Promise.resolve(null)
  const sw = options.serviceWorker || (typeof navigator !== 'undefined' ? navigator.serviceWorker : null)
  if (!sw?.register) return Promise.resolve(null)
  return sw.register(options.scriptUrl || '/sw.js').catch((err) => {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[pico-webapp] service worker', err)
    }
    return null
  })
}

export function shouldOpenLabInNewWindow(href, runtime, currentPathname) {
  if (!runtime?.useSpatialLabWindows) return false
  if (typeof href !== 'string' || href.length === 0) return false
  let url
  try {
    url = new URL(href, 'https://opennexus.local')
  } catch {
    return false
  }
  if (!isPicoLabPath(url.pathname) && url.pathname !== '/') return false
  const here = String(currentPathname || '').split('?')[0]
  if (url.pathname === here || (url.pathname === '/' && (here === '/' || here === ''))) {
    return false
  }
  return true
}
