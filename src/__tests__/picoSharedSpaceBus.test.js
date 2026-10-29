import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import {
  claimPicoSharedSpaceOrbit,
  clearPicoSharedSpace,
  isPicoSharedSpaceFetchUrl,
  isPicoSharedSpaceOrbitOwner,
  isPicoSharedSpaceStudioHost,
  picoSharedSpaceOrbitFromControls,
  picoSharedSpaceOrbitOwner,
  publishPicoSharedSpaceModel,
  publishPicoSharedSpaceOrbit,
  releasePicoSharedSpaceOrbit,
  rectFromElement,
  PICO_SHARED_SPACE_CLEAR_EVENT,
  PICO_SHARED_SPACE_MODEL_EVENT,
  PICO_SHARED_SPACE_ORBIT_EVENT,
} from '../library/picoSharedSpaceBus.js'

describe('picoSharedSpaceBus', () => {
  beforeEach(() => {
    clearPicoSharedSpace()
  })

  afterEach(() => {
    clearPicoSharedSpace()
  })

  it('claims orbit ownership per source key', () => {
    claimPicoSharedSpaceOrbit('studio-card:a')
    expect(picoSharedSpaceOrbitOwner()).toBe('studio-card:a')
    expect(isPicoSharedSpaceOrbitOwner('studio-card:a')).toBe(true)
    expect(isPicoSharedSpaceOrbitOwner('studio-card:b')).toBe(false)
    claimPicoSharedSpaceOrbit('studio-card:b')
    expect(isPicoSharedSpaceOrbitOwner('studio-card:b')).toBe(true)
    releasePicoSharedSpaceOrbit('studio-card:a')
    expect(picoSharedSpaceOrbitOwner()).toBe('studio-card:b')
    releasePicoSharedSpaceOrbit('studio-card:b')
    expect(picoSharedSpaceOrbitOwner()).toBeNull()
  })

  it('recognizes fetchable mesh URLs including job downloads', () => {
    expect(isPicoSharedSpaceFetchUrl('https://x/a.vrm')).toBe(true)
    expect(isPicoSharedSpaceFetchUrl('blob:https://x/1')).toBe(true)
    expect(
      isPicoSharedSpaceFetchUrl(
        '/__dev_dgx_proxy/api/v1/system/jobs/11111111-1111-1111-1111-111111111111/download',
      ),
    ).toBe(true)
    expect(isPicoSharedSpaceFetchUrl('https://x/photo.png')).toBe(false)
  })

  it('detects Clothing Studio keep-alive hosts', () => {
    const studio = { closest: (sel) => (sel === '.studio-route-keepalive' ? {} : null) }
    const other = { closest: () => null }
    expect(isPicoSharedSpaceStudioHost(studio)).toBe(true)
    expect(isPicoSharedSpaceStudioHost(other)).toBe(false)
  })

  it('publishes model / orbit / clear CustomEvents', () => {
    const seen = []
    const onModel = (e) => seen.push(['model', e.detail?.source])
    const onOrbit = (e) => seen.push(['orbit', e.detail?.azimuth])
    const onClear = () => seen.push(['clear'])
    window.addEventListener(PICO_SHARED_SPACE_MODEL_EVENT, onModel)
    window.addEventListener(PICO_SHARED_SPACE_ORBIT_EVENT, onOrbit)
    window.addEventListener(PICO_SHARED_SPACE_CLEAR_EVENT, onClear)

    publishPicoSharedSpaceModel({ url: 'mesh.glb', source: 'test', orbitKey: 'k1' })
    publishPicoSharedSpaceOrbit({ azimuth: 0.5, polar: 1, distance: 2, panX: 0, panY: 1, panZ: 0 }, 'k1')
    publishPicoSharedSpaceOrbit({ azimuth: 9 }, 'other')
    clearPicoSharedSpace()

    window.removeEventListener(PICO_SHARED_SPACE_MODEL_EVENT, onModel)
    window.removeEventListener(PICO_SHARED_SPACE_ORBIT_EVENT, onOrbit)
    window.removeEventListener(PICO_SHARED_SPACE_CLEAR_EVENT, onClear)

    expect(seen).toEqual([
      ['model', 'test'],
      ['orbit', 0.5],
      ['clear'],
    ])
  })

  it('builds orbit snapshot from controls', () => {
    const camera = { position: { x: 0, y: 2.5, z: 2.5 } }
    const controls = {
      target: { x: 0, y: 1, z: 0 },
      getAzimuthalAngle: () => 0.1,
      getPolarAngle: () => 0.8,
    }
    const view = picoSharedSpaceOrbitFromControls(camera, controls)
    expect(view.azimuth).toBe(0.1)
    expect(view.polar).toBe(0.8)
    expect(view.panY).toBe(1)
    expect(view.distance).toBeCloseTo(Math.hypot(1.5, 2.5), 5)
  })

  it('reads element rects', () => {
    expect(rectFromElement(null)).toBeNull()
    const el = {
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 80, bottom: 100 }),
    }
    expect(rectFromElement(el)).toEqual({
      left: 10,
      top: 20,
      width: 100,
      height: 80,
      bottom: 100,
    })
  })
})
