import { describe, expect, it, vi } from 'vitest'
import {
  ANIM_MANAGER_MIXER_DELTA,
  XR_LOCO_RUN_PATH,
  XR_WAVE_BUTTON_B,
  muteLocoAnimFaceTracks,
  muteLocoAnimHipsRootMotion,
  readXrLeftStickMoving,
  readXrSprintTrigger,
  readXrWaveButtonB,
  resolveLocoAnimMixerSpeed,
  resolveXrLocomotionAnimClips,
  resolveXrLocomotionAnimState,
  stripFaceTracksFromLocoClip,
  stripHipsRootMotionFromLocoClip,
  XrAvatarLocomotionAnims,
} from '../library/xrAvatarLocomotionAnims.js'

describe('xrAvatarLocomotionAnims', () => {
  it('resolves Idle / Walking / Waving from studio panel entries + Running path', () => {
    const clips = resolveXrLocomotionAnimClips([
      { name: 'T-Pose', path: '/loot-assets/animations/1_T-Pose.fbx' },
      { name: 'Idle', path: '/loot-assets/animations/2_Idle.fbx' },
      { name: 'Walking', path: '/loot-assets/animations/3_Walking.fbx' },
      { name: 'Waving', path: '/loot-assets/animations/4_Waving.fbx' },
    ])
    expect(clips.idle?.name).toBe('Idle')
    expect(clips.walk?.name).toBe('Walking')
    expect(clips.wave?.name).toBe('Waving')
    expect(clips.run).toEqual({ name: 'Running', path: XR_LOCO_RUN_PATH })
  })

  it('matches OpenNexus immersive mixer cadence (30 Hz interval, speed 1)', () => {
    expect(ANIM_MANAGER_MIXER_DELTA).toBeCloseTo(1 / 30)
    // XR-frame scaling removed — AnimationManager setInterval owns playback.
    expect(resolveLocoAnimMixerSpeed(1 / 90)).toBe(1)
    expect(resolveLocoAnimMixerSpeed(1 / 30)).toBe(1)
    const driver = new XrAvatarLocomotionAnims()
    // tickMixer must not call update (would double-advance with the interval).
    expect(() => driver.tickMixer(1 / 90)).not.toThrow()
    driver.dispose()
  })

  it('strips hips position root motion so STXR foot plant stays on the walk mesh', () => {
    const clip = {
      tracks: [
        { name: 'Normalized_mixamorigHips.position' },
        { name: 'Normalized_mixamorigHips.quaternion' },
        { name: 'LeftUpLeg.quaternion' },
      ],
    }
    expect(stripHipsRootMotionFromLocoClip(clip)).toBe(1)
    expect(clip.tracks.map((t) => t.name)).toEqual([
      'Normalized_mixamorigHips.quaternion',
      'LeftUpLeg.quaternion',
    ])
    expect(muteLocoAnimHipsRootMotion({ currentClip: clip, animationControls: [] })).toBe(0)
  })

  it('strips jaw/mouth tracks so mic lip-sync can drive the face', () => {
    const clip = {
      tracks: [
        { name: 'Hips.quaternion' },
        { name: 'Jaw.quaternion' },
        { name: 'Normalized_mixamorigJaw.position' },
        { name: 'Head.quaternion' },
        { name: 'mesh.morphTargetInfluences[aa]' },
      ],
    }
    expect(stripFaceTracksFromLocoClip(clip)).toBe(3)
    expect(clip.tracks.map((t) => t.name)).toEqual([
      'Hips.quaternion',
      'Head.quaternion',
    ])
    const am = { currentClip: clip, animationControls: [] }
    expect(muteLocoAnimFaceTracks(am)).toBe(0)
  })

  it('maps stick / sprint / wave edge to locomotion states', () => {
    expect(resolveXrLocomotionAnimState({ moving: false, sprint: false, waveEdge: false })).toBe(
      'idle',
    )
    expect(resolveXrLocomotionAnimState({ moving: true, sprint: false, waveEdge: false })).toBe(
      'walk',
    )
    expect(resolveXrLocomotionAnimState({ moving: true, sprint: true, waveEdge: false })).toBe(
      'run',
    )
    expect(resolveXrLocomotionAnimState({ moving: true, sprint: true, waveEdge: true })).toBe(
      'wave',
    )
  })

  it('reads left stick move, any-hand trigger sprint, and right B wave', () => {
    const left = {
      handedness: 'left',
      connected: true,
      axes: [0, 0, 0.8, 0],
      inputSource: {
        gamepad: {
          buttons: [{ pressed: true, value: 1 }],
        },
      },
    }
    const right = {
      handedness: 'right',
      connected: true,
      axes: [0, 0, 0, 0],
      inputSource: {
        gamepad: {
          buttons: Array.from({ length: 6 }, (_, i) =>
            i === XR_WAVE_BUTTON_B
              ? { pressed: true, value: 1 }
              : { pressed: false, value: 0 },
          ),
        },
      },
    }
    expect(readXrLeftStickMoving([left])).toBe(true)
    expect(readXrSprintTrigger([left])).toBe(true)
    expect(readXrWaveButtonB([right])).toBe(true)
    expect(readXrWaveButtonB([left])).toBe(false)
  })

  it('updateFromPointers plays walk then idle when stick releases', async () => {
    const loadAnimation = vi.fn(async (_p, _pose, _t, _fbx, _base, name) => {
      am.currentAnimationName = name
    })
    const am = {
      _studioAnimationEntries: [
        { name: 'Idle', path: '/loot-assets/animations/2_Idle.fbx' },
        { name: 'Walking', path: '/loot-assets/animations/3_Walking.fbx' },
        { name: 'Waving', path: '/loot-assets/animations/4_Waving.fbx' },
      ],
      loadAnimation,
      play: vi.fn(),
      setSpeed: vi.fn(),
      triggerPrimarySync: vi.fn(),
      getCurrentClipDuration: () => 2,
      getCurrentAnimationName: () => am.currentAnimationName,
      currentAnimationName: '',
    }

    const driver = new XrAvatarLocomotionAnims()
    driver.attach(am)
    // Wait preload Idle
    await vi.waitFor(() => expect(loadAnimation).toHaveBeenCalled())

    const leftMoving = {
      handedness: 'left',
      connected: true,
      axes: [0, 0, 0, -0.9],
      inputSource: {
        gamepad: { buttons: [{ pressed: false, value: 0 }] },
      },
    }
    driver.updateFromPointers([leftMoving], { enabled: true, nowMs: 1000 })
    await vi.waitFor(() =>
      expect(loadAnimation).toHaveBeenCalledWith(
        '/loot-assets/animations/3_Walking.fbx',
        false,
        0,
        true,
        '',
        'Walking',
      ),
    )

    const leftIdle = {
      ...leftMoving,
      axes: [0, 0, 0, 0],
    }
    driver.updateFromPointers([leftIdle], { enabled: true, nowMs: 1100 })
    await vi.waitFor(() =>
      expect(loadAnimation).toHaveBeenCalledWith(
        '/loot-assets/animations/2_Idle.fbx',
        false,
        0,
        true,
        '',
        'Idle',
      ),
    )

    driver.dispose()
  })
})
