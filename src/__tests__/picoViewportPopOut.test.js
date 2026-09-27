import { describe, expect, it } from 'vitest'
import {
  isPicoSpatialModelName,
  nativePicoModelUrlFromAssetUrl,
  nativePicoModelUrlFromJobId,
  picoPopOutFloorBox,
  picoSpatialCacheFilename,
  PICO_POP_OUT_DROP_PX,
  PICO_POP_OUT_YAW_DEGREES,
} from '../library/picoViewportPopOut.js'

const JOB = '567ef501-6886-4804-80a8-5aa15db6493f'

describe('picoViewportPopOut', () => {
  it('builds a loopback http download URL for a task job id', () => {
    expect(nativePicoModelUrlFromJobId(JOB)).toBe(
      `http://127.0.0.1:7842/api/v1/system/jobs/${JOB}/download`,
    )
  })

  it('rewrites a proxied job download into the loopback URL', () => {
    expect(
      nativePicoModelUrlFromAssetUrl(
        `https://127.0.0.1:3000/__dev_dgx_proxy/api/v1/system/jobs/${JOB}/download`,
      ),
    ).toBe(`http://127.0.0.1:7842/api/v1/system/jobs/${JOB}/download`)
    expect(nativePicoModelUrlFromAssetUrl('European Male.vrm')).toBeNull()
  })

  it('stands the pop-out on the viewport floor, turned around', () => {
    expect(PICO_POP_OUT_YAW_DEGREES).toBe(180)
    const box = picoPopOutFloorBox(
      { left: 320, top: 194, width: 960, height: 526, bottom: 720 },
      1280,
      720,
    )
    expect(box.top + box.height).toBe(720 + PICO_POP_OUT_DROP_PX)
    expect(box.left).toBeGreaterThan(320)
    expect(box.left + box.width).toBeLessThan(1280)
  })

  it('stores a VRM under a .glb name so the headset loader accepts it', () => {
    expect(picoSpatialCacheFilename('European Male1_Burr Cutt_Deso Casual.vrm')).toBe(
      'European Male1_Burr Cutt_Deso Casual.glb',
    )
    expect(picoSpatialCacheFilename('mesh.glb')).toBe('mesh.glb')
  })

  it('accepts glb, gltf, and vrm names', () => {
    expect(isPicoSpatialModelName('European Male1.vrm')).toBe(true)
    expect(isPicoSpatialModelName('mesh.glb')).toBe(true)
    expect(isPicoSpatialModelName('photo.png')).toBe(false)
  })

  it('rejects missing, motion, and non-job ids', () => {
    expect(nativePicoModelUrlFromJobId(null)).toBeNull()
    expect(nativePicoModelUrlFromJobId('')).toBeNull()
    expect(nativePicoModelUrlFromJobId('studio_bc_20260922')).toBeNull()
    expect(nativePicoModelUrlFromJobId('not a uuid')).toBeNull()
  })
})
