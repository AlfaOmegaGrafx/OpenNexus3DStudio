import { describe, it, expect } from 'vitest';
import {
  resolveWebcamCamProfile,
  WEBCAM_PROFILE_DESKTOP,
  WEBCAM_PROFILE_HEADSET,
} from '../library/webcamAvatarDriver.js';

describe('resolveWebcamCamProfile', () => {
  it('defaults to desktop when not a headset', () => {
    const p = resolveWebcamCamProfile({ isHeadset: false, search: '' });
    expect(p.id).toBe('desktop');
    expect(p.faceOnly).toBe(false);
    expect(p.modelComplexity).toBe(WEBCAM_PROFILE_DESKTOP.modelComplexity);
    expect(p.videoConstraints.width).toBe(1280);
  });

  it('uses face-first headset profile on headset browsers', () => {
    const p = resolveWebcamCamProfile({ isHeadset: true, search: '' });
    expect(p.id).toBe('headset');
    expect(p.faceOnly).toBe(true);
    expect(p.modelComplexity).toBe(1);
    expect(p.faceTune.smileGain).toBeGreaterThan(WEBCAM_PROFILE_DESKTOP.faceTune.smileGain);
    expect(p.headLerp).toBeLessThan(WEBCAM_PROFILE_DESKTOP.headLerp);
    expect(p.videoConstraints.width).toEqual({ ideal: 640 });
  });

  it('webcamBody=1 re-enables pose/hands on headset', () => {
    const p = resolveWebcamCamProfile({
      isHeadset: true,
      search: '?webcamBody=1&remoteLog=1',
    });
    expect(p.id).toBe('headset');
    expect(p.faceOnly).toBe(false);
    expect(p.poseDampener).toBe(WEBCAM_PROFILE_HEADSET.poseDampener);
  });

  it('webcamFaceOnly=1 forces face-only on desktop', () => {
    const p = resolveWebcamCamProfile({
      isHeadset: false,
      search: '?webcamFaceOnly=1',
    });
    expect(p.id).toBe('desktop');
    expect(p.faceOnly).toBe(true);
  });

  it('webcamDesktopProfile=1 forces desktop even when headset', () => {
    const p = resolveWebcamCamProfile({
      isHeadset: true,
      search: '?webcamDesktopProfile=1',
    });
    expect(p.id).toBe('desktop');
    expect(p.faceOnly).toBe(false);
  });
});
