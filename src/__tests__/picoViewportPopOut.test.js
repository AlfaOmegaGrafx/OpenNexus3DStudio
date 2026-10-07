import { describe, expect, it } from 'vitest'
import {
  isPicoSpatialModelName,
  nativePicoModelUrlFromAssetUrl,
  nativePicoModelUrlFromJobId,
  resolvePicoNativeModelOrigin,
  PICO_NATIVE_MODEL_ORIGIN_LAN,
  PICO_NATIVE_MODEL_ORIGIN_LOOPBACK,
  picoPopOutCssBrightness,
  picoPopOutEmissiveFactor,
  picoPopOutEmissiveGain,
  picoPopOutFloorBox,
  picoPopOutGroundBox,
  picoPopOutGroundModelUrl,
  picoPopOutIdleLiftPx,
  picoPopOutIsCameraReset,
  picoPopOutIsDarkBaseColor,
  picoPopOutMatrixFromViewer,
  picoPopOutMatrixWithIdle,
  picoPopOutRotationMatrix,
  picoPopOutScreenPanFromViewer,
  picoPopOutOrbitYawFromAzimuth,
  picoPopOutPitchFromPolar,
  picoPopOutYawFromAzimuth,
  PICO_VIEW_REST,
  picoPopOutSeatMatrix,
  picoSpatialCacheFilename,
  PICO_POP_OUT_DROP_PX,
  PICO_POP_OUT_GROUND_CACHE_NAME,
  PICO_POP_OUT_IDLE_AMPLITUDE_PX,
  PICO_POP_OUT_YAW_DEGREES,
} from '../library/picoViewportPopOut.js'

const JOB = '567ef501-6886-4804-80a8-5aa15db6493f'

