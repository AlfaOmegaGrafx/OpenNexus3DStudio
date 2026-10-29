import { describe, expect, it } from 'vitest';
import { warpSplatOntoSkeleton } from '../library/splatRigAlign.js';

describe('warpSplatOntoSkeleton', () => {
  it('lifts low arms onto the hands and turns the face forward', () => {
    const points = new Float32Array([
      0.08, 0.9, 0,
      0, 0, 0,
      0, 0.2, 0.8,
      0, 0.2, -0.8,
      0, 0.55, 0,
      0, 0.02, 0.72,
      0, 0.02, -0.72,
    ]);
    const skeleton = {
      head: [0, 1.6, 0.02],
      feet: [0, 0, 0],
      leftHand: [-0.7, 1.4, 0],
      rightHand: [0.7, 1.4, 0],
      forward: [0, 0, 1],
    };
    const out = warpSplatOntoSkeleton(points, skeleton);
    const head = [out[0], out[1], out[2]];
    const hands = [
      [out[6], out[7], out[8]],
      [out[9], out[10], out[11]],
    ].sort((a, b) => a[0] - b[0]);
    expect(head[1]).toBeGreaterThan(1.4);
    expect(Math.abs(head[0])).toBeLessThan(0.15);
    expect(hands[0][1]).toBeGreaterThan(1.1);
    expect(hands[1][1]).toBeGreaterThan(1.1);
    expect(hands[0][0]).toBeLessThan(-0.4);
    expect(hands[1][0]).toBeGreaterThan(0.4);
    const drips = [
      [out[15], out[16], out[17]],
      [out[18], out[19], out[20]],
    ];
    for (const drip of drips) {
      expect(Math.abs(drip[0])).toBeGreaterThan(0.4);
      expect(Math.abs(drip[1] - 1.4)).toBeLessThan(0.08);
    }
    const chest = out[13];
    expect(chest).toBeGreaterThan(0.5);
    expect(chest).toBeLessThan(head[1] - 0.2);
  });

  it('turns a feet-up cloud so the head is up and the arms meet the hands', () => {
    const points = new Float32Array([
      0.04, 0.92, 0,
      -0.04, 0.9, 0,
      0, 0.06, 0.05,
      0.72, 0.08, 0,
      -0.72, 0.08, 0,
      0, 0.45, 0,
    ]);
    const skeleton = {
      head: [0, 1.6, 0.02],
      feet: [0, 0, 0],
      leftHand: [-0.7, 1.4, 0],
      rightHand: [0.7, 1.4, 0],
      forward: [0, 0, 1],
    };
    const out = warpSplatOntoSkeleton(points, skeleton);
    const feet = [out[1], out[4]];
    const head = out[7];
    const arms = [out[10], out[13]];
    expect(head).toBeGreaterThan(1.4);
    expect(feet[0]).toBeLessThan(0.3);
    expect(feet[1]).toBeLessThan(0.3);
    expect(arms[0]).toBeGreaterThan(1.1);
    expect(arms[1]).toBeGreaterThan(1.1);
  });
});
