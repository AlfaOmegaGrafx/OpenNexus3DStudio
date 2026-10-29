import { describe, expect, it, vi } from 'vitest';
import { garmentNameFromCompletion, suggestGarmentName } from '../library/garmentNameSuggestion.js';

describe('garment name suggestion', () => {
  it('reads the first line of a vision reply', () => {
    expect(garmentNameFromCompletion({
      choices: [{ message: { content: '"long black coat"\nextra' } }],
    })).toBe('long black coat');
  });

  it('returns a name from the picture service', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'silver visor' } }] }),
    }));
    const name = await suggestGarmentName('https://example.com/visor.png', fetchImpl);
    expect(name).toBe('silver visor');
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('returns an empty name when the picture cannot be read', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false }));
    expect(await suggestGarmentName('https://example.com/visor.png', fetchImpl)).toBe('');
    expect(await suggestGarmentName('', fetchImpl)).toBe('');
  });
});
