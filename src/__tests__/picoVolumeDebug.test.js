import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  isPicoVolumeDebugEnabled,
  probeWebSpatialVolumeCapabilities,
  PICO_VOLUME_DEBUG_CAP_KEYS,
} from '../library/picoVolumeDebug.js'

describe('picoVolumeDebug', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 PicoWebApp/0.3.1' })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults OFF; opt-in via query=1', () => {
    const picoRuntime = { webRuntime: 'webapp', isPicoWebApp: true }
    expect(isPicoVolumeDebugEnabled({ runtime: picoRuntime, search: '', storage: null })).toBe(
      false,
    )
    expect(
      isPicoVolumeDebugEnabled({
        runtime: picoRuntime,
        search: '?picoVolumeDebug=0',
        storage: null,
      }),
    ).toBe(false)
  })

  it('force ON via query even outside Pico', () => {
    expect(
      isPicoVolumeDebugEnabled({
        runtime: { webRuntime: 'browser', isPicoWebApp: false },
        search: '?picoVolumeDebug=1',
        storage: null,
      }),
    ).toBe(true)
  })

  it('probe notes missing window depth readbacks', () => {
    const supports = (name) =>
      name !== 'xrInnerDepth' && name !== 'xrOuterDepth' && PICO_VOLUME_DEBUG_CAP_KEYS.includes(name)
    const probe = probeWebSpatialVolumeCapabilities({
      supports,
      ua: 'PicoWebApp/0.3.1',
    })
    expect(probe.picoWebAppVersion).toBe('0.3.1')
    expect(probe.caps.VolumeScene).toBe(true)
    expect(probe.caps.xrInnerDepth).toBe(false)
    expect(probe.note).toMatch(/Reality\/BoxEntity/)
  })
})
