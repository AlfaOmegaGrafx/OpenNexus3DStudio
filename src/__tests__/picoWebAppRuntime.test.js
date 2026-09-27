import { describe, expect, it, vi } from 'vitest'
import {
  buildOpenNexusXrMainSceneConfig,
  detectPicoWebRuntime,
  isPicoWebAppRuntime,
  openLabSiblingWindow,
  picoLabSceneType,
  picoSpatialWindowName,
  picoStartSceneDefaultSizeFromViewport,
  preferredPicoInstallOrigin,
  prepareLabSceneForOpen,
  shouldEnablePicoRemoteLog,
  shouldOpenLabInNewWindow,
  shouldRegisterPicoWebAppServiceWorker,
  shouldWarnPicoWebAppImmersiveVr,
} from '../library/picoWebAppRuntime.js'
import { registerPicoSpatialLabScenes } from '../library/picoLabWindows.js'

const PICO_WEBAPP_UA =
  'Mozilla/5.0 (X11; Linux x86_64; PICO 6 OS6.0.0 like Quest) AppleWebKit/537.36 (KHTML, like Gecko) PicoWebApp/1.0 (like PicoBrowser) Chrome/138.0.7204.55 WebSpatial/1.0 VR Safari/537.36 OculusBrowser/7.0'

const PICO_BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64; PICO 6 OS6.0.0 like Quest) AppleWebKit/537.36 (KHTML, like Gecko) PicoBrowser/1.0 Chrome/138.0.7204.55 VR Safari/537.36 OculusBrowser/7.0'

