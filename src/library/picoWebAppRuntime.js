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
 * WebSpatial Start Scene / lab containers. Start Scene type is set only via
 * the Web App Manifest (`xr_main_scene`). Named lab windows use `initScene` +
 * matching `window.open(..., name)`.
 *
 * Start Scene is **window** (same rectangular face as lab siblings). Volume
 * Start Scene kept a depth box that looked square even when CSS size was
 * landscape (RemoteLog 1750×1250 still appeared square in Shared Space).
 *
 * @see https://webspatial.dev/docs/concepts/spatial-scenes
 */
export const OPENNEXUS_WEBSPATIAL_VOLUME_SIZE = Object.freeze({
  width: '1.4m',
  height: '1.0m',
  depth: '0.8m',
})

/**
 * Start Scene / lab face — the original OpenNexus Web App page (16:9 **px**, same
 * language as sibling labs). Never reuse the volume face (1750×1250): it reads as square.
 */
export const OPENNEXUS_WEBSPATIAL_WINDOW_SIZE = Object.freeze({
  width: '1280px',
  height: '720px',
})

/** Min and max are the same, so the Start Scene cannot be resized away from 1280×720. */
export const OPENNEXUS_WEBSPATIAL_WINDOW_RESIZABILITY = Object.freeze({
  minWidth: '1280px',
  minHeight: '720px',
  maxWidth: '1280px',
  maxHeight: '720px',
})

/**
 * Start Scene face size (px, no depth). Without an explicit size this is the
 * canonical origin face — never the live inner size, which can be a stale shell
 * and would be written back into the scene config on every boot.
 */
export function picoStartSceneDefaultSizeFromViewport(options = {}) {
  if (typeof options.width === 'number' && typeof options.height === 'number') {
    return {
      width: `${Math.max(320, Math.round(options.width))}px`,
      height: `${Math.max(240, Math.round(options.height))}px`,
    }
  }
  return { ...OPENNEXUS_WEBSPATIAL_WINDOW_SIZE }
}

/** Manifest fragment for `xr_main_scene` (window Start Scene — matches labs). */
export function buildOpenNexusXrMainSceneConfig() {
  return {
    type: 'window',
    default_size: { ...OPENNEXUS_WEBSPATIAL_WINDOW_SIZE },
    resizability: { ...OPENNEXUS_WEBSPATIAL_WINDOW_RESIZABILITY },
    baseplateVisibility: 'hidden',
    // Do NOT set worldScaling: 'fixed' — SDK only allows automatic|dynamic;
    // invalid values reset to automatic and volume shells stay cube-like.
  }
}

/**
 * After SpatialBoot: re-assert the canonical window creation config and log the
 * live face so RemoteLog shows whether the shell matches the original page size.
 */
