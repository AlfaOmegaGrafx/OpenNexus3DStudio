import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
  companionFromHandoff,
  emptyLabContinuitySnapshot,
  getLabContinuityClientId,
  getLabContinuityRoom,
  mergeLabContinuitySnapshot,
  keepLocalClothingSettings,
  sanitizeContinuityUrl,
  shouldApplyRemoteSnapshot,
  stripClothingWorkspacesForContinuity,
  viewportFromLoadedSource,
  _resetLabContinuityForTests,
  DEFAULT_LAB_CONTINUITY_ROOM,
} from '../library/labContinuity.js';

describe('labContinuity', () => {
  beforeEach(() => {
    _resetLabContinuityForTests();
    localStorage.clear();
  });

  afterEach(() => {
    _resetLabContinuityForTests();
  });

  it('defaults room to lan', () => {
    expect(getLabContinuityRoom()).toBe(DEFAULT_LAB_CONTINUITY_ROOM);
  });

  it('strips __dev_dgx_proxy from asset URLs', () => {
    expect(sanitizeContinuityUrl('/__dev_dgx_proxy/api/v1/system/jobs/x/download')).toBe(
      '/api/v1/system/jobs/x/download',
    );
  });

  it('builds viewport from clothing auto_rig node (helper only — not auto-applied)', async () => {
    const { viewportFromClothingStore, clothingJobsFingerprint, _setLabContinuityPublishEnabledForTests } =
      await import('../library/labContinuity.js');
    _setLabContinuityPublishEnabledForTests(true);
    const clothing = {
      activeId: 'ws1',
      workspaces: [
        {
          id: 'ws1',
          project: {
            nodes: [
              {
                kind: 'auto_rigging',
                data: {
                  jobId: '5e1f752b-3f19-4ef7-b6cd-8f904ea919f1',
                  meshUrl: '/api/v1/system/jobs/5e1f752b-3f19-4ef7-b6cd-8f904ea919f1/download?asset=vrm',
                },
              },
            ],
          },
        },
      ],
    };
    expect(viewportFromClothingStore(clothing)?.jobId).toBe(
      '5e1f752b-3f19-4ef7-b6cd-8f904ea919f1',
    );
    expect(clothingJobsFingerprint(clothing)).toContain('auto_rigging:5e1f752b');
  });

  it('does not copy Clothing auto-rig into viewport on clothing publish', async () => {
    const {
      publishLabContinuity,
      _getLocalLabContinuitySnapshot,
      _setLabContinuityPublishEnabledForTests,
    } = await import('../library/labContinuity.js');
    _setLabContinuityPublishEnabledForTests(true);
    publishLabContinuity({
      clothing: {
        activeId: 'ws1',
        workspaces: [
          {
            id: 'ws1',
            project: {
              nodes: [
                {
                  kind: 'auto_rigging',
                  data: {
                    jobId: '5e1f752b-3f19-4ef7-b6cd-8f904ea919f1',
                    meshUrl: '/api/v1/system/jobs/5e1f752b-3f19-4ef7-b6cd-8f904ea919f1/download?asset=vrm',
                  },
                },
              ],
            },
          },
        ],
      },
    });
    const snap = _getLocalLabContinuitySnapshot();
    expect(snap.viewport?.jobId == null || snap.viewport.jobId === '').toBe(true);
  });

  it('sanitizes URLs (drops blob/file)', () => {
    expect(sanitizeContinuityUrl('https://x/y.vrm')).toBe('https://x/y.vrm');
    expect(sanitizeContinuityUrl('/__dev_dgx_proxy/a')).toBe('/a');
    expect(sanitizeContinuityUrl('blob:http://localhost/1')).toBeNull();
    expect(sanitizeContinuityUrl('file:///tmp/a.vrm')).toBeNull();
  });

  it('extracts jobId from download URLs', () => {
    const v = viewportFromLoadedSource(
      'https://api.example/api/v1/system/jobs/abc123/download',
    );
    expect(v.jobId).toBe('abc123');
    expect(v.meshUrl).toContain('abc123');
  });

  it('strips clothing workspaces without huge blobs', () => {
    const stripped = stripClothingWorkspacesForContinuity({
      activeId: 'ws_1',
      workspaces: [
        {
          id: 'ws_1',
          name: 'Job 1',
          project: {
            id: 'p1',
            name: 'Body+Cloth',
            templateId: 'krea_composable_avatar_body',
            nodes: [
              {
                id: 'n1',
                kind: 'text_to_image',
                data: {
                  prompt: 'hero',
                  jobId: 'job-1',
                  status: 'completed',
                  imageUrl: 'https://api/img.png',
                },
              },
            ],
            edges: [{ id: 'e1', source: 'a', target: 'b' }],
          },
        },
      ],
    });
    expect(stripped.activeId).toBe('ws_1');
    expect(stripped.workspaces[0].project.nodes[0].data.jobId).toBe('job-1');
    expect(stripped.workspaces[0].project.nodes[0].data.prompt).toBe('hero');
  });

  it('keeps image options and the clothing list across a refresh snapshot', () => {
    const stripped = stripClothingWorkspacesForContinuity({
      activeId: 'ws_1',
      workspaces: [
        {
          id: 'ws_1',
          project: {
            id: 'p1',
            templateId: 'krea_composable_avatar_body',
            data: { clothingText: 'jacket\nboots', headJobId: 'head-9' },
            nodes: [
              {
                id: 'img',
                kind: 'text_to_image',
                data: {
                  promptOptions: { character_gender: 'male', head_track: 'none' },
                  modelPreference: 'krea2_turbo_text_to_image',
                },
              },
            ],
          },
        },
      ],
    });
    const node = stripped.workspaces[0].project.nodes[0].data;
    expect(node.promptOptions).toEqual({ character_gender: 'male', head_track: 'none' });
    expect(node.modelPreference).toBe('krea2_turbo_text_to_image');
    expect(stripped.workspaces[0].project.data.clothingText).toBe('jacket\nboots');
    expect(stripped.workspaces[0].project.data.headJobId).toBe('head-9');

    const withGarment = stripClothingWorkspacesForContinuity({
      activeId: 'ws_1',
      workspaces: [
        {
          id: 'ws_1',
          project: {
            id: 'p1',
            nodes: [
              {
                id: 'cloth',
                kind: 'appearance_clothing',
                data: {
                  results: [
                    {
                      label: 'chrome coat',
                      objectName: 'studio_bc_coat',
                      appearance_slot: 'Chest',
                      traitUrl: '/api/v1/system/jobs/rig-1/download',
                      meshUrl: '/api/v1/system/jobs/mesh-1/download',
                    },
                  ],
                },
              },
            ],
          },
        },
      ],
    });
    const keptResult = withGarment.workspaces[0].project.nodes[0].data.results[0];
    expect(keptResult.label).toBe('chrome coat');
    expect(keptResult.objectName).toBe('studio_bc_coat');
    expect(keptResult.traitUrl).toContain('rig-1');
    expect(keptResult.meshUrl).toContain('mesh-1');

    const kept = keepLocalClothingSettings(
      {
        activeId: 'ws_1',
        workspaces: [
          {
            id: 'ws_1',
            project: {
              templateId: 'krea_composable_avatar_body',
              data: {},
              nodes: [{ id: 'img', kind: 'text_to_image', data: { jobId: 'job-2' } }],
            },
          },
        ],
      },
      {
        workspaces: [
          {
            id: 'ws_1',
            project: {
              data: { clothingText: 'jacket\nboots' },
              nodes: [
                {
                  id: 'img',
                  kind: 'text_to_image',
                  data: { promptOptions: { character_gender: 'female', head_track: 'both' } },
                },
              ],
            },
          },
        ],
      },
    );
    expect(kept.workspaces[0].project.data.clothingText).toBe('jacket\nboots');
    expect(kept.workspaces[0].project.nodes[0].data.promptOptions.head_track).toBe('both');
    expect(kept.workspaces[0].project.nodes[0].data.jobId).toBe('job-2');
  });

  it('builds companion slice from persistable handoff', () => {
    const slice = companionFromHandoff({
      vrm: { source: 'url', url: 'https://cdn/a.vrm' },
      personalityContext: { rolePrompt: 'be kind', title: 'Galatea' },
    });
    expect(slice.vrmUrl).toBe('https://cdn/a.vrm');
    expect(slice.rolePrompt).toBe('be kind');
    expect(
      companionFromHandoff({ vrm: { source: 'url', url: 'blob:x' } }),
    ).toBeNull();
  });

  it('merges partial snapshots', () => {
    const base = emptyLabContinuitySnapshot();
    const merged = mergeLabContinuitySnapshot(
      { viewport: { jobId: 'j1', meshUrl: null, label: null } },
      base,
    );
    expect(merged.viewport.jobId).toBe('j1');
    expect(merged.clientId).toBe(getLabContinuityClientId());
  });

  it('applies only newer remote snapshots', () => {
    const older = {
      updatedAt: new Date(Date.now() - 60_000).toISOString(),
      clientId: 'other',
    };
    const local = { updatedAt: new Date().toISOString() };
    expect(shouldApplyRemoteSnapshot(older, local)).toBe(false);
    const newer = {
      updatedAt: new Date(Date.now() + 1000).toISOString(),
      clientId: 'other',
    };
    expect(shouldApplyRemoteSnapshot(newer, local)).toBe(true);
  });
});
