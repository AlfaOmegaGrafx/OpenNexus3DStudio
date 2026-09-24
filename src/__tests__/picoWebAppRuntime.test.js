import { describe, expect, it } from 'vitest'
import {
  buildOpenNexusXrMainSceneConfig,
  detectPicoWebRuntime,
  isPicoWebAppRuntime,
  picoLabSceneType,
  picoSpatialWindowName,
  preferredPicoInstallOrigin,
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

  it('configures Start Scene as a volume that pops into Shared Space', () => {
    const main = buildOpenNexusXrMainSceneConfig()
    expect(main.type).toBe('volume')
    expect(main.baseplateVisibility).toBe('hidden')
    expect(main.default_size.depth).toBe('0.8m')
    expect(picoLabSceneType('/spacetime-xr')).toBe('volume')
    expect(picoLabSceneType('/xr')).toBe('volume')
    expect(picoLabSceneType('/studio')).toBe('window')
    expect(picoSpatialWindowName('/spacetime-xr?remoteLog=1')).toBe('spacetime-xr')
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
    expect(calls.find((c) => c.name === 'spacetime-xr')?.type).toBe('volume')
    expect(calls.find((c) => c.name === 'spacetime-xr')?.pre.baseplateVisibility).toBe(
      'hidden',
    )
    expect(calls.find((c) => c.name === 'clothing-studio')?.type).toBe('window')
  })
})
