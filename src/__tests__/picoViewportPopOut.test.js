import { describe, expect, it } from 'vitest'
import {
  isPicoSpatialModelName,
  nativePicoModelUrlFromAssetUrl,
  nativePicoModelUrlFromJobId,
  picoPopOutControllerGesture,
  picoPopOutDollyMatrix,
  picoPopOutDragMatrix,
  picoPopOutControllerHand,
  picoPopOutNavMode,
  picoPopOutTriggerMode,
  picoPopOutZoomFromMove,
  picoPopOutOrbitAngles,
  picoPopOutEmissiveGain,
  picoPopOutFloorBox,
  picoPopOutIsCameraReset,
  picoPopOutMatrixFromViewer,
  picoPopOutPitchFromPolar,
  picoPopOutYawFromAzimuth,
  picoPopOutStickCommand,
  PICO_VIEW_REST,
  picoPopOutMagnifyMatrix,
  picoPopOutRotateMatrix,
  picoPopOutSeatMatrix,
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

  it('orbits on the trigger and pans on the grip, like the 2D viewer', () => {
    expect(picoPopOutNavMode([])).toBe('orbit')
    expect(picoPopOutNavMode([{ connected: true, buttons: [{ pressed: true, value: 1 }] }])).toBe('orbit')
    expect(picoPopOutNavMode([{ connected: true, buttons: [{ pressed: false, value: 0 }, { pressed: true, value: 1 }] }])).toBe('pan')
    expect(picoPopOutStickCommand([{
      connected: true,
      axes: [0, 0, 0.8, 0],
      buttons: [{ pressed: false, value: 0 }, { pressed: true, value: 1 }],
    }])?.mode).toBe('pan')
    expect(picoPopOutStickCommand([{
      connected: true,
      axes: [0.8, 0.2, 0, 0],
      buttons: [{ pressed: false, value: 0 }],
    }])?.mode).toBe('pan')
    expect(picoPopOutControllerHand({ id: 'Pico Left' }, 0, 1)).toBe('left')
    expect(picoPopOutControllerHand({ id: 'generic', index: 0 }, 0, 2)).toBe('right')
    expect(picoPopOutControllerHand({ id: 'generic', index: 1 }, 1, 2)).toBe('left')
    const held = (on) => [{ pressed: on, value: on ? 1 : 0 }]
    expect(picoPopOutTriggerMode([
      { connected: true, id: 'left', buttons: held(true) },
      { connected: true, id: 'right', buttons: held(false) },
    ])).toBe('pan')
    expect(picoPopOutTriggerMode([
      { connected: true, id: 'left', buttons: held(false) },
      { connected: true, id: 'right', buttons: held(true) },
    ])).toBe('orbit')
    expect(picoPopOutTriggerMode([
      { connected: true, id: 'left', buttons: held(true) },
      { connected: true, id: 'right', buttons: held(true) },
    ])).toBe('dolly')
    expect(picoPopOutZoomFromMove(0, 0.1, 0)).toBeGreaterThan(1)
    expect(picoPopOutNavMode([{ connected: true, buttons: [{ pressed: false, value: 0 }] }])).toBe('orbit')
    expect(picoPopOutOrbitAngles({ x: 720, y: 0 }, 720).yawDeg).toBeCloseTo(-360, 4)
    expect(picoPopOutOrbitAngles({ x: 0, y: 360 }, 720).pitchDeg).toBeCloseTo(-180, 4)
  })

  it('ignores a headset grab when a controller is present and no button is held', () => {
    expect(picoPopOutControllerGesture([])).toBe(true)
    expect(picoPopOutControllerGesture([null])).toBe(true)
    expect(picoPopOutControllerGesture([{ connected: true, buttons: [{ pressed: false, value: 0 }] }])).toBe(false)
    expect(picoPopOutControllerGesture([{ connected: true, buttons: [{ pressed: true, value: 1 }] }])).toBe(true)
  })

  it('moves, turns, and pinch-scales from the pose where the gesture began', () => {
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

        scale(x) {
          const next = new globalThis.DOMMatrix()
          Object.assign(next, this)
          next.m11 *= x
          next.m22 *= x
          next.m33 *= x
          return next
        }

        rotateSelf(x, y) {
          if (y === 180) {
            this.m11 = -1
            this.m33 = -1
          }
          if (x) this.rotX = x
          return this
        }

        multiply(other) {
          const next = new globalThis.DOMMatrix()
          next.m11 = this.m11 * other.m11
          next.m41 = this.m41 + other.m41
          next.m42 = this.m42 + other.m42
          next.m43 = this.m43 + other.m43
          next.rotX = other.rotX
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
    const moved = picoPopOutDragMatrix(seat, { x: 12, y: 0, z: 4 })
    expect(moved.m41).toBeCloseTo(12, 4)
    expect(moved.m43).toBeCloseTo(4, 4)
    expect(moved.m11).toBeCloseTo(-1, 4)
    const turned = picoPopOutRotateMatrix(seat, { x: 0, y: 0, z: 0, w: 1 })
    expect(turned.m11).toBeCloseTo(seat.m11, 4)
    const grown = picoPopOutMagnifyMatrix(new DOMMatrix(), 2)
    expect(grown.m11).toBeCloseTo(2, 4)
    const matched = picoPopOutMatrixFromViewer(PICO_VIEW_REST)
    expect(matched.m11).toBeCloseTo(-1, 4)
    expect(matched.m41).toBeCloseTo(0, 4)
    const panned = picoPopOutMatrixFromViewer({ ...PICO_VIEW_REST, panX: 1 })
    expect(panned.m41).toBeLessThan(0)
    const raised = picoPopOutMatrixFromViewer({ ...PICO_VIEW_REST, panY: PICO_VIEW_REST.panY + 1 })
    expect(raised.m42).toBeGreaterThan(0)
    const loadPitch = (Math.PI / 2 - PICO_VIEW_REST.polar) * (180 / Math.PI)
    expect(picoPopOutPitchFromPolar(PICO_VIEW_REST.polar)).toBeCloseTo(loadPitch, 4)
    expect(loadPitch).toBeCloseTo(30.9638, 3)
    expect(picoPopOutYawFromAzimuth(0)).toBe(PICO_POP_OUT_YAW_DEGREES)
    expect(seat.rotX).toBeCloseTo(loadPitch, 3)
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
    expect(seated.rotX).toBeCloseTo(45, 4)
    expect(seated.m42).toBeCloseTo(0, 4)
  })

  it('scales shared-space color strength from the Light slider', () => {
    expect(picoPopOutEmissiveGain(1)).toBe(0.5)
    expect(picoPopOutEmissiveGain(2)).toBe(1)
    expect(picoPopOutEmissiveGain(0)).toBe(0)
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