export async function applyPicoStartSceneOriginFaceSize(options = {}) {
  if (typeof window === 'undefined') {
    return { ok: false, reason: 'no-window' }
  }
  const runtime = options.runtime || detectPicoWebRuntime()
  if (!isPicoWebAppRuntime(runtime)) {
    return { ok: false, reason: 'not-pico-webapp' }
  }
  const defaultSize = { ...OPENNEXUS_WEBSPATIAL_WINDOW_SIZE }
  const resizability = { ...OPENNEXUS_WEBSPATIAL_WINDOW_RESIZABILITY }
  const liveFace = {
    innerWidth: Number(window.innerWidth) || 0,
    innerHeight: Number(window.innerHeight) || 0,
  }
  const aspect =
    liveFace.innerHeight > 0
      ? Number((liveFace.innerWidth / liveFace.innerHeight).toFixed(3))
      : null
  try {
    const spatial = await import('@webspatial/react-sdk/spatial')
    const session = spatial.getSession?.()
    if (!session?.getSpatialScene) {
      return { ok: false, reason: 'no-session', defaultSize, liveFace, aspect }
    }
    // Force window type + landscape px. Live Start Scene type is install-time on
    // Pico; UpdateSceneConfig still receives type so a volume bake can be nudged.
    // worldScaling must be omitted or automatic|dynamic (never "fixed").
    await session.getSpatialScene().updateSceneCreationConfig({
      type: 'window',
      defaultSize,
      resizability,
      baseplateVisibility: 'hidden',
    })
    if (typeof console !== 'undefined' && console.info) {
      console.info('[pico-webapp] Start Scene face (live + creationConfig)', {
        type: 'window',
        ...defaultSize,
        ...liveFace,
        aspect,
        note: 'window locked at 1280×720',
      })
    }
    return { ok: true, defaultSize, liveFace, aspect }
  } catch (error) {
    return {
      ok: false,
      reason: error?.message || String(error),
      defaultSize,
      liveFace,
      aspect,
    }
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

/** Labs open as flat windows so they share the same depth plane as the origin GUI.
 * (Volume type puts content on a recessed back face — XR Lab looked further back.)
 * Immersive WebXR still works inside a window Spatial Scene. */
export function picoLabSceneType(pathname) {
  void pathname
  return 'window'
}

const LAB_SIBLING_INDEX_KEY = 'opennexus.labSiblingIndex'

/** Next sibling column index (0 = first lab to the right of origin). */
export function nextLabSiblingIndex() {
  if (typeof sessionStorage === 'undefined') return 0
  try {
    const cur = Number(sessionStorage.getItem(LAB_SIBLING_INDEX_KEY) || '0') || 0
    sessionStorage.setItem(LAB_SIBLING_INDEX_KEY, String(cur + 1))
    return cur
  } catch {
    return 0
  }
}

/** Capture opener client size for WebSpatial initScene defaultSize (px). */
export function picoLabWindowDefaultSizeFromOpener() {
  if (typeof window === 'undefined') {
    return { ...OPENNEXUS_WEBSPATIAL_WINDOW_SIZE }
  }
  // Prefer client (content) size — equals Spatial Scene plane size on Pico Web App.
  const width = Math.max(320, Math.round(window.innerWidth || window.outerWidth || 1280))
  const height = Math.max(240, Math.round(window.innerHeight || window.outerHeight || 720))
  return { width: `${width}px`, height: `${height}px` }
}

/**
 * WebSpatial: `initScene` must run **immediately before** `window.open(name)` so
 * defaultSize matches the live opener. Boot-time registration alone is too early
 * (SpatialBoot may not be ready) and freezes a stale size.
 *
 * @param {string} name window.open target / initScene name
 * @param {'window'|'volume'} sceneType
 * @param {{ initScene?: Function, defaultSize?: {width:string,height:string,depth?:string} }} [options]
 */
export function prepareLabSceneForOpen(name, sceneType = 'window', options = {}) {
  if (!name || name === '_blank' || name === '_self') return
  const register = options.initScene
  if (typeof register !== 'function') return
  const size =
    options.defaultSize ||
    (sceneType === 'volume'
      ? { ...OPENNEXUS_WEBSPATIAL_VOLUME_SIZE }
      : picoLabWindowDefaultSizeFromOpener())
  try {
    register(
      name,
      (pre) => {
        const next = { ...(pre || {}) }
        next.defaultSize = { ...size }
        if (sceneType === 'volume') {
          next.worldAlignment = 'gravityAligned'
          next.worldScaling = 'automatic'
        }
        next.baseplateVisibility = 'hidden'
        return next
      },
      { type: sceneType },
    )
  } catch (error) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[pico-webapp] prepareLabSceneForOpen', name, error?.message || error)
    }
  }
}

/**
 * Open a lab URL in a sibling window: same size as the origin page, placed to the
 * right (does not cover the opener).
 *
 * - Desktop / Galaxy Chrome: `width`/`height`/`left`/`top` features + `moveTo`/`resizeTo`.
 * - Pico Web App: size via `initScene` defaultSize (refreshed just before open).
 *   Spatial Engine owns placement — features/moveTo are best-effort only.
 */
export function openLabSiblingWindow(url, name, options = {}) {
  if (typeof window === 'undefined' || typeof window.open !== 'function') return null

  const sceneType = options.sceneType || 'window'
  const targetName = name || '_blank'
  if (typeof options.prepareScene === 'function') {
    options.prepareScene(targetName, sceneType)
  } else if (options.initScene) {
    prepareLabSceneForOpen(targetName, sceneType, {
      initScene: options.initScene,
      defaultSize: options.defaultSize,
    })
  }

  const openFn = options.openWindow || ((u, n, f) => window.open(u, n, f))
  const width = Math.max(
    320,
    Math.round(options.width ?? window.outerWidth ?? window.innerWidth ?? 1280),
  )
  const height = Math.max(
    240,
    Math.round(options.height ?? window.outerHeight ?? window.innerHeight ?? 720),
  )
  const gap = Number.isFinite(options.gap) ? options.gap : 24
  const siblingIx = Number.isFinite(options.siblingIndex)
    ? options.siblingIndex
    : nextLabSiblingIndex()
  const left = Math.round(
    options.left ??
      (Number(window.screenX) || 0) +
        (Number(window.outerWidth) || width) +
        gap +
        siblingIx * (width + gap),
  )
  const top = Math.round(options.top ?? (Number(window.screenY) || 0))

  // Do NOT pass noopener/noreferrer — both make window.open return null, so we
  // cannot moveTo/resizeTo. Clear opener after placement instead.
  const features = [`width=${width}`, `height=${height}`, `left=${left}`, `top=${top}`].join(',')

  if (typeof console !== 'undefined' && console.info) {
    console.info('[pico-webapp] open sibling', {
      name: targetName,
      sceneType,
      width,
      height,
      left,
      top,
      siblingIx,
    })
  }

  const win = openFn(url, targetName, features)
  if (win && win !== window) {
    try {
      if (typeof win.resizeTo === 'function') win.resizeTo(width, height)
    } catch {
      /* Spatial Engine may deny */
    }
    try {
      if (typeof win.moveTo === 'function') win.moveTo(left, top)
    } catch {
      /* Spatial Engine may deny */
    }
    try {
      win.opener = null
    } catch {
      /* ignore */
    }
  }
  return win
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
