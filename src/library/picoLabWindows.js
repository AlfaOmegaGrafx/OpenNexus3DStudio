import { initScene } from '@webspatial/react-sdk'
import {
  detectPicoWebRuntime,
  OPENNEXUS_WEBSPATIAL_VOLUME_SIZE,
  openLabSiblingWindow,
  picoLabSceneType,
  picoLabWindowDefaultSizeFromOpener,
  picoSpatialWindowName,
  prepareLabSceneForOpen,
  registerPicoWebAppServiceWorker,
  shouldOpenLabInNewWindow,
} from './picoWebAppRuntime.js'

/**
 * Register named WebSpatial scenes. Call again from SpatialBoot `onReady` —
 * boot-time initScene is a no-op until the spatial session exists.
 * Size is refreshed again immediately before each open (see openLabSiblingWindow).
 */
export function registerPicoSpatialLabScenes(options = {}) {
  const register = options.initScene || initScene
  const labs = [
    { name: 'spacetime-xr', type: 'window' },
    { name: 'xr-lab', type: 'window' },
    { name: 'clothing-studio', type: 'window' },
    { name: 'companion', type: 'window' },
  ]

  for (const lab of labs) {
    try {
      prepareLabSceneForOpen(lab.name, lab.type, {
        initScene: register,
        defaultSize:
          lab.type === 'volume'
            ? { ...OPENNEXUS_WEBSPATIAL_VOLUME_SIZE }
            : picoLabWindowDefaultSizeFromOpener(),
      })
    } catch (error) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[pico-webapp] initScene', lab.name, error?.message || error)
      }
    }
  }
}

/**
 * In PICO Web App Runtime (and standalone PWA), each window is a Spatial Container.
 * Lab links stay the same hrefs; we only open them in a new window so Clothing Studio,
 * XR Lab, Companion, and Space-Time XR sit in the room as separate windows.
 * Desktop / Galaxy / PICO Browser tabs keep in-document SPA navigation.
 */
export function installPicoLabWindowInterceptor(options = {}) {
  if (typeof document === 'undefined') return () => {}

  const getRuntime = options.detect || detectPicoWebRuntime
  const register = options.initScene || initScene
  const openWindow =
    options.openWindow ||
    ((url, name, features) => window.open(url, name, features))

  const onClick = (event) => {
    if (event.defaultPrevented) return
    if (event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

    const anchor = event.target?.closest?.('a[href]')
    if (!anchor) return

    const runtime = getRuntime()
    const href = anchor.getAttribute('href')
    const here = options.pathname || window.location?.pathname || '/'
    if (!shouldOpenLabInNewWindow(href, runtime, here)) return

    event.preventDefault()
    try {
      let pathname = '/'
      try {
        pathname = new URL(anchor.href, window.location?.origin || 'https://opennexus.local')
          .pathname
      } catch {
        pathname = href.split('?')[0] || '/'
      }
      const name = picoSpatialWindowName(pathname)
      const sceneType = picoLabSceneType(pathname)
      if (typeof console !== 'undefined' && console.info) {
        console.info('[pico-webapp] open spatial scene', { name, sceneType, href: anchor.href })
      }
      openLabSiblingWindow(anchor.href, name, {
        sceneType,
        initScene: register,
        openWindow,
      })
    } catch (error) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[pico-webapp] window.open failed:', error?.message || error)
      }
    }
  }

  document.addEventListener('click', onClick, true)
  return () => document.removeEventListener('click', onClick, true)
}

export function bootPicoWebAppChrome() {
  const runtime = detectPicoWebRuntime()
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.picoWebRuntime = runtime.webRuntime
  }
  if (typeof console !== 'undefined' && console.info) {
    const iw = typeof window !== 'undefined' ? Number(window.innerWidth) || 0 : 0
    const ih = typeof window !== 'undefined' ? Number(window.innerHeight) || 0 : 0
    console.info('[pico-webapp]', runtime.webRuntime, {
      picoWebApp: runtime.isPicoWebApp,
      webspatial: runtime.hasWebSpatialUa,
      standalone: runtime.displayModeStandalone,
      // Manifest intent (not a live OS probe — Start Scene type is install-time).
      manifestStartSceneType: 'window',
      innerWidth: iw,
      innerHeight: ih,
      faceAspect: ih > 0 ? Number((iw / ih).toFixed(3)) : null,
    })
  }
  registerPicoWebAppServiceWorker({ runtime })
  // Early register may no-op before SpatialBoot; SpatialBoot onReady re-registers.
  if (runtime.useSpatialLabWindows) {
    registerPicoSpatialLabScenes()
  }
  return installPicoLabWindowInterceptor()
}
