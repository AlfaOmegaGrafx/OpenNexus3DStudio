import { describe, it, expect } from 'vitest';
import {
  normalizeObjectName,
  slugifyObjectName,
  buildTaskDisplayName,
  resolveObjectNameFromJob,
  objectNameFromFilename,
  resolveCarriedObjectName,
  requireObjectNameFromOptions,
} from '../library/objectNameUtils.js';

describe('objectNameUtils', () => {
  it('normalizeObjectName trims and caps length', () => {
    expect(normalizeObjectName('  Dragon   Knight  ')).toBe('Dragon Knight');
    expect(normalizeObjectName('')).toBeNull();
    expect(normalizeObjectName('x'.repeat(80))?.length).toBe(64);
  });

  it('slugifyObjectName produces RP1-safe stems', () => {
    expect(slugifyObjectName('Dragon Knight')).toBe('Dragon_Knight');
  });

  it('buildTaskDisplayName prefers object name', () => {
    expect(buildTaskDisplayName('image-to-3d', 'Desk Lamp', 'ignored')).toBe('Desk Lamp');
  });

  it('buildTaskDisplayName prefers prompt subject words over type prefix', () => {
    const prompt = 'urban washed blue graphic sweatshirt';
    expect(buildTaskDisplayName('text-to-image', null, prompt)).toBe(prompt);
    expect(buildTaskDisplayName('image-to-3d', '202609', null)).toBe('Body mesh');
    expect(buildTaskDisplayName('auto-rigging', 'API job', '')).toBe('Rigged body');
  });

  it('resolveObjectNameFromJob reads inputs and metadata', () => {
    expect(
      resolveObjectNameFromJob({
        inputs: { object_name: 'Hero' },
        metadata: {},
      }),
    ).toBe('Hero');
    expect(
      resolveObjectNameFromJob({
        inputs: { world_name: 'Bedroom' },
        metadata: {},
      }),
    ).toBe('Bedroom');
  });

  it('objectNameFromFilename strips extension', () => {
    expect(objectNameFromFilename('dragon_knight.png')).toBe('dragon knight');
  });

  it('resolveCarriedObjectName prefers options and skips type+prompt labels', () => {
    expect(
      resolveCarriedObjectName({
        type: 'text-to-image',
        options: { object_name: 'Eagle Knight' },
        name: 'Text To Image - Create a warrior…',
      }),
    ).toBe('Eagle Knight');
    expect(
      resolveCarriedObjectName({
        type: 'image-to-3d',
        name: 'Image To 3d - a fox',
        options: {},
      }),
    ).toBeNull();
    expect(
      resolveCarriedObjectName({
        type: 'image-to-3d',
        name: 'Fox',
        options: {},
      }),
    ).toBe('Fox');
  });

  it('requireObjectNameFromOptions throws when missing', () => {
    expect(() => requireObjectNameFromOptions({})).toThrow(/required/i);
    expect(requireObjectNameFromOptions({ object_name: ' Hero ' })).toBe('Hero');
  });
});
