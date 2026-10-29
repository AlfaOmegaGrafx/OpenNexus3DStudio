import { describe, it, expect, beforeEach } from 'vitest';
import {
  inferMediaPipeFaceWeightRecord,
  resetWebcamFaceNeutralBaseline,
  WEBCAM_FACE_TUNE_DESKTOP,
  WEBCAM_FACE_TUNE_HEADSET,
} from '../library/webcamFaceWeightInference.js';
import { inferVRMMorphTargets } from '../library/xrExpressionTrackingDriver.js';

function makeLm(n = 478) {
  const lm = Array.from({ length: n }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  // Closed mouth (13 upper, 14 lower) — modest gap vs eye width.
  lm[13] = { x: 0.5, y: 0.49, z: 0 };
  lm[14] = { x: 0.5, y: 0.51, z: 0 };
  lm[61] = { x: 0.42, y: 0.5, z: 0 };
  lm[291] = { x: 0.58, y: 0.5, z: 0 };
  lm[133] = { x: 0.45, y: 0.4, z: 0 };
  lm[362] = { x: 0.55, y: 0.4, z: 0 };
  return lm;
}

/** Closed smile: corners raised (lower Y), lips still nearly closed, mouth wider. */
function makeSmileLm() {
  const lm = makeLm();
  lm[13] = { x: 0.5, y: 0.492, z: 0 };
  lm[14] = { x: 0.5, y: 0.508, z: 0 };
  lm[61] = { x: 0.38, y: 0.47, z: 0 };
  lm[291] = { x: 0.62, y: 0.47, z: 0 };
  return lm;
}

/** Real open mouth: large 13–14 gap. */
function makeOpenMouthLm() {
  const lm = makeLm();
  lm[13] = { x: 0.5, y: 0.46, z: 0 };
  lm[14] = { x: 0.5, y: 0.56, z: 0 };
  return lm;
}

function faceRig(mouthY = 0.45) {
  return {
    eye: { l: 0.95, r: 0.95 },
    brow: 0.05,
    // Kalidokit often elevates mouth.y on smile — must not drive jaw/aa.
    mouth: { y: mouthY, shape: {} },
    pupil: { x: 0, y: 0 },
  };
}

function calibrate(lm, rig, tune) {
  for (let i = 0; i < 30; i++) inferMediaPipeFaceWeightRecord(lm, rig, null, tune);
}

describe('inferMediaPipeFaceWeightRecord', () => {
  beforeEach(() => {
    resetWebcamFaceNeutralBaseline();
  });

  it('returns empty during neutral capture window', () => {
    const lm = makeLm();
    expect(inferMediaPipeFaceWeightRecord(lm, faceRig())).toEqual({});
  });

  it('neutral face has low smile after calibration', () => {
    const lm = makeLm();
    const rig = faceRig(0.2);
    calibrate(lm, rig, WEBCAM_FACE_TUNE_DESKTOP);
    const rec = inferMediaPipeFaceWeightRecord(lm, rig, null, WEBCAM_FACE_TUNE_DESKTOP);
    expect(rec.lip_corner_puller_left ?? 0).toBeLessThan(0.15);
    expect(rec.lip_corner_puller_right ?? 0).toBeLessThan(0.15);
  });

  it('returns empty object when landmarks are missing', () => {
    expect(inferMediaPipeFaceWeightRecord(null, null)).toEqual({});
  });

  it('closed smile raises corners without large jaw_drop (Kalidokit mouth.y ignored)', () => {
    const neutral = makeLm();
    const smile = makeSmileLm();
    const rigSmile = faceRig(0.55);
    calibrate(neutral, faceRig(0.2), WEBCAM_FACE_TUNE_DESKTOP);
    const rec = inferMediaPipeFaceWeightRecord(smile, rigSmile, null, WEBCAM_FACE_TUNE_DESKTOP);
    expect(rec.lip_corner_puller_left).toBeGreaterThan(0.25);
    expect(rec.lip_corner_puller_right).toBeGreaterThan(0.25);
    expect(rec.jaw_drop ?? 0).toBeLessThan(0.12);
    expect(rec.lips_toward ?? 0).toBeLessThan(0.08);
    expect(rec.lip_pressor_left ?? 0).toBeGreaterThan(0.1);
  });

  it('closed smile does not map to wide-open aa/ee visemes', () => {
    const neutral = makeLm();
    const smile = makeSmileLm();
    calibrate(neutral, faceRig(0.2), WEBCAM_FACE_TUNE_DESKTOP);
    const rec = inferMediaPipeFaceWeightRecord(smile, faceRig(0.55), null, WEBCAM_FACE_TUNE_DESKTOP);
    const vis = inferVRMMorphTargets(rec);
    expect(vis.aa).toBeLessThan(0.18);
    expect(vis.ee).toBeLessThan(0.35);
  });

  it('open mouth still drives jaw_drop', () => {
    const neutral = makeLm();
    const open = makeOpenMouthLm();
    calibrate(neutral, faceRig(0.2), WEBCAM_FACE_TUNE_DESKTOP);
    const rec = inferMediaPipeFaceWeightRecord(open, faceRig(0.2), null, WEBCAM_FACE_TUNE_DESKTOP);
    expect(rec.jaw_drop).toBeGreaterThan(0.35);
    const vis = inferVRMMorphTargets(rec);
    expect(vis.aa).toBeGreaterThan(0.2);
  });

  it('headset tune boosts smile vs desktop on the same landmarks', () => {
    const neutral = makeLm();
    const smile = makeSmileLm();
    // Mild corner raise so neither tune saturates at 1.
    smile[61] = { x: 0.41, y: 0.488, z: 0 };
    smile[291] = { x: 0.59, y: 0.488, z: 0 };
    calibrate(neutral, faceRig(0.2), WEBCAM_FACE_TUNE_DESKTOP);
    const desk = inferMediaPipeFaceWeightRecord(smile, faceRig(0.3), null, WEBCAM_FACE_TUNE_DESKTOP);
    resetWebcamFaceNeutralBaseline();
    calibrate(neutral, faceRig(0.2), WEBCAM_FACE_TUNE_HEADSET);
    const head = inferMediaPipeFaceWeightRecord(smile, faceRig(0.3), null, WEBCAM_FACE_TUNE_HEADSET);
    expect(desk.lip_corner_puller_left).toBeGreaterThan(0.05);
    expect(desk.lip_corner_puller_left).toBeLessThan(0.98);
    expect(head.lip_corner_puller_left).toBeGreaterThan(desk.lip_corner_puller_left);
  });
});
