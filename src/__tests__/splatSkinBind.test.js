import { describe, expect, it } from 'vitest';
import { bindPointsToVertices } from '../library/splatSkinBind.js';

describe('bindPointsToVertices', () => {
  it('copies the nearest vertex bone and weight', () => {
    const vertices = new Float32Array([
      0, 0, 0,
      10, 0, 0,
    ]);
    const bones = new Uint16Array([
      2, 0, 0, 0,
      7, 0, 0, 0,
    ]);
    const weights = new Float32Array([
      1, 0, 0, 0,
      1, 0, 0, 0,
    ]);
    const bound = bindPointsToVertices(new Float32Array([0.2, 0, 0]), vertices, bones, weights);
    expect(bound.bones[0]).toBe(2);
    expect(bound.weights[0]).toBeCloseTo(1);
    const other = bindPointsToVertices(new Float32Array([9.5, 0, 0]), vertices, bones, weights);
    expect(other.bones[0]).toBe(7);
  });

  it('keeps four weights and makes them sum to 1', () => {
    const vertices = new Float32Array([0, 1, 0]);
    const bones = new Uint16Array([1, 4, 9, 3]);
    const weights = new Float32Array([1, 1, 1, 1]);
    const bound = bindPointsToVertices(new Float32Array([0, 1.1, 0]), vertices, bones, weights);
    expect(Array.from(bound.bones.slice(0, 4))).toEqual([1, 4, 9, 3]);
    const sum = bound.weights[0] + bound.weights[1] + bound.weights[2] + bound.weights[3];
    expect(sum).toBeCloseTo(1);
  });

  it('drops a bone index Spark cannot store', () => {
    const vertices = new Float32Array([0, 0, 0]);
    const bones = new Uint16Array([300, 2, 0, 0]);
    const weights = new Float32Array([0.5, 0.5, 0, 0]);
    const bound = bindPointsToVertices(new Float32Array([0, 0, 0]), vertices, bones, weights);
    expect(bound.bones[0]).toBe(0);
    expect(bound.weights[0]).toBe(0);
    expect(bound.bones[1]).toBe(2);
    expect(bound.weights[1]).toBeCloseTo(1);
  });

  it('gives an empty mesh a single full weight', () => {
    const bound = bindPointsToVertices(
      new Float32Array([1, 2, 3]),
      new Float32Array(0),
      new Uint16Array(0),
      new Float32Array(0),
    );
    expect(bound.weights[0]).toBe(1);
    expect(bound.bones[0]).toBe(0);
  });
});
