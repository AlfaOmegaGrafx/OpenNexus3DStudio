import { describe, expect, it } from 'vitest'
import { picoFaceWeightsToWebXr } from '../library/picoFaceShapeMap.js'

describe('picoFaceShapeMap', () => {
  it('turns a jaw open and a blink into the keys the avatar already uses', () => {
    const mapped = picoFaceWeightsToWebXr({ JawOpen: 0.8, EyeBlink_L: 0.4 })
    expect(mapped.jaw_drop).toBe(0.8)
    expect(mapped.eyes_closed_left).toBe(0.4)
  })
})