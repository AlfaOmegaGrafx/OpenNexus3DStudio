import { describe, expect, it } from 'vitest';
import { studioImageUrlThatLoads } from '../library/studioCardPreview.js';

const dead = '/api/v1/system/jobs/dead-job/download';
const live = '/api/v1/system/jobs/live-job/download';

describe('studioImageUrlThatLoads', () => {
  it('keeps a download whose job is still completed', () => {
    const tasks = [{ status: 'completed', type: 'image-edit', job_id: 'live-job', prompt: 'other' }];
    expect(studioImageUrlThatLoads(live, { tasks })).toBe(live);
  });

  it('uses the newest text-to-image whose prompt starts with the card label', () => {
    const tasks = [
      {
        status: 'completed',
        type: 'text-to-image',
        job_id: 'older',
        prompt: 'chrome acid green circuit-print techno gloves, first',
        completedAt: '2026-10-24T00:00:00.000Z',
      },
      {
        status: 'completed',
        type: 'text-to-image',
        job_id: 'newer',
        prompt: 'chrome acid green circuit-print techno gloves, second',
        completedAt: '2026-10-26T04:35:04.000Z',
      },
    ];
    expect(
      studioImageUrlThatLoads(dead, {
        label: 'chrome acid green circuit-print techno gloves',
        tasks,
      }),
    ).toBe('/api/v1/system/jobs/newer/download');
  });

  it('does not request a job download that is no longer completed', () => {
    const tasks = [{ status: 'completed', type: 'text-to-image', job_id: 'other', prompt: 'unrelated picture' }];
    expect(studioImageUrlThatLoads(dead, { label: 'short black locs with cyan tips', tasks })).toBeNull();
  });

  it('keeps the stored URL until the task list has loaded', () => {
    expect(studioImageUrlThatLoads(dead, { tasks: [] })).toBe(dead);
  });
});
