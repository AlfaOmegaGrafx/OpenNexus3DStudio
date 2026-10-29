import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  TASK_MESH_CARD_MAX_BYTES,
  TASK_MESH_CARD_TOO_LARGE_MESSAGE,
  taskMeshCardUrlCandidates,
} from '../components/TaskMeshPreview.jsx';

const SRC = resolve(__dirname, '../components/TaskMeshPreview.jsx');

describe('TaskMeshPreview card size cap + preview GLB', () => {
  it('caps cards at 160 MB (lite rigs ~118 MB VRM / ~87 MB GLB fit)', () => {
    expect(TASK_MESH_CARD_MAX_BYTES).toBe(160 * 1024 * 1024);
    expect(118_800_052).toBeLessThan(TASK_MESH_CARD_MAX_BYTES);
    expect(600 * 1024 * 1024).toBeGreaterThan(TASK_MESH_CARD_MAX_BYTES);
  });

  it('keeps the too-large message and no longer hardcodes 80 MB', () => {
    expect(TASK_MESH_CARD_TOO_LARGE_MESSAGE).toBe(
      'Rigged file is too large for this card. Use Open in viewport.',
    );
    const src = readFileSync(SRC, 'utf8');
    expect(src).not.toMatch(/80\s*\*\s*1024\s*\*\s*1024/);
    expect(src).toMatch(/bytes > TASK_MESH_CARD_MAX_BYTES/);
  });

  it('rigged VRM job download tries the skinned preview GLB first', () => {
    expect(taskMeshCardUrlCandidates('/api/v1/system/jobs/j1/download?asset=vrm')).toEqual([
      '/api/v1/system/jobs/j1/download?asset=glb&preview=1',
      '/api/v1/system/jobs/j1/download?asset=vrm',
    ]);
  });

  it('preferPreview (rigged / bone-toggle cards) puts preview first for bare job URLs', () => {
    expect(
      taskMeshCardUrlCandidates('/api/v1/system/jobs/j2/download', { preferPreview: true }),
    ).toEqual([
      '/api/v1/system/jobs/j2/download?asset=glb&preview=1',
      '/api/v1/system/jobs/j2/download',
    ]);
  });

  it('plain mesh cards keep the original first, preview only as fallback', () => {
    expect(taskMeshCardUrlCandidates('/api/v1/system/jobs/j3/download')).toEqual([
      '/api/v1/system/jobs/j3/download',
      '/api/v1/system/jobs/j3/download?asset=glb&preview=1',
    ]);
  });

  it('already-preview URLs and non-job URLs are left alone', () => {
    const pv = '/api/v1/system/jobs/j4/download?asset=glb&preview=1';
    expect(taskMeshCardUrlCandidates(pv)).toEqual([pv]);
    expect(taskMeshCardUrlCandidates('/outputs/meshes/a.glb')).toEqual(['/outputs/meshes/a.glb']);
    expect(taskMeshCardUrlCandidates('/api/v1/system/jobs/j5/download?asset=fbx')).toEqual([
      '/api/v1/system/jobs/j5/download?asset=fbx',
    ]);
    expect(taskMeshCardUrlCandidates(null)).toEqual([]);
  });
});
