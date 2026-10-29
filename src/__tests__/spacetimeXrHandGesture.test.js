import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  evaluatePalmFistFirstPerson,
  SpacetimeXrPalmFist,
} from '../library/spacetimeXrHandGesture.js';

function fistPose() {
  return {
    wrist: new THREE.Vector3(0, 0, 0),
    indexMeta: new THREE.Vector3(0.02, 0.05, 0),
    pinkyMeta: new THREE.Vector3(-0.02, 0.05, 0),
    tips: [
      new THREE.Vector3(0.01, 0.04, 0.01),
      new THREE.Vector3(0, 0.045, 0.01),
      new THREE.Vector3(-0.01, 0.04, 0.01),
      new THREE.Vector3(-0.015, 0.035, 0.01),
    ],
    cameraPos: new THREE.Vector3(0, 0, 0.4),
    cameraForward: new THREE.Vector3(0, 0, -1),
  };
}

describe('evaluatePalmFistFirstPerson', () => {
  it('accepts a closed palm held in front of the face', () => {
    expect(evaluatePalmFistFirstPerson(fistPose())).toBe(true);
  });

  it('rejects an open hand', () => {
    const pose = fistPose();
    pose.tips = pose.tips.map((tip) => tip.clone().setY(0.18));
    expect(evaluatePalmFistFirstPerson(pose)).toBe(false);
  });

  it('rejects a palm facing away from the headset', () => {
    const pose = fistPose();
    pose.cameraPos.set(0, 0, -0.4);
    pose.cameraForward.set(0, 0, 1);
    expect(evaluatePalmFistFirstPerson(pose)).toBe(false);
  });
});

describe('SpacetimeXrPalmFist', () => {
  it('fires once after the gesture holds, then waits for a release', () => {
    const gesture = new SpacetimeXrPalmFist();
    let fires = 0;
    for (let i = 0; i < 12; i += 1) {
      if (gesture.consume(true)) fires += 1;
    }
    expect(fires).toBe(1);
    expect(gesture.consume(false)).toBe(false);
    let second = 0;
    for (let i = 0; i < 8; i += 1) {
      if (gesture.consume(true)) second += 1;
    }
    expect(second).toBe(1);
  });
});