describe('picoViewportPopOut', () => {
  it('builds a loopback http download URL for a task job id', () => {
    expect(nativePicoModelUrlFromJobId(JOB)).toBe(
      `http://127.0.0.1:7842/api/v1/system/jobs/${JOB}/download`,
    )
  })

  it('uses Surface LAN model origin for the Formal Wi-Fi Web App', () => {
    expect(resolvePicoNativeModelOrigin('192.168.1.32')).toBe(PICO_NATIVE_MODEL_ORIGIN_LAN)
    expect(resolvePicoNativeModelOrigin('127.0.0.1')).toBe(PICO_NATIVE_MODEL_ORIGIN_LOOPBACK)
    expect(nativePicoModelUrlFromJobId(JOB, '192.168.1.32')).toBe(
      `http://192.168.1.32:7842/api/v1/system/jobs/${JOB}/download`,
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
    expect(box.width).toBeLessThan(960)
    expect(box.height).toBeGreaterThan(526)
    expect(box.height).toBeLessThan(600)
  })

  it('stores a VRM under a .glb name so the headset loader accepts it', () => {
    expect(picoSpatialCacheFilename('European Male1_Burr Cutt_Deso Casual.vrm')).toBe(
      'European Male1_Burr Cutt_Deso Casual.glb',
    )
    expect(picoSpatialCacheFilename('mesh.glb')).toBe('mesh.glb')
  })

  it('matches the shared model to the 2D camera, including reset', () => {
    if (typeof globalThis.DOMMatrix !== 'function') {
      globalThis.DOMMatrix = class {
        constructor() {
          this.m11 = 1
          this.m12 = 0
          this.m13 = 0
          this.m14 = 0
          this.m21 = 0
          this.m22 = 1
          this.m23 = 0
          this.m24 = 0
          this.m31 = 0
          this.m32 = 0
          this.m33 = 1
          this.m34 = 0
          this.m41 = 0
          this.m42 = 0
          this.m43 = 0
          this.m44 = 1
        }

        translate(x, y, z) {
          const next = new globalThis.DOMMatrix()
          Object.assign(next, this)
          next.m41 += x
          next.m42 += y
          next.m43 += z
          return next
        }

        multiply(other) {
          const next = new globalThis.DOMMatrix()
          next.m11 = this.m11 * other.m11
          next.m12 = other.m12
          next.m13 = other.m13
          next.m21 = other.m21
          next.m22 = other.m22
          next.m23 = other.m23
          next.m31 = other.m31
          next.m32 = other.m32
          next.m33 = other.m33
          next.m41 = this.m41 + other.m41
          next.m42 = this.m42 + other.m42
          next.m43 = this.m43 + other.m43
          return next
        }

        static fromMatrix(source) {
          const next = new globalThis.DOMMatrix()
          Object.assign(next, source)
          return next
        }
      }
    }
    const seat = picoPopOutSeatMatrix()
    expect(seat.m11).toBeCloseTo(-1, 4)
    const matched = picoPopOutMatrixFromViewer(PICO_VIEW_REST)
    expect(matched.m11).toBeCloseTo(-1, 4)
    expect(matched.m41).toBeCloseTo(0, 4)
    const panned = picoPopOutMatrixFromViewer({ ...PICO_VIEW_REST, panX: 1 })
    expect(panned.m41).toBeLessThan(0)
    const facingBack = picoPopOutMatrixFromViewer({
      ...PICO_VIEW_REST,
      azimuth: Math.PI,
      panX: 1,
    })
    expect(facingBack.m41).toBeGreaterThan(0)
    const raised = picoPopOutMatrixFromViewer({ ...PICO_VIEW_REST, panY: PICO_VIEW_REST.panY + 1 })
    expect(raised.m42).toBeGreaterThan(0)
    // Top view: screen-up pan is in XZ — shared model must still move vertically.
    const topUp = picoPopOutMatrixFromViewer({
      ...PICO_VIEW_REST,
      polar: 0,
      panZ: PICO_VIEW_REST.panZ - 1,
    })
    expect(topUp.m42).toBeGreaterThan(0)
    const topRight = picoPopOutMatrixFromViewer({
      ...PICO_VIEW_REST,
      polar: 0,
      panX: 1,
    })
    expect(topRight.m41).toBeLessThan(0)
    // Bottom view: screen-up pan is the opposite XZ direction.
    const bottomUp = picoPopOutMatrixFromViewer({
      ...PICO_VIEW_REST,
      polar: Math.PI,
      panZ: PICO_VIEW_REST.panZ + 1,
    })
    expect(bottomUp.m42).toBeGreaterThan(0)
    expect(picoPopOutScreenPanFromViewer({
      ...PICO_VIEW_REST,
      polar: 0,
      panZ: -1,
    }).alongUp).toBeCloseTo(1, 4)
    const loadPitch = (Math.PI / 2 - PICO_VIEW_REST.polar) * (180 / Math.PI)
    expect(picoPopOutPitchFromPolar(PICO_VIEW_REST.polar)).toBeCloseTo(loadPitch, 4)
    expect(loadPitch).toBeCloseTo(30.9638, 3)
    expect(picoPopOutYawFromAzimuth(0)).toBe(PICO_POP_OUT_YAW_DEGREES)
    // Orbit yaw follows +azimuth at every view so shared-space matches the 2D turn.
    expect(picoPopOutOrbitYawFromAzimuth(Math.PI / 2, Math.PI / 2)).toBeCloseTo(270, 4)
    expect(picoPopOutOrbitYawFromAzimuth(Math.PI / 2, 0)).toBeCloseTo(270, 4)
    expect(picoPopOutOrbitYawFromAzimuth(Math.PI / 2, Math.PI)).toBeCloseTo(270, 4)
    expect(picoPopOutYawFromAzimuth(Math.PI / 2)).toBeCloseTo(270, 4)
    const topFacing = picoPopOutRotationMatrix(0, 0)
    const topTurned = picoPopOutRotationMatrix(Math.PI / 2, 0)
    expect(topFacing.m22).toBeCloseTo(0, 4)
    expect(topFacing.m23).toBeCloseTo(-1, 4)
    expect(topTurned.m12).toBeCloseTo(-1, 4)
    expect(topTurned.m11).not.toBeCloseTo(topFacing.m11, 4)
    const bottomFacing = picoPopOutRotationMatrix(0, Math.PI)
    const bottomTurned = picoPopOutRotationMatrix(Math.PI / 2, Math.PI)
    expect(bottomFacing.m23).toBeCloseTo(1, 4)
    expect(bottomTurned.m12).toBeCloseTo(1, 4)
    expect(bottomTurned.m12).not.toBeCloseTo(bottomFacing.m12, 4)
    const frontTurned = picoPopOutRotationMatrix(Math.PI / 2, Math.PI / 2)
    expect(frontTurned.m11).toBeCloseTo(0, 4)
    expect(frontTurned.m31).toBeCloseTo(1, 4)
    const resetView = {
      azimuth: 0,
      polar: Math.PI / 4,
      distance: Math.hypot(2.5, 2.5),
      panX: 0,
      panY: 0,
      panZ: 0,
    }
    expect(picoPopOutPitchFromPolar(resetView.polar)).toBeCloseTo(45, 4)
    expect(picoPopOutIsCameraReset(resetView)).toBe(true)
    expect(picoPopOutIsCameraReset(PICO_VIEW_REST)).toBe(false)
    const seated = picoPopOutMatrixFromViewer(resetView, resetView)
    expect(seated.m22).toBeCloseTo(Math.SQRT1_2, 4)
    expect(seated.m23).toBeCloseTo(-Math.SQRT1_2, 4)
    expect(seated.m42).toBeCloseTo(0, 4)
  })

  it('scales shared-space color strength from the Light slider', () => {
    expect(picoPopOutEmissiveGain(1)).toBeCloseTo(0.9, 5)
    expect(picoPopOutEmissiveGain(2)).toBeCloseTo(1.8, 5)
    expect(picoPopOutEmissiveGain(0)).toBe(0)
  })

  it('uses strong key-only emissive and never CSS-brightens dark detail', () => {
    expect(picoPopOutEmissiveFactor(1)).toEqual([0.9, 0.9, 0.9])
    expect(picoPopOutEmissiveFactor(0)).toEqual([0, 0, 0])
    expect(picoPopOutCssBrightness(0)).toBe(1)
    expect(picoPopOutCssBrightness(2)).toBe(1)
    expect(picoPopOutIsDarkBaseColor([0, 0, 0, 1])).toBe(true)
    expect(picoPopOutIsDarkBaseColor([0.8, 0.7, 0.6, 1])).toBe(false)
  })

  it('does not bob the avatar (hover idle removed)', () => {
    expect(PICO_POP_OUT_IDLE_AMPLITUDE_PX).toBe(0)
    expect(picoPopOutIdleLiftPx(800)).toBe(0)
    const base = picoPopOutSeatMatrix()
    expect(picoPopOutMatrixWithIdle(base, 800)).toBe(base)
  })

  it('keeps ground helpers unused (ground cue removed from Shared Space)', () => {
    const model = picoPopOutFloorBox(
      { left: 320, top: 194, width: 960, height: 526, bottom: 720 },
      1280,
      720,
    )
    expect(picoPopOutGroundBox(model).width).toBe(picoPopOutGroundBox(model).height)
    expect(picoPopOutGroundModelUrl('192.168.1.32')).toContain(PICO_POP_OUT_GROUND_CACHE_NAME)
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