describe('picoWebAppRuntime', () => {
  it('detects Web App Runtime vs browser tabs', () => {
    const webapp = detectPicoWebRuntime({
      userAgent: PICO_WEBAPP_UA,
      matchMedia: () => ({ matches: true }),
    })
    expect(webapp.webRuntime).toBe('webapp')
    expect(webapp.useSpatialLabWindows).toBe(true)
    expect(webapp.hasWebSpatialUa).toBe(true)

    const browser = detectPicoWebRuntime({
      userAgent: PICO_BROWSER_UA,
      matchMedia: () => ({ matches: false }),
    })
    expect(browser.webRuntime).toBe('browser')
    expect(browser.useSpatialLabWindows).toBe(false)
  })

  it('opens Clothing Studio / XR / Companion as extra windows only in Web App', () => {
    const webapp = detectPicoWebRuntime({
      userAgent: PICO_WEBAPP_UA,
      matchMedia: () => ({ matches: true }),
    })
    expect(shouldOpenLabInNewWindow('/studio?template=krea_composable_avatar_body', webapp, '/')).toBe(
      true,
    )
    expect(shouldOpenLabInNewWindow('/xr', webapp, '/')).toBe(true)
    expect(shouldOpenLabInNewWindow('/companion', webapp, '/')).toBe(true)
    expect(shouldOpenLabInNewWindow('/xr', webapp, '/xr')).toBe(false)

    const browser = detectPicoWebRuntime({
      userAgent: PICO_BROWSER_UA,
      matchMedia: () => ({ matches: false }),
    })
    expect(shouldOpenLabInNewWindow('/xr', browser, '/')).toBe(false)
  })

  it('registers a service worker only on Pico Browser / Web App (not desktop)', () => {
    const browser = detectPicoWebRuntime({
      userAgent: PICO_BROWSER_UA,
      matchMedia: () => ({ matches: false }),
    })
    const webapp = detectPicoWebRuntime({
      userAgent: PICO_WEBAPP_UA,
      matchMedia: () => ({ matches: true }),
    })
    const desktop = detectPicoWebRuntime({
      userAgent: 'Mozilla/5.0 Chrome/138.0.0.0',
      matchMedia: () => ({ matches: false }),
    })
    expect(shouldRegisterPicoWebAppServiceWorker(browser)).toBe(true)
    expect(shouldRegisterPicoWebAppServiceWorker(webapp)).toBe(true)
    expect(shouldRegisterPicoWebAppServiceWorker(desktop)).toBe(false)
    expect(shouldEnablePicoRemoteLog(browser)).toBe(true)
    expect(shouldEnablePicoRemoteLog(webapp)).toBe(true)
    expect(shouldEnablePicoRemoteLog(desktop)).toBe(false)
  })

  it('warns immersive VR only for Web App Runtime (not Browser tabs)', () => {
    const webapp = detectPicoWebRuntime({
      userAgent: PICO_WEBAPP_UA,
      matchMedia: () => ({ matches: true }),
    })
    const browser = detectPicoWebRuntime({
      userAgent: PICO_BROWSER_UA,
      matchMedia: () => ({ matches: false }),
    })
    expect(isPicoWebAppRuntime(webapp)).toBe(true)
    expect(isPicoWebAppRuntime(browser)).toBe(false)
    expect(shouldWarnPicoWebAppImmersiveVr(webapp)).toBe(true)
    expect(shouldWarnPicoWebAppImmersiveVr(browser)).toBe(false)
    expect(preferredPicoInstallOrigin()).toBe('https://127.0.0.1:3000')
  })

  it('configures Start Scene as a window matching lab siblings', () => {
    const main = buildOpenNexusXrMainSceneConfig()
    expect(main.type).toBe('window')
    expect(main.baseplateVisibility).toBe('hidden')
    expect(main.worldScaling).toBeUndefined()
    expect(main.default_size.depth).toBeUndefined()
    expect(main.default_size.width).toBe('1280px')
    expect(main.default_size.height).toBe('720px')
    expect(main.resizability).toEqual({
      minWidth: '1280px',
      minHeight: '720px',
      maxWidth: '1280px',
      maxHeight: '720px',
    })
    expect(picoLabSceneType('/spacetime-xr')).toBe('window')
    expect(picoLabSceneType('/xr')).toBe('window')
    expect(picoLabSceneType('/studio')).toBe('window')
    expect(picoSpatialWindowName('/spacetime-xr?remoteLog=1')).toBe('spacetime-xr')
  })

  it('Start Scene face size is px (no depth) and defaults to the original page, not the live shell', () => {
    expect(picoStartSceneDefaultSizeFromViewport({ width: 1600, height: 900 })).toEqual({
      width: '1600px',
      height: '900px',
    })
    vi.stubGlobal('window', { innerWidth: 1750, innerHeight: 1250 })
    try {
      expect(picoStartSceneDefaultSizeFromViewport()).toEqual({ width: '1280px', height: '720px' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('registers named initScene hooks for volume vs window labs', () => {
    const calls = []
    registerPicoSpatialLabScenes({
      initScene: (name, cb, opts) => {
        calls.push({ name, type: opts?.type, pre: cb({}) })
      },
    })
    expect(calls.map((c) => c.name)).toEqual([
      'spacetime-xr',
      'xr-lab',
      'clothing-studio',
      'companion',
    ])
    expect(calls.find((c) => c.name === 'spacetime-xr')?.type).toBe('window')
    expect(calls.find((c) => c.name === 'spacetime-xr')?.pre.baseplateVisibility).toBe(
      'hidden',
    )
    expect(calls.find((c) => c.name === 'xr-lab')?.type).toBe('window')
    expect(calls.find((c) => c.name === 'clothing-studio')?.type).toBe('window')
  })

  it('prepareLabSceneForOpen refreshes defaultSize from opener before open', () => {
    const calls = []
    vi.stubGlobal('window', {
      innerWidth: 900,
      innerHeight: 600,
      outerWidth: 900,
      outerHeight: 600,
    })
    prepareLabSceneForOpen('clothing-studio', 'window', {
      initScene: (name, cb, opts) => {
        calls.push({ name, type: opts?.type, pre: cb({}) })
      },
    })
    expect(calls[0].name).toBe('clothing-studio')
    expect(calls[0].type).toBe('window')
    expect(calls[0].pre.defaultSize).toEqual({ width: '900px', height: '600px' })
  })

  it('openLabSiblingWindow places to the right and refreshes initScene', () => {
    const initCalls = []
    const moveTo = vi.fn()
    const resizeTo = vi.fn()
    const open = vi.fn(() => ({ moveTo, resizeTo }))
    const store = {}
    vi.stubGlobal('sessionStorage', {
      getItem: (k) => store[k] ?? null,
      setItem: (k, v) => {
        store[k] = String(v)
      },
    })
    vi.stubGlobal('window', {
      open,
      innerWidth: 800,
      innerHeight: 500,
      outerWidth: 800,
      outerHeight: 500,
      screenX: 40,
      screenY: 10,
    })
    openLabSiblingWindow('https://example.test/studio', 'clothing-studio', {
      sceneType: 'window',
      siblingIndex: 0,
      initScene: (name, cb, opts) => {
        initCalls.push({ name, type: opts?.type, size: cb({}).defaultSize })
      },
      openWindow: open,
    })
    expect(initCalls[0].name).toBe('clothing-studio')
    expect(initCalls[0].size).toEqual({ width: '800px', height: '500px' })
    expect(open).toHaveBeenCalledWith(
      'https://example.test/studio',
      'clothing-studio',
      'width=800,height=500,left=864,top=10',
    )
    expect(moveTo).toHaveBeenCalledWith(864, 10)
    expect(resizeTo).toHaveBeenCalledWith(800, 500)
  })
})
