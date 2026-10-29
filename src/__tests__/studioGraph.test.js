import { describe, it, expect } from 'vitest';
import {
  createKreaTrellisTemplate,
  createKreaMageTrellisTemplate,
  createKreaTrellisMultiviewTemplate,
  createKreaComposableAvatarBodyTemplate,
  getPromptText,
  setPromptText,
  getEditPrompt,
  setEditPrompt,
  setClothingEditPrompt,
  getClothingText,
  setClothingText,
  getTextToImagePromptOptions,
  setTextToImagePromptOptions,
  getUpstreamNode,
  getRunnablePipelineOrder,
  groupNodesByStage,
  toReactFlowElements,
  STUDIO_NODE_KINDS,
  updateNode,
  recoverInterruptedStudioNodes,
  clearStaleStudioInFlightNodes,
  studioProjectHasInFlightWork,
  studioClothedPreviewOwed,
  getStudioInFlightStatusMessage,
  getStudioRefreshBannerMessage,
  getStudioStickyBannerMessage,
  studioBannerByWorkspace,
  studioStatusClock,
  studioStatusProgressBoard,
  hydrateStudioImageFromTasks,
  clothingCardPromptName,
  hydrateStudioClothingFromTasks,
  studioClothingObjectName,
  hydrateStudioProjectFromTasks,
  reconcileStudioChainArtifacts,
  healStudioWorkspaceChain,
  studioClothingObjectName,
  bindProjectToWorkspace,
  getStudioWorkspaceId,
  pickWorkspaceScopedTask,
  formatStudioNodeTiming,
  formatStudioGarbedTiming,
  applyStudioTemplate,
  migrateStudioProject,
  healStudioGraphLayout,
  createStudioWorkspace,
  createDefaultWorkspaceStore,
  updateWorkspaceProject,
  getActiveWorkspace,
  isStudioEdgePending,
  getStudioNodeDisplayStatus,
  nodeHasStudioArtifact,
  getClothingProgress,
  isStudioNodeSatisfied,
  clearClothingGarmentResult,
  clearStudioStageCardsForNewRun,
  setClothingLocked,
  clothingLockedCardSkipsRun,
  setClothingUploadedImage,
  setStudioImageLocked,
  setStudioImageUploaded,
  setStudioGarbedLocked,
  setStudioGarbedUploaded,
  setStudioStageLocked,
  setStudioMeshUploaded,
  setStudioRigUploaded,
  findClothingAccessoryIndex,
  setStudioFreshRunStart,
  getStudioFreshRunStartMs,
  filterTasksForStudioFreshRun,
} from '../library/studioGraph.js';
import { AUTO_RIG_MODES, TEMPLATE_RIG_MODEL_ID } from '../library/avatarPipelineCatalog.js';
import { gltfDocumentHasRig } from '../library/studioUploadStore.js';

describe('studioGraph', () => {
  it('creates locked Krea → TRELLIS.2 template with five stages (incl. auto-rig)', () => {
    const project = createKreaTrellisTemplate({ prompt: 'a red cube' });
    expect(project.templateId).toBe('krea_trellis2');
    expect(project.nodes).toHaveLength(5);
    expect(project.edges).toHaveLength(4);
    expect(getPromptText(project)).toBe('a red cube');

    const kinds = project.nodes.map((n) => n.kind);
    expect(kinds).toEqual([
      'text_prompt',
      'text_to_image',
      'image_to_3d',
      'auto_rigging',
      'export_asset',
    ]);

    const t2i = project.nodes.find((n) => n.kind === 'text_to_image');
    expect(t2i.data.modelPreference).toBe(
      STUDIO_NODE_KINDS.text_to_image.defaultModel,
    );
    expect(t2i.data.promptOptions.all_orthographic_views).toBe(false);
    const i23 = project.nodes.find((n) => n.kind === 'image_to_3d');
    expect(i23.data.modelPreference).toBe(
      STUDIO_NODE_KINDS.image_to_3d.defaultModel,
    );
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    expect(rig.data.modelPreference).toBe('skintokens_auto_rig');
  });

  it('creates Mage Edit template with image_edit between Krea and TRELLIS.2', () => {
    let project = createKreaMageTrellisTemplate({
      prompt: 'knight',
      editPrompt: 'remove background',
    });
    expect(project.templateId).toBe('krea_mage_pixel3dm');
    expect(project.nodes.map((n) => n.kind)).toEqual([
      'text_prompt',
      'text_to_image',
      'image_edit',
      'image_to_3d',
      'auto_rigging',
      'export_asset',
    ]);
    expect(getEditPrompt(project)).toBe('remove background');
    project = setEditPrompt(project, 'T-pose');
    expect(getEditPrompt(project)).toBe('T-pose');
    const edit = project.nodes.find((n) => n.kind === 'image_edit');
    expect(edit.data.modelPreference).toBe('mage_flow_edit_turbo');
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    expect(mesh.data.modelPreference).toBe('pixal3d_image_to_textured_mesh');
  });

  it('migrates legacy krea_mage_trellis2 id to krea_mage_pixel3dm', () => {
    let project = createKreaMageTrellisTemplate({ prompt: 'knight' });
    project = { ...project, templateId: 'krea_mage_trellis2' };
    project = migrateStudioProject(project);
    expect(project.templateId).toBe('krea_mage_pixel3dm');
  });

  it('creates separate multiview template with Pixal3D mesh model', () => {
    const project = createKreaTrellisMultiviewTemplate({ prompt: 'dragon knight' });
    expect(project.templateId).toBe('krea_trellis_multiview');
    const opts = getTextToImagePromptOptions(project);
    expect(opts.all_orthographic_views).toBe(true);
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    expect(mesh.data.modelPreference).toBe('pixal3d_image_to_textured_mesh');
  });

  it('creates composable body+clothing template with wrap rig and clothing node', () => {
    const project = createKreaComposableAvatarBodyTemplate({
      prompt: 'streetwear body',
      clothingText: 'red joggers, leather boots',
      headJobId: 'job123',
    });
    expect(project.templateId).toBe('krea_composable_avatar_body');
    expect(project.data.avatarSessionId).toBe('avatar_job123');
    expect(getClothingText(project)).toContain('red joggers');

    const pos = (kind) => project.nodes.find((n) => n.kind === kind)?.position;
    expect(pos('text_prompt')).toEqual({ x: 40, y: 40 });
    expect(pos('text_to_image')).toEqual({ x: 340, y: 220 });
    expect(pos('image_to_3d')).toEqual({ x: 640, y: 40 });
    expect(pos('auto_rigging')).toEqual({ x: 940, y: 40 });
    expect(pos('appearance_clothing')).toEqual({ x: 940, y: 460 });
    expect(pos('export_asset')).toEqual({ x: 1240, y: 40 });

    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    expect(mesh.data.modelPreference).toBe('pixal3d_image_to_textured_mesh');

    const kinds = project.nodes.map((n) => n.kind);
    expect(kinds).toEqual([
      'text_prompt',
      'text_to_image',
      'image_to_3d',
      'auto_rigging',
      'appearance_clothing',
      'export_asset',
    ]);

    const opts = getTextToImagePromptOptions(project);
    expect(opts.headless_body).toBe(true);
    expect(opts.t_pose).toBe(true);

    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    expect(rig.data.rigMode).toBe(AUTO_RIG_MODES.TEMPLATE_WRAP);
    expect(rig.data.modelPreference).toBe(TEMPLATE_RIG_MODEL_ID);
    expect(rig.data.humanoidTemplateId).toBe('humanoid');

    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    expect(clothing.data.accessories).toHaveLength(2);
    expect(clothing.data.accessories[0].appearance_slot).toBe('Legs');
    expect(clothing.data.accessories[1].appearance_slot).toBe('Shoes');
    expect(project.name).toBe('Body and Clothing');
    expect(clothing.label).toBe('Clothing Slot Fit');
    expect(project.nodes.find((n) => n.kind === 'export_asset').label).toBe('Open in Viewport');

    const clothExport = project.edges.find(
      (e) => e.source === clothing.id && e.target === project.nodes.find((n) => n.kind === 'export_asset').id,
    );
    expect(clothExport).toBeTruthy();
    expect(clothExport.sourceHandle).toBe('right');
    expect(clothExport.targetHandle).toBe('left');
    const rigCloth = project.edges.find(
      (e) => e.source === rig.id && e.target === clothing.id,
    );
    expect(rigCloth.sourceHandle).toBe('bottom');
    expect(rigCloth.targetHandle).toBe('left');

    expect(getRunnablePipelineOrder(project).map((n) => n.kind)).toEqual([
      'text_to_image',
      'image_to_3d',
      'auto_rigging',
      'appearance_clothing',
    ]);
  });

  it('setClothingText refreshes accessory slots', () => {
    let project = createKreaComposableAvatarBodyTemplate({ clothingText: '' });
    project = setClothingText(project, 'blue hoodie');
    expect(getClothingText(project)).toBe('blue hoodie');
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    expect(clothing.data.accessories[0].appearance_slot).toBe('Chest');
  });

  it('composable template prefills default clothing when clothingText omitted', () => {
    const project = createKreaComposableAvatarBodyTemplate();
    expect(getClothingText(project)).toContain('navy techwear hoodie');
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    expect(clothing.data.accessories.length).toBeGreaterThanOrEqual(5);
  });

  it('updates prompt on text_prompt node', () => {
    let project = createKreaTrellisTemplate();
    project = setPromptText(project, 'samurai helmet');
    expect(getPromptText(project)).toBe('samurai helmet');
  });

  it('resolves upstream for image_to_3d as text_to_image', () => {
    const project = createKreaTrellisTemplate();
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const upstream = getUpstreamNode(project, mesh.id);
    expect(upstream?.kind).toBe('text_to_image');
  });

  it('runnable order is text_to_image then image_to_3d then auto_rigging', () => {
    const project = createKreaTrellisTemplate();
    const order = getRunnablePipelineOrder(project);
    expect(order.map((n) => n.kind)).toEqual([
      'text_to_image',
      'image_to_3d',
      'auto_rigging',
    ]);
  });

  it('groups nodes into kanban stages', () => {
    const project = createKreaTrellisTemplate();
    const groups = groupNodesByStage(project);
    expect(groups.map((g) => g.id)).toEqual([
      'prompt',
      'image',
      'edit',
      'mesh',
      'rig',
      'export',
    ]);
    // Default TRELLIS.2 template has no image_edit node; edit stage is empty.
    expect(groups.find((g) => g.id === 'edit')?.nodes).toHaveLength(0);
    expect(groups.filter((g) => g.id !== 'edit').every((g) => g.nodes.length === 1)).toBe(true);
  });

  it('maps to React Flow elements', () => {
    const project = createKreaTrellisTemplate();
    const { nodes, edges } = toReactFlowElements(project);
    expect(nodes).toHaveLength(5);
    expect(edges).toHaveLength(4);
    expect(nodes[0].type).toBe('studio');
  });

  it('updateNode merges data without dropping fields', () => {
    const project = createKreaTrellisTemplate();
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    const next = updateNode(project, image.id, {
      status: 'completed',
      data: { imageUrl: '/api/v1/system/jobs/abc/download' },
    });
    const updated = next.nodes.find((n) => n.id === image.id);
    expect(updated.status).toBe('completed');
    expect(updated.data.modelPreference).toBe('krea2_turbo_text_to_image');
    expect(updated.data.imageUrl).toBe('/api/v1/system/jobs/abc/download');
    expect(updated.data.completedAt).toBeTruthy();
    expect(updated.data.startedAt).toBeTruthy();
    expect(formatStudioNodeTiming(updated)).toMatch(
      /^Started \d{2}-\d{2}-\d{4} \d{1,2}:\d{2}:\d{2} (AM|PM) (EDT|EST) • Completed \d{2}-\d{2}-\d{4} \d{1,2}:\d{2}:\d{2} (AM|PM) (EDT|EST)/,
    );
  });

  it('formatStudioNodeTiming matches OpenNexus Eastern mm-dd-yyyy stamps', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: {
        imageUrl: '/api/v1/system/jobs/abc/download',
        startedAt: '2026-06-18T20:41:54.127912-04:00',
        completedAt: '2026-06-18T20:42:10.127912-04:00',
      },
    });
    const line = formatStudioNodeTiming(project.nodes.find((n) => n.id === image.id));
    expect(line).toContain('Started 06-18-2026');
    expect(line).toContain('Completed 06-18-2026');
    expect(line).toMatch(/(EDT|EST)/);
    expect(line).toMatch(/\d+s elapsed/);
  });

  it('defaults text-to-image prompt options for mesh-ready framing', () => {
    const project = createKreaTrellisTemplate({ prompt: 'dragon knight' });
    const opts = getTextToImagePromptOptions(project);
    expect(opts.full_body).toBe(true);
    expect(opts.t_pose).toBe(true);
    expect(opts.remove_background).toBe(true);
    expect(opts.camera_view).toBe('front');
    expect(opts.all_orthographic_views).toBe(false);
  });

  it('recoverInterruptedStudioNodes clears orphaned running without job clock or artifacts', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    // Bypass updateNode timing so this is a true orphan (no startedAt / jobId / message).
    project = {
      ...project,
      nodes: project.nodes.map((n) =>
        n.id === image.id
          ? { ...n, status: 'running', data: { ...(n.data || {}) } }
          : n,
      ),
    };
    project = recoverInterruptedStudioNodes(project);
    expect(project.nodes.find((n) => n.kind === 'text_to_image').status).toBe('idle');
  });

  it('recoverInterruptedStudioNodes keeps running when jobId is in flight', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'running',
      data: { jobId: 'job-still-running', startedAt: '2026-09-11T15:00:00.000Z' },
    });
    project = recoverInterruptedStudioNodes(project);
    const node = project.nodes.find((n) => n.kind === 'text_to_image');
    expect(node.status).toBe('running');
    expect(node.data.jobId).toBe('job-still-running');
  });

  it('recoverInterruptedStudioNodes keeps running before jobId is stamped (mid-poll)', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x' });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    project = updateNode(project, mesh.id, {
      status: 'running',
      data: {
        startedAt: '2026-09-11T15:33:56.000Z',
        completedAt: null,
        statusMessage: 'Submitting studio_bc_body to mesh API…',
      },
    });
    project = recoverInterruptedStudioNodes(project);
    expect(project.nodes.find((n) => n.kind === 'image_to_3d').status).toBe('running');
  });

  it('studioProjectHasInFlightWork survives refresh when React runningById is gone', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x' });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    project = updateNode(project, mesh.id, {
      status: 'running',
      data: {
        startedAt: '2026-09-11T17:00:00.000Z',
        completedAt: null,
        statusMessage: 'Generating textured mesh…',
      },
    });
    project = recoverInterruptedStudioNodes(project);
    expect(studioProjectHasInFlightWork(project)).toBe(true);
    expect(getStudioInFlightStatusMessage(project)).toMatch(/Generating textured mesh/i);
  });


  it('sticky banner prefers in-flight wrap node over stale Image→3D statusById', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'x' });
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    project = updateNode(project, rig.id, {
      status: 'running',
      data: {
        startedAt: '2026-09-12T08:27:28.000Z',
        completedAt: null,
        statusMessage: 'Auto-rigging studio_bc_body with unirig_auto_rig (template_wrap)…',
      },
    });
    expect(studioProjectHasInFlightWork(project)).toBe(true);
    expect(
      getStudioStickyBannerMessage(
        project,
        'Building Standard Image to Textured 3D Mesh mesh…',
      ),
    ).toMatch(/template_wrap|Auto-rigging/i);
  });

  it('restores the status bar after a hard refresh from the saved project', () => {
    let project = createKreaTrellisTemplate({ prompt: 'cyberpunk' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: { imageUrl: '/api/v1/system/jobs/job-done/download', jobId: 'job-done' },
    });
    expect(getStudioRefreshBannerMessage(project)).toBe(
      'Image ready — review preview, then Generate mesh',
    );
    const running = updateNode(project, image.id, {
      status: 'running',
      data: { startedAt: '2026-10-23T03:09:02.000Z', statusMessage: 'Generating image…' },
    });
    expect(getStudioRefreshBannerMessage(running)).toMatch(/Generating image/i);
    expect(studioBannerByWorkspace({ activeId: 'ws-1', workspaces: [{ id: 'ws-1', project }] })).toEqual({
      'ws-1': 'Image ready — review preview, then Generate mesh',
    });
  });

  it('shows the clocked job line on the status board', () => {
    let project = createKreaTrellisTemplate({ prompt: 'cyberpunk' });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    project = updateNode(project, mesh.id, {
      status: 'failed',
      data: {
        jobId: 'e531ecae-ace5-4c3c-893c-2f96c4aa3ab3',
        startedAt: '2026-10-25T04:50:31.000Z',
        statusMessage: 'Timed out waiting for worker model load',
      },
    });
    const now = new Date('2026-10-25T05:05:48.000Z');
    expect(studioStatusClock(now)).toMatch(/^\d{1,2}:\d{2}:\d{2} (AM|PM)$/);
    const board = studioStatusProgressBoard(project, now);
    const [row, failed] = board.split('\n');
    expect(board.startsWith(studioStatusClock(now))).toBe(false);
    expect(row).toContain('Mesh');
    expect(row).toContain('failed');
    expect(row).toContain('e531ecae');
    expect(failed).toBe('  FAILED e531ecae Timed out waiting for worker model load');
  });

  it('keeps the status bar up while the fully clothed preview is still owed', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'cyberpunk' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: {
        imageUrl: '/api/v1/system/jobs/body-1/download',
        jobId: 'body-1',
      },
    });
    expect(studioClothedPreviewOwed(project)).toBe(true);
    expect(studioProjectHasInFlightWork(project)).toBe(true);
    expect(getStudioInFlightStatusMessage(project)).toBe('Generating fully clothed preview image…');
    project = updateNode(project, image.id, {
      data: { garbedImageUrl: '/api/v1/system/jobs/garbed-1/download' },
    });
    expect(studioClothedPreviewOwed(project)).toBe(false);
    expect(studioProjectHasInFlightWork(project)).toBe(false);
  });

  it('studioProjectHasInFlightWork is false when all nodes idle', () => {
    const project = createKreaTrellisTemplate({ prompt: 'x' });
    expect(studioProjectHasInFlightWork(project)).toBe(false);
  });

  it('clearStaleStudioInFlightNodes drops zombie running when job finished', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'x' });
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    project = updateNode(project, clothing.id, {
      status: 'running',
      data: {
        startedAt: '2026-09-13T00:04:00.000Z',
        completedAt: null,
        statusMessage: 'Clothing 1/6: Pixel3D mesh…',
        jobId: 'dead-job-1',
        results: [
          {
            label: 'baseball cap',
            appearance_slot: 'Head',
            jobId: 'dead-job-1',
            startedAt: '2026-09-13T00:04:00.000Z',
            status: 'running',
          },
        ],
      },
    });
    expect(studioProjectHasInFlightWork(project)).toBe(true);
    const now = Date.parse('2026-09-14T08:00:00.000Z');
    project = clearStaleStudioInFlightNodes(
      project,
      [{ job_id: 'dead-job-1', status: 'failed', result: { status: 'failed' } }],
      { now },
    );
    const node = project.nodes.find((n) => n.kind === 'appearance_clothing');
    expect(node.status).toBe('failed');
    expect(studioProjectHasInFlightWork(project)).toBe(false);
    expect(node.data.results[0].status).toBe('failed');
  });

  it('clearStaleStudioInFlightNodes keeps mid-poll running within grace', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x' });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const now = Date.parse('2026-09-14T08:00:00.000Z');
    project = updateNode(project, mesh.id, {
      status: 'running',
      data: {
        startedAt: new Date(now - 30_000).toISOString(),
        completedAt: null,
        statusMessage: 'Submitting…',
      },
    });
    project = clearStaleStudioInFlightNodes(project, [], { now });
    expect(project.nodes.find((n) => n.kind === 'image_to_3d').status).toBe('running');
  });

  it('clearStaleStudioInFlightNodes clears mid-poll running after grace', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x' });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const now = Date.parse('2026-09-14T08:00:00.000Z');
    // Bypass updateNode timing so startedAt stays old (zombie mid-poll).
    project = {
      ...project,
      nodes: project.nodes.map((n) =>
        n.id === mesh.id
          ? {
              ...n,
              status: 'running',
              data: {
                ...(n.data || {}),
                startedAt: new Date(now - 10 * 60_000).toISOString(),
                completedAt: null,
                statusMessage: 'Clothing 1/6: Pixel3D mesh…',
              },
            }
          : n,
      ),
    };
    project = clearStaleStudioInFlightNodes(project, [], { now });
    expect(project.nodes.find((n) => n.kind === 'image_to_3d').status).toBe('idle');
    expect(studioProjectHasInFlightWork(project)).toBe(false);
  });

  it('healStudioWorkspaceChain clears zombie clothing progress with terminal task', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'x' });
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    project = updateNode(project, clothing.id, {
      status: 'running',
      data: {
        startedAt: '2026-09-13T00:04:00.000Z',
        statusMessage: 'Clothing 1/6: Krea — baseball cap…',
        jobId: 'job-cap-1',
      },
    });
    project = healStudioWorkspaceChain(
      project,
      [{ job_id: 'job-cap-1', status: 'completed' }],
      { now: Date.parse('2026-09-14T08:00:00.000Z') },
    );
    expect(studioProjectHasInFlightWork(project)).toBe(false);
    expect(project.nodes.find((n) => n.kind === 'appearance_clothing').status).not.toBe(
      'running',
    );
  });

  it('recoverInterruptedStudioNodes does not clear re-run that still has prior meshUrl', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x' });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    project = updateNode(project, mesh.id, {
      status: 'running',
      data: {
        startedAt: '2026-09-11T16:00:00.000Z',
        completedAt: null,
        meshUrl: '/api/v1/system/jobs/old/download',
        statusMessage: 'Submitting…',
      },
    });
    project = recoverInterruptedStudioNodes(project);
    expect(project.nodes.find((n) => n.kind === 'image_to_3d').status).toBe('running');
  });

  it('recoverInterruptedStudioNodes completes stuck running when artifact already finished', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = {
      ...project,
      nodes: project.nodes.map((n) =>
        n.id === image.id
          ? {
              ...n,
              status: 'running',
              data: {
                ...(n.data || {}),
                imageUrl: '/api/v1/system/jobs/abc/download',
                startedAt: '2026-09-11T12:00:00.000Z',
                completedAt: '2026-09-11T12:01:00.000Z',
              },
            }
          : n,
      ),
    };
    project = recoverInterruptedStudioNodes(project);
    expect(project.nodes.find((n) => n.kind === 'text_to_image').status).toBe('completed');
  });

  it('formatStudioGarbedTiming shows Started/Completed for clothed preview', () => {
    const line = formatStudioGarbedTiming({
      data: {
        garbedStartedAt: '2026-06-18T20:41:54.127912-04:00',
        garbedCompletedAt: '2026-06-18T20:42:10.127912-04:00',
      },
    });
    expect(line).toMatch(/Started /);
    expect(line).toMatch(/Completed /);
    expect(line).toMatch(/elapsed/);
  });

  it('hydrateStudioImageFromTasks fills image from completed task', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, { data: { jobId: 'job-hydrate' } });
    project = hydrateStudioImageFromTasks(project, [
      {
        id: 't1',
        type: 'text-to-image',
        status: 'completed',
        job_id: 'job-hydrate',
        completedAt: '2026-08-06T01:00:00Z',
        result: { feature: 'text_to_image', mesh_url: '/api/v1/system/jobs/job-hydrate/download' },
      },
    ]);
    const hydrated = project.nodes.find((n) => n.kind === 'text_to_image');
    expect(hydrated.status).toBe('completed');
    expect(hydrated.data.imageUrl).toContain('job-hydrate');
    expect(hydrated.data.jobId).toBe('job-hydrate');
    expect(hydrated.data.completedAt).toBe('2026-08-06T01:00:00.000Z');
  });

  it('hydrate does not bind an unrelated newest mesh (e.g. yesterday fox)', () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'mannequin',
      projectName: 'studio_mannequin',
    });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    project = updateNode(project, mesh.id, {
      status: 'idle',
      data: { objectName: 'studio_mannequin', meshUrl: null, jobId: null },
    });

    project = hydrateStudioProjectFromTasks(project, [
      {
        id: 't-fox',
        type: 'image-to-3d',
        status: 'completed',
        job_id: 'job-fox',
        completedAt: '2026-08-05T12:00:00Z',
        options: { object_name: 'fox_character' },
        result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-fox/download' },
      },
    ]);

    const after = project.nodes.find((n) => n.kind === 'image_to_3d');
    expect(after.status).toBe('idle');
    expect(after.data?.meshUrl || null).toBeNull();
  });

  it('hydrate keeps an existing chain meshUrl instead of replacing it', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'body' });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    project = updateNode(project, mesh.id, {
      status: 'idle',
      data: {
        objectName: 'mannequin_body',
        meshUrl: '/api/v1/system/jobs/job-mannequin/download',
      },
    });

    project = hydrateStudioProjectFromTasks(project, [
      {
        id: 't-fox',
        type: 'image-to-3d',
        status: 'completed',
        job_id: 'job-fox',
        options: { object_name: 'fox_character' },
        result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-fox/download' },
      },
    ]);

    const after = project.nodes.find((n) => n.kind === 'image_to_3d');
    expect(after.status).toBe('completed');
    expect(after.data.meshUrl).toContain('job-mannequin');
  });

  it('reconcile keeps wrap artifacts even when mesh lineage looks stale', () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'body',
      projectName: 'mannequin_body',
    });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: {
        objectName: 'mannequin_body',
        jobId: 'job-mannequin',
        meshUrl: '/api/v1/system/jobs/job-mannequin/download',
      },
    });
    project = updateNode(project, rig.id, {
      status: 'completed',
      data: {
        objectName: 'mannequin_body',
        jobId: 'job-fox-wrap',
        meshUrl: '/api/v1/system/jobs/job-fox-wrap/download',
        inputMeshJobId: 'job-fox',
        inputMeshUrl: '/api/v1/system/jobs/job-fox/download',
      },
    });

    project = reconcileStudioChainArtifacts(project, [
      {
        id: 't-mesh',
        type: 'image-to-3d',
        status: 'completed',
        job_id: 'job-mannequin',
        options: { object_name: 'mannequin_body' },
        result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-mannequin/download' },
      },
      {
        id: 't-fox-wrap',
        type: 'auto-rigging',
        status: 'completed',
        job_id: 'job-fox-wrap',
        options: { object_name: 'fox_character' },
        result: { feature: 'template_wrap', mesh_url: '/api/v1/system/jobs/job-fox-wrap/download' },
      },
    ]);

    const afterRig = project.nodes.find((n) => n.kind === 'auto_rigging');
    expect(afterRig.status).toBe('completed');
    expect(afterRig.data.meshUrl).toContain('job-fox-wrap');
  });

  it('heal keeps existing produced cards instead of swapping in another workspace job', () => {
    const ws = createStudioWorkspace(
      createKreaComposableAvatarBodyTemplate({
        prompt: 'body',
        projectName: 'mannequin_body',
      }),
      { name: 'mannequin_body' },
    );
    let project = ws.project;
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: {
        objectName: 'mannequin_body',
        jobId: 'job-fox',
        meshUrl: '/api/v1/system/jobs/job-fox/download',
      },
    });
    project = updateNode(project, rig.id, {
      status: 'completed',
      data: {
        objectName: 'mannequin_body',
        jobId: 'job-fox-wrap',
        meshUrl: '/api/v1/system/jobs/job-fox-wrap/download',
      },
    });

    project = healStudioWorkspaceChain(
      project,
      [
        {
          id: 't-fox',
          type: 'image-to-3d',
          status: 'completed',
          job_id: 'job-fox',
          options: {
            object_name: 'fox_character',
            studio_workspace_id: 'ws_other',
          },
          result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-fox/download' },
        },
        {
          id: 't-fox-wrap',
          type: 'auto-rigging',
          status: 'completed',
          job_id: 'job-fox-wrap',
          options: {
            object_name: 'fox_character',
            studio_workspace_id: 'ws_other',
          },
          result: {
            feature: 'template_wrap',
            mesh_url: '/api/v1/system/jobs/job-fox-wrap/download',
          },
        },
        {
          id: 't-man',
          type: 'image-to-3d',
          status: 'completed',
          job_id: 'job-mannequin',
          options: {
            object_name: 'mannequin_body',
            studio_workspace_id: ws.id,
          },
          result: {
            feature: 'image_to_3d',
            mesh_url: '/api/v1/system/jobs/job-mannequin/download',
          },
        },
      ],
      { workspaceId: ws.id },
    );

    const afterMesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const afterRig = project.nodes.find((n) => n.kind === 'auto_rigging');
    expect(afterMesh.data.meshUrl).toContain('job-fox');
    expect(afterRig.status).toBe('completed');
    expect(afterRig.data.meshUrl).toContain('job-fox-wrap');
  });

  it('heal does not cross-bind jobs between two workspaces with the same name', () => {
    const wsA = createStudioWorkspace(
      createKreaComposableAvatarBodyTemplate({
        prompt: 'a',
        projectName: 'shared_name',
      }),
      { name: 'shared_name' },
    );
    const wsB = createStudioWorkspace(
      createKreaComposableAvatarBodyTemplate({
        prompt: 'b',
        projectName: 'shared_name',
      }),
      { name: 'shared_name' },
    );
    expect(wsA.id).not.toBe(wsB.id);

    const tasks = [
      {
        id: 't-a',
        type: 'image-to-3d',
        status: 'completed',
        job_id: 'job-a',
        options: { object_name: 'shared_name', studio_workspace_id: wsA.id },
        result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-a/download' },
      },
      {
        id: 't-b',
        type: 'image-to-3d',
        status: 'completed',
        job_id: 'job-b',
        options: { object_name: 'shared_name', studio_workspace_id: wsB.id },
        result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-b/download' },
      },
    ];

    const healedB = healStudioWorkspaceChain(wsB.project, tasks, { workspaceId: wsB.id });
    const meshB = healedB.nodes.find((n) => n.kind === 'image_to_3d');
    expect(meshB.data.meshUrl).toContain('job-b');
    expect(meshB.data.meshUrl).not.toContain('job-a');

    const pick = pickWorkspaceScopedTask(tasks, {
      types: ['image-to-3d'],
      features: ['image_to_3d'],
      workspaceId: wsA.id,
      objectName: 'shared_name',
    });
    expect(pick.job_id).toBe('job-a');
    expect(getStudioWorkspaceId(bindProjectToWorkspace(wsA.project, wsA.id))).toBe(wsA.id);
  });

  it('reconcile keeps legacy wrap artifacts when mesh is newer', () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'body',
      projectName: 'mannequin_body',
    });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: {
        objectName: 'mannequin_body',
        jobId: 'job-mannequin',
        meshUrl: '/api/v1/system/jobs/job-mannequin/download',
      },
    });
    // Same object_name as workspace — previously escaped nameConflict — but older than mesh.
    project = updateNode(project, rig.id, {
      status: 'completed',
      data: {
        objectName: 'mannequin_body',
        jobId: 'job-fox-wrap',
        meshUrl: '/api/v1/system/jobs/job-fox-wrap/download',
      },
    });

    project = reconcileStudioChainArtifacts(project, [
      {
        id: 't-mesh',
        type: 'image-to-3d',
        status: 'completed',
        job_id: 'job-mannequin',
        completedAt: '2026-08-06T18:00:00Z',
        options: { object_name: 'mannequin_body' },
        result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-mannequin/download' },
      },
      {
        id: 't-fox-wrap',
        type: 'auto-rigging',
        status: 'completed',
        job_id: 'job-fox-wrap',
        completedAt: '2026-08-05T12:00:00Z',
        options: { object_name: 'mannequin_body' },
        result: { feature: 'template_wrap', mesh_url: '/api/v1/system/jobs/job-fox-wrap/download' },
      },
    ]);

    const afterRig = project.nodes.find((n) => n.kind === 'auto_rigging');
    expect(afterRig.status).toBe('completed');
    expect(afterRig.data.meshUrl).toContain('job-fox-wrap');
  });

  it('heal refuses SkinTokens auto-rig on Body+Cloth wrap template', () => {
    const ws = createStudioWorkspace(
      createKreaComposableAvatarBodyTemplate({
        prompt: 'body',
        projectName: 'Krea composable body',
      }),
      { name: 'Krea composable body' },
    );
    let project = ws.project;
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: {
        objectName: 'Krea composable body',
        jobId: 'job-mesh',
        meshUrl: '/api/v1/system/jobs/job-mesh/download',
      },
    });

    project = healStudioWorkspaceChain(
      project,
      [
        {
          id: 't-rig',
          type: 'auto-rigging',
          status: 'completed',
          job_id: '0ed011cc-2d87-48e7-bca0-8b17b1052e1b',
          completedAt: '2026-08-06T03:23:48Z',
          options: {
            object_name: 'Krea_composable_body',
            rig_mode: 'full',
            model_preference: 'skintokens_auto_rig',
          },
          result: {
            feature: 'auto_rig',
            mesh_url: '/api/v1/system/jobs/0ed011cc-2d87-48e7-bca0-8b17b1052e1b/download',
            generation_info: { model: 'skintokens_auto_rig' },
          },
        },
      ],
      { workspaceId: ws.id },
    );

    const afterRig = project.nodes.find((n) => n.kind === 'auto_rigging');
    expect(afterRig.status).not.toBe('completed');
    expect(afterRig.data.meshUrl || null).toBeNull();
    expect(afterRig.data.rigMode).toBe(AUTO_RIG_MODES.TEMPLATE_WRAP);
    expect(afterRig.data.modelPreference).toBe(TEMPLATE_RIG_MODEL_ID);
  });

  it('heal binds UniRig template_wrap by slug-matched object name', () => {
    const ws = createStudioWorkspace(
      createKreaComposableAvatarBodyTemplate({
        prompt: 'body',
        projectName: 'Krea composable body',
      }),
      { name: 'Krea composable body' },
    );
    let project = ws.project;
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: {
        objectName: 'Krea composable body',
        jobId: 'job-mesh',
        meshUrl: '/api/v1/system/jobs/job-mesh/download',
      },
    });

    project = healStudioWorkspaceChain(
      project,
      [
        {
          id: 't-wrap',
          type: 'auto-rigging',
          status: 'completed',
          job_id: 'job-wrap-ok',
          completedAt: '2026-08-06T03:23:48Z',
          options: {
            object_name: 'Krea_composable_body',
            rig_mode: 'template_wrap',
            model_preference: 'unirig_auto_rig',
          },
          result: {
            feature: 'template_wrap',
            mesh_url: '/api/v1/system/jobs/job-wrap-ok/download',
            generation_info: { model: 'unirig_auto_rig' },
          },
        },
      ],
      { workspaceId: ws.id },
    );

    const afterRig = project.nodes.find((n) => n.kind === 'auto_rigging');
    expect(afterRig.status).toBe('completed');
    expect(afterRig.data.jobId).toBe('job-wrap-ok');
    expect(afterRig.data.meshUrl).toContain('job-wrap-ok');
    expect(afterRig.data.rigMode).toBe(AUTO_RIG_MODES.TEMPLATE_WRAP);
    expect(afterRig.data.modelPreference).toBe(TEMPLATE_RIG_MODEL_ID);
  });

  it('migrateStudioProject restores template_wrap prefs on Body+Cloth', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'x' });
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    project = updateNode(project, rig.id, {
      data: {
        rigMode: 'full',
        modelPreference: 'skintokens_auto_rig',
      },
    });
    project = migrateStudioProject(project);
    const after = project.nodes.find((n) => n.kind === 'auto_rigging');
    expect(after.data.rigMode).toBe(AUTO_RIG_MODES.TEMPLATE_WRAP);
    expect(after.data.modelPreference).toBe(TEMPLATE_RIG_MODEL_ID);
  });

  it('heals legacy flat-row graph positions to staggered layout', () => {
    let project = createKreaComposableAvatarBodyTemplate();
    for (const node of project.nodes) {
      if (node.kind === 'text_to_image') {
        project = updateNode(project, node.id, { position: { x: 320, y: 120 } });
      } else if (node.kind === 'appearance_clothing') {
        project = updateNode(project, node.id, { position: { x: 880, y: 280 } });
      } else {
        project = updateNode(project, node.id, { position: { x: node.position.x, y: 120 } });
      }
    }
    const healed = healStudioGraphLayout(project);
    expect(healed.nodes.find((n) => n.kind === 'text_to_image').position).toEqual({
      x: 340,
      y: 220,
    });
    expect(healed.nodes.find((n) => n.kind === 'appearance_clothing').position).toEqual({
      x: 940,
      y: 460,
    });
    expect(healed.nodes.find((n) => n.kind === 'auto_rigging').position.y).toBe(40);
  });

  it('heals missing Clothing → Viewport edge and legacy default names', () => {
    let project = createKreaComposableAvatarBodyTemplate({ projectName: 'Clothing' });
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    const exp = project.nodes.find((n) => n.kind === 'export_asset');
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    project = {
      ...project,
      name: 'Clothing',
      data: { ...(project.data || {}), graphLayoutVersion: 1 },
      nodes: project.nodes.map((n) =>
        n.kind === 'appearance_clothing'
          ? { ...n, label: 'Clothing' }
          : n.kind === 'export_asset'
            ? { ...n, label: 'Viewport' }
            : n,
      ),
      edges: [
        ...project.edges.filter(
          (e) => !(e.source === clothing.id && e.target === exp.id),
        ),
        { id: 'e_bypass', source: rig.id, target: exp.id },
      ],
    };
    const healed = healStudioGraphLayout(project);
    expect(healed.name).toBe('Body and Clothing');
    expect(healed.nodes.find((n) => n.kind === 'appearance_clothing').label).toBe('Clothing Slot Fit');
    expect(healed.nodes.find((n) => n.kind === 'export_asset').label).toBe('Open in Viewport');
    expect(
      healed.edges.some((e) => e.source === clothing.id && e.target === exp.id),
    ).toBe(true);
    expect(
      healed.edges.some((e) => e.source === rig.id && e.target === exp.id),
    ).toBe(false);
    const wire = healed.edges.find(
      (e) => e.source === clothing.id && e.target === exp.id,
    );
    expect(wire.sourceHandle).toBe('right');
    expect(wire.targetHandle).toBe('left');
  });

  it('workspace store isolates projects and syncs tab name', () => {
    const store = createDefaultWorkspaceStore();
    expect(store.workspaces).toHaveLength(1);
    const second = createStudioWorkspace(null, { name: 'Job 2' });
    let next = {
      activeId: second.id,
      workspaces: [...store.workspaces, second],
    };
    expect(getActiveWorkspace(next).name).toBe('Job 2');
    expect(second.project.name).toBe('Textured 3D Mesh');
    next = updateWorkspaceProject(next, second.id, (proj) => ({
      ...proj,
      name: 'Dragon body',
    }));
    expect(next.workspaces.find((w) => w.id === second.id).name).toBe('Dragon body');
  });

  it('toReactFlowElements embeds apiEndpoint and payload for in-node previews', () => {
    let project = createKreaTrellisTemplate();
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: { imageUrl: '/api/v1/system/jobs/x/download' },
    });
    const { nodes } = toReactFlowElements(project, { apiEndpoint: '/proxy' });
    const rfImage = nodes.find((n) => n.data.kind === 'text_to_image');
    expect(rfImage.data.apiEndpoint).toBe('/proxy');
    expect(rfImage.data.payload.imageUrl).toContain('jobs/x');
    expect(rfImage.style?.width).toBe(248);
  });

  it('nodeHasStudioArtifact treats meshUrl and partial clothing as complete for display', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'x' });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    project = updateNode(project, mesh.id, {
      status: 'ready',
      data: { meshUrl: '/api/v1/system/jobs/m/download' },
    });
    const meshNode = project.nodes.find((n) => n.id === mesh.id);
    expect(nodeHasStudioArtifact(meshNode)).toBe(true);
    expect(isStudioNodeSatisfied(meshNode)).toBe(true);

    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    project = updateNode(project, clothing.id, {
      status: 'failed',
      data: {
        accessories: [{ label: 'a' }, { label: 'b' }],
        results: [{ label: 'a', traitUrl: '/t.glb' }],
      },
    });
    const clothingNode = project.nodes.find((n) => n.id === clothing.id);
    expect(getClothingProgress(clothingNode)).toEqual({
      done: 1,
      total: 2,
      results: [{ label: 'a', traitUrl: '/t.glb' }],
    });
    expect(getStudioNodeDisplayStatus(clothingNode)).toBe('partial');
    expect(nodeHasStudioArtifact(clothingNode)).toBe(true);
  });

  it('clearStudioStageCardsForNewRun wipes stage cards but keeps accessories', () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'runner',
      clothingText: 'Chest: hoodie\nHead: stud earrings on both ears',
    });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: {
        imageUrl: '/nude.png',
        garbedImageUrl: '/garbed.png',
        jobId: 'old-img',
      },
    });
    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: { meshUrl: '/old-mesh.glb', jobId: 'old-mesh' },
    });
    project = updateNode(project, clothing.id, {
      status: 'completed',
      data: {
        accessories: clothing.data.accessories,
        results: [
          {
            label: clothing.data.accessories[0].label,
            appearance_slot: clothing.data.accessories[0].appearance_slot,
            traitUrl: '/old-chest.glb',
            imageUrl: '/old-chest.png',
          },
          {
            label: clothing.data.accessories[1].label,
            appearance_slot: clothing.data.accessories[1].appearance_slot,
            traitUrl: '/old-ears.glb',
            imageUrl: '/two-people.png',
          },
        ],
      },
    });
    project = setClothingEditPrompt(project, 1, 'cleaner silhouette');
    project = clearStudioStageCardsForNewRun(project);
    const img2 = project.nodes.find((n) => n.kind === 'text_to_image');
    const mesh2 = project.nodes.find((n) => n.kind === 'image_to_3d');
    const cloth2 = project.nodes.find((n) => n.kind === 'appearance_clothing');
    expect(img2.data.imageUrl).toBeNull();
    expect(img2.data.garbedImageUrl).toBeNull();
    expect(img2.status).toBe('idle');
    expect(mesh2.data.meshUrl).toBeNull();
    expect(cloth2.data.results).toEqual([]);
    expect(cloth2.data.accessories).toHaveLength(2);
    expect(cloth2.data.accessories[1].editPrompt).toBe('cleaner silhouette');
    expect(getPromptText(project)).toBe('runner');
    expect(nodeHasStudioArtifact(img2)).toBe(false);
    expect(nodeHasStudioArtifact(cloth2)).toBe(false);
  });

  it('a locked clothing image is skipped only after its rig exists', () => {
    const acc = { locked: true, label: 'hoodie' };
    expect(clothingLockedCardSkipsRun(acc, { imageUrl: '/up.png', traitUrl: '' })).toBe(false);
    expect(clothingLockedCardSkipsRun(acc, { imageUrl: '/up.png', traitUrl: '/up.vrm' })).toBe(true);
    expect(clothingLockedCardSkipsRun(acc, { imageUrl: '', traitUrl: '' })).toBe(true);
    expect(clothingLockedCardSkipsRun({ locked: false }, { imageUrl: '/up.png' })).toBe(false);
  });

  it('a locked card stays filled and an uploaded picture stays on a full-run clear', () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'runner',
      clothingText: 'Chest: hoodie\nLegs: shorts',
    });
    project = setClothingLocked(project, 0, true);
    project = setClothingText(project, 'Chest: hoodie\nLegs: shorts');
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    expect(clothing.data.accessories[0].locked).toBe(true);
    expect(clothing.data.accessories[1].locked).toBe(false);
    const coat = clothing.data.accessories[0];
    project = updateNode(project, clothing.id, {
      data: {
        results: [
          {
            label: coat.label,
            appearance_slot: coat.appearance_slot,
            imageUrl: '/coat.png',
            traitUrl: '/coat.glb',
            jobId: 'coat-rig',
          },
        ],
      },
    });
    project = setClothingUploadedImage(project, 1, { imageUrl: 'blob:shorts' });
    project = clearStudioStageCardsForNewRun(project);
    const results = project.nodes.find((n) => n.kind === 'appearance_clothing').data.results;
    const keptCoat = results.find((r) => r.appearance_slot === coat.appearance_slot && r.jobId === 'coat-rig');
    const uploaded = results.find((r) => r.imageSource === 'upload');
    expect(keptCoat?.traitUrl).toBe('/coat.glb');
    expect(uploaded?.imageUrl).toBe('blob:shorts');
    expect(uploaded?.traitUrl).toBeNull();
  });

  it('text-to-image and clothed preview lock and upload survive a full-run clear', () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'runner',
      clothingText: 'Chest: hoodie',
    });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: { imageUrl: '/body.png', jobId: 'body-1', garbedImageUrl: '/clothed.png' },
    });
    project = setStudioImageLocked(project, true);
    project = setStudioGarbedUploaded(project, { imageUrl: '/clothed-upload.png' });
    project = clearStudioStageCardsForNewRun(project);
    const kept = project.nodes.find((n) => n.kind === 'text_to_image');
    expect(kept.data.locked).toBe(true);
    expect(kept.data.imageUrl).toBe('/body.png');
    expect(kept.data.garbedImageSource).toBe('upload');
    expect(kept.data.garbedImageUrl).toBe('/clothed-upload.png');
    expect(kept.status).toBe('completed');

    project = setStudioImageLocked(project, false);
    project = setStudioImageUploaded(project, { imageUrl: '/body-upload.png' });
    project = setStudioGarbedLocked(project, true);
    project = clearStudioStageCardsForNewRun(project);
    const uploaded = project.nodes.find((n) => n.kind === 'text_to_image');
    expect(uploaded.data.imageSource).toBe('upload');
    expect(uploaded.data.imageUrl).toBe('/body-upload.png');
    expect(uploaded.data.garbedLocked).toBe(true);
    expect(uploaded.data.garbedImageUrl).toBe('/clothed-upload.png');
  });

  it('clearStudioStageCardsForNewRun from auto_rigging keeps image + mesh + clothing', () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'runner',
      clothingText: 'Chest: hoodie',
    });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: { imageUrl: '/nude.png', garbedImageUrl: '/garbed.png', jobId: 'img' },
    });
    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: { meshUrl: '/body.glb', jobId: 'mesh' },
    });
    project = updateNode(project, clothing.id, {
      status: 'completed',
      data: {
        accessories: clothing.data.accessories,
        results: [
          {
            label: clothing.data.accessories[0].label,
            appearance_slot: clothing.data.accessories[0].appearance_slot,
            traitUrl: '/old-chest.glb',
          },
        ],
      },
    });
    project = updateNode(project, rig.id, {
      status: 'completed',
      data: { meshUrl: '/old-rig.vrm', jobId: 'rig' },
    });
    project = clearStudioStageCardsForNewRun(project, { fromKind: 'auto_rigging' });
    const img2 = project.nodes.find((n) => n.kind === 'text_to_image');
    const mesh2 = project.nodes.find((n) => n.kind === 'image_to_3d');
    const cloth2 = project.nodes.find((n) => n.kind === 'appearance_clothing');
    const rig2 = project.nodes.find((n) => n.kind === 'auto_rigging');
    expect(img2.data.imageUrl).toBe('/nude.png');
    expect(img2.data.garbedImageUrl).toBe('/garbed.png');
    expect(mesh2.data.meshUrl).toBe('/body.glb');
    expect(mesh2.status).toBe('completed');
    // Body Auto-rig must keep existing clothing cards (hydrate-from-tasks is for recovery).
    expect(cloth2.data.results).toHaveLength(1);
    expect(cloth2.data.results[0].traitUrl).toBe('/old-chest.glb');
    expect(rig2.data.meshUrl).toBeNull();
    expect(rig2.status).toBe('idle');
  });

  it('clearClothingGarmentResult wipes one garment for re-run', () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'knight',
      clothingText: 'Chest: vest\nHands: gloves',
    });
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    project = updateNode(project, clothing.id, {
      status: 'completed',
      data: {
        accessories: clothing.data.accessories,
        results: [
          {
            label: clothing.data.accessories[0].label,
            appearance_slot: clothing.data.accessories[0].appearance_slot,
            traitUrl: '/chest.glb',
            imageUrl: '/chest.png',
          },
          {
            label: clothing.data.accessories[1].label,
            appearance_slot: clothing.data.accessories[1].appearance_slot,
            traitUrl: '/hands.glb',
            imageUrl: '/hands.png',
          },
        ],
      },
    });
    const handsIndex = findClothingAccessoryIndex(project, {
      label: clothing.data.accessories[1].label,
      appearance_slot: clothing.data.accessories[1].appearance_slot,
    });
    expect(handsIndex).toBe(1);
    project = clearClothingGarmentResult(project, handsIndex);
    const next = project.nodes.find((n) => n.kind === 'appearance_clothing');
    expect(next.data.results[0].traitUrl).toBe('/chest.glb');
    expect(next.data.results[1].traitUrl).toBeNull();
    expect(next.data.results[1].imageUrl).toBeNull();
    expect(next.status).toBe('ready');
  });

  it('edges stay solid through completed nodes, dashed+animated ahead', () => {
    let project = createKreaTrellisTemplate({ prompt: 'dragon knight' });
    const promptNode = project.nodes.find((n) => n.kind === 'text_prompt');
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const edgePromptImage = project.edges.find(
      (e) => e.source === promptNode.id && e.target === image.id,
    );
    const edgeImageMesh = project.edges.find(
      (e) => e.source === image.id && e.target === mesh.id,
    );
    const edgeMeshRig = project.edges.find((e) => e.source === mesh.id);

    // Nothing completed beyond prompt → incomplete forward pending
    expect(isStudioNodeSatisfied(promptNode)).toBe(true);
    expect(isStudioEdgePending(project, edgePromptImage)).toBe(true);
    expect(isStudioEdgePending(project, edgeImageMesh)).toBe(true);
    expect(isStudioEdgePending(project, edgeMeshRig)).toBe(true);

    project = updateNode(project, image.id, { status: 'completed' });
    // Prompt→image solid; image→mesh still pending; later edges pending
    expect(isStudioEdgePending(project, edgePromptImage)).toBe(false);
    expect(isStudioEdgePending(project, edgeImageMesh)).toBe(true);
    expect(isStudioEdgePending(project, edgeMeshRig)).toBe(true);

    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: { meshUrl: '/api/v1/system/jobs/m/download' },
    });
    expect(isStudioEdgePending(project, edgeImageMesh)).toBe(false);
    expect(isStudioEdgePending(project, edgeMeshRig)).toBe(true);

    const { edges } = toReactFlowElements(project);
    const rfDone = edges.find((e) => e.id === edgeImageMesh.id);
    const rfPending = edges.find((e) => e.id === edgeMeshRig.id);
    expect(rfDone.animated).toBe(false);
    expect(rfDone.className).toBe('studio-edge-done');
    expect(rfDone.style.strokeDasharray).toBe('none');
    expect(rfPending.animated).toBe(true);
    expect(rfPending.className).toBe('studio-edge-pending');
    expect(rfPending.style.strokeDasharray).toBe('6 4');
  });

  it('hydrateStudioProjectFromTasks recovers mesh and rig after refresh', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'body' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    project = updateNode(project, image.id, {
      status: 'idle',
      data: { jobId: 'job-img' },
    });
    project = updateNode(project, mesh.id, {
      status: 'idle',
      data: { jobId: 'job-mesh' },
    });
    project = updateNode(project, rig.id, {
      status: 'idle',
      data: { jobId: 'job-rig' },
    });

    project = hydrateStudioProjectFromTasks(project, [
      {
        id: 't-img',
        type: 'text-to-image',
        status: 'completed',
        job_id: 'job-img',
        options: { object_name: project.name },
        result: { feature: 'text_to_image', mesh_url: '/api/v1/system/jobs/job-img/download' },
      },
      {
        id: 't-mesh',
        type: 'image-to-3d',
        status: 'completed',
        job_id: 'job-mesh',
        options: { object_name: project.name },
        result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-mesh/download' },
      },
      {
        id: 't-rig',
        type: 'auto-rigging',
        status: 'completed',
        job_id: 'job-rig',
        options: { object_name: project.name },
        result: { feature: 'template_wrap', mesh_url: '/api/v1/system/jobs/job-rig/download' },
      },
    ]);

    expect(project.nodes.find((n) => n.kind === 'text_to_image').status).toBe('completed');
    expect(project.nodes.find((n) => n.kind === 'image_to_3d').status).toBe('completed');
    expect(project.nodes.find((n) => n.kind === 'image_to_3d').data.meshUrl).toContain('job-mesh');
    expect(project.nodes.find((n) => n.kind === 'auto_rigging').status).toBe('completed');
    expect(project.nodes.find((n) => n.kind === 'auto_rigging').data.meshUrl).toContain('job-rig');
  });

  it('clothing card title uses the clothing prompt line', () => {
    expect(
      clothingCardPromptName(
        { label: 'chrome electric cyan techwear high-top sneakers' },
        { label: null, appearance_slot: 'Shoes' },
      ),
    ).toBe('chrome electric cyan techwear high-top sneakers');
    expect(clothingCardPromptName(null, { label: 'Garment 2' })).toBe('');
    expect(clothingCardPromptName({ label: '' }, { clothing_label: 'acid green gloves' })).toBe(
      'acid green gloves',
    );
  });

  it('hydrateStudioClothingFromTasks reattaches MeshMonk garments by object_name', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'body' });
    project = { ...project, name: 'MeshMonk' };
    project = setClothingText(
      project,
      'Chest: textured olive linen overshirt\nLegs: charcoal slim trousers',
    );
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    const accessories = clothing.data.accessories;
    expect(accessories.length).toBe(2);

    const chestName = studioClothingObjectName(project, accessories[0], 0);
    const legsName = studioClothingObjectName(project, accessories[1], 1);
    expect(chestName).toContain('MeshMonk');
    expect(chestName).toContain('overshirt');

    project = updateNode(project, clothing.id, {
      status: 'ready',
      data: {
        accessories,
        results: [
          {
            label: accessories[0].label,
            appearance_slot: 'Chest',
            objectName: chestName,
            traitUrl: '/api/v1/system/jobs/job-chest/download',
            jobId: 'job-chest',
          },
        ],
      },
    });

    project = hydrateStudioClothingFromTasks(project, [
      {
        id: 't-chest',
        type: 'auto-rigging',
        status: 'completed',
        job_id: 'job-chest',
        options: {
          object_name: chestName,
          appearance_slot: 'Chest',
          rig_mode: AUTO_RIG_MODES.APPEARANCE_COMPONENT,
        },
        result: {
          feature: 'appearance_component',
          mesh_url: '/api/v1/system/jobs/job-chest/download',
        },
      },
      {
        id: 't-legs',
        type: 'auto-rigging',
        status: 'completed',
        job_id: 'job-legs',
        options: {
          object_name: legsName,
          appearance_slot: 'Legs',
          rig_mode: AUTO_RIG_MODES.APPEARANCE_COMPONENT,
        },
        result: {
          feature: 'appearance_component',
          mesh_url: '/api/v1/system/jobs/job-legs/download',
        },
      },
    ]);

    const nextClothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    const { done, total, results } = getClothingProgress(nextClothing);
    expect(total).toBe(2);
    expect(done).toBe(2);
    expect(nextClothing.status).toBe('completed');
    expect(results.find((r) => r.appearance_slot === 'Legs')?.traitUrl).toContain('job-legs');
    // Existing Chest trait must not be wiped.
    expect(results.find((r) => r.appearance_slot === 'Chest')?.jobId).toBe('job-chest');
  });

  it('hydrateStudioClothingFromTasks recovers API-synced jobs without options.rig_mode', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'body' });
    project = { ...project, name: 'ApiSync' };
    project = setClothingText(project, 'Chest: graphic sweatshirt');
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    const accessories = clothing.data.accessories;
    const chestName = studioClothingObjectName(project, accessories[0], 0);
    project = updateNode(project, clothing.id, {
      status: 'ready',
      data: { accessories, results: [] },
    });

    // Shape matches taskFromApiJob(enrichCompletedJobPayload): rig_mode lives under
    // result.inputs / nested generation_info, not options.rig_mode.
    project = hydrateStudioClothingFromTasks(project, [
      {
        id: 't-api-chest',
        type: 'auto-rigging',
        status: 'completed',
        job_id: 'job-api-chest',
        options: { object_name: chestName },
        result: {
          feature: 'auto_rig',
          inputs: {
            rig_mode: AUTO_RIG_MODES.APPEARANCE_COMPONENT,
            appearance_slot: 'Chest',
            object_name: chestName,
          },
          result: {
            generation_info: {
              model: 'appearance_component_auto_rig',
              rig_mode: AUTO_RIG_MODES.APPEARANCE_COMPONENT,
            },
            mesh_url: '/api/v1/system/jobs/job-api-chest/download',
          },
          mesh_url: '/api/v1/system/jobs/job-api-chest/download',
        },
      },
    ]);

    const nextClothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    const { done, total, results } = getClothingProgress(nextClothing);
    expect(total).toBe(1);
    expect(done).toBe(1);
    expect(results[0]?.traitUrl).toContain('job-api-chest');
  });

  it('hydrateStudioClothingFromTasks fills a stripped card from the garment token', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'body' });
    project = { ...project, name: 'Textured 3D Mesh' };
    project = setClothingText(
      project,
      'Chest: chrome electric cyan circuit-print coat\nLegs: chrome acid green wear chrome shin guards',
    );
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    const accessories = clothing.data.accessories;
    project = updateNode(project, clothing.id, {
      status: 'completed',
      data: {
        accessories,
        results: [
          {
            label: null,
            objectName: null,
            appearance_slot: 'Chest',
            imageUrl: null,
            meshUrl: null,
            traitUrl: null,
          },
          {
            label: null,
            objectName: null,
            appearance_slot: 'Legs',
            imageUrl: '/api/v1/system/jobs/legs-img/download',
            meshUrl: '/api/v1/system/jobs/legs-mesh/download',
            traitUrl: null,
            jobId: 'legs-rig',
          },
        ],
      },
    });

    project = hydrateStudioClothingFromTasks(project, [
      {
        id: 't-chest-img',
        type: 'text-to-image',
        status: 'completed',
        job_id: 'chest-img',
        prompt: 'chrome electric cyan circuit-print coat, Chest slot wearable',
        result: { feature: 'text_to_image' },
      },
      {
        id: 't-chest-mesh',
        type: 'image-to-3d',
        status: 'completed',
        job_id: 'chest-mesh',
        options: {
          object_name: 'studio_bc_20261024T0924_chrome_electric_cyan_circuit_print_coat_',
          appearance_slot: 'Chest',
        },
        result: {
          feature: 'image_to_textured_mesh',
          mesh_url: '/api/v1/system/jobs/chest-mesh/download',
        },
      },
      {
        id: 't-legs-rig',
        type: 'auto-rigging',
        status: 'completed',
        job_id: 'legs-rig',
        options: {
          object_name: 'studio_bc_20261024T0936_chrome_acid_green_wear_chrome_shin_guard',
          appearance_slot: 'Legs',
          rig_mode: AUTO_RIG_MODES.APPEARANCE_COMPONENT,
        },
        result: {
          feature: 'auto_rig',
          inputs: { rig_mode: AUTO_RIG_MODES.APPEARANCE_COMPONENT, appearance_slot: 'Legs' },
          mesh_url: '/api/v1/system/jobs/legs-rig/download',
        },
      },
    ]);

    const results = project.nodes.find((n) => n.kind === 'appearance_clothing').data.results;
    const chest = results.find((r) => r.appearance_slot === 'Chest');
    const legs = results.find((r) => r.appearance_slot === 'Legs');
    expect(results.filter((r) => r.appearance_slot === 'Chest')).toHaveLength(1);
    expect(chest.meshUrl).toContain('chest-mesh');
    expect(chest.imageUrl).toContain('chest-img');
    expect(chest.label).toContain('circuit-print coat');
    expect(legs.traitUrl).toContain('legs-rig');
    expect(legs.meshUrl).toContain('legs-mesh');
  });

  it('hydrateStudioClothingFromTasks keeps a finished garment photo when the mesh is not ready', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'body' });
    project = setClothingText(project, 'Hair: short black locs with cyan tips');
    project = hydrateStudioClothingFromTasks(project, [
      {
        id: 't-hair',
        type: 'text-to-image',
        status: 'completed',
        job_id: 'hair-img',
        prompt: 'short black locs with cyan tips, Hair slot wearable',
        options: { clothing_label: 'short black locs with cyan tips', appearance_slot: 'Hair' },
        result: { feature: 'text_to_image', image_url: '/api/v1/system/jobs/hair-img/download' },
      },
    ]);
    const hair = project.nodes.find((n) => n.kind === 'appearance_clothing').data.results[0];
    expect(hair.imageUrl).toContain('hair-img');
    expect(hair.meshUrl).toBeFalsy();
  });

  it('drops a blob clothed preview so the card does not try to fetch it', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'body' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: {
        imageUrl: '/api/v1/system/jobs/body/download',
        garbedImageUrl: 'blob:https://192.168.1.158:3000/fd5e8e16',
        garbedImageSource: 'upload',
      },
    });
    const healed = hydrateStudioProjectFromTasks(project, []);
    const data = healed.nodes.find((n) => n.kind === 'text_to_image').data;
    expect(data.imageUrl).toContain('body');
    expect(data.garbedImageUrl).toBeNull();
    expect(data.garbedStatusMessage || null).toBeNull();
    expect(studioClothedPreviewOwed(healed)).toBe(false);
  });

  it('keeps a stored clothed-preview upload and clears the gone message', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'body' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: {
        imageUrl: '/api/v1/system/jobs/body/download',
        garbedImageUrl: '/studio-uploads/clothed.png',
        garbedImageSource: 'upload',
        garbedStatusMessage: 'Uploaded clothed preview is gone. Upload it again.',
      },
    });
    const healed = hydrateStudioProjectFromTasks(project, []);
    const data = healed.nodes.find((n) => n.kind === 'text_to_image').data;
    expect(data.garbedImageUrl).toBe('/studio-uploads/clothed.png');
    expect(data.garbedStatusMessage || null).toBeNull();
  });

  it('puts an uploaded mesh and an uploaded rig on their own cards', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'body' });
    project = setStudioMeshUploaded(project, { meshUrl: '/studio-uploads/body.glb' });
    project = setStudioRigUploaded(project, { meshUrl: '/studio-uploads/body.vrm' });
    project = setStudioStageLocked(project, 'image_to_3d', true);
    project = setStudioStageLocked(project, 'auto_rigging', true);
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    expect(mesh.data.meshUrl).toBe('/studio-uploads/body.glb');
    expect(mesh.data.locked).toBe(true);
    expect(rig.data.meshUrl).toBe('/studio-uploads/body.vrm');
    expect(rig.data.locked).toBe(true);
    expect(gltfDocumentHasRig({ meshes: [{}] })).toBe(false);
    expect(gltfDocumentHasRig({ skins: [{}] })).toBe(true);
    expect(gltfDocumentHasRig({ extensions: { VRMC_vrm: {} } })).toBe(true);
  });

  it('hydrateStudioClothingFromTasks does not use the clothed preview as a garment photo', () => {
    const project = setClothingText(
      createKreaComposableAvatarBodyTemplate({ prompt: 'body' }),
      'Neck: chrome acid green circuit trace collar necklace',
    );
    const hydrated = hydrateStudioClothingFromTasks(project, [
      {
        id: 't-garbed',
        type: 'text-to-image',
        status: 'completed',
        job_id: 'garbed-img',
        created_at: '2026-10-25T02:52:00.000Z',
        prompt: 'wearing a complete outfit with all garments fully visible: chrome acid green circuit trace collar necklace (Neck), fully dressed and garbed',
        options: { studio_preview_role: 'garbed', object_name: 'studio_bc_garbed' },
        result: { feature: 'text_to_image', image_url: '/api/v1/system/jobs/garbed-img/download' },
      },
      {
        id: 't-collar',
        type: 'text-to-image',
        status: 'completed',
        job_id: 'collar-img',
        created_at: '2026-10-25T02:40:00.000Z',
        prompt: 'chrome acid green circuit trace collar necklace, garment only',
        options: { appearance_slot: 'Neck', clothing_label: 'chrome acid green circuit trace collar necklace' },
        result: { feature: 'text_to_image', image_url: '/api/v1/system/jobs/collar-img/download' },
      },
      {
        id: 't-collar-mesh',
        type: 'image-to-3d',
        status: 'completed',
        job_id: 'collar-mesh',
        created_at: '2026-10-25T02:45:00.000Z',
        options: {
          appearance_slot: 'Neck',
          clothing_label: 'chrome acid green circuit trace collar necklace',
          object_name: 'chrome_acid_green_circuit_trace_collar_necklace',
        },
        result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/collar-mesh/download' },
      },
    ]);
    const collar = hydrated.nodes
      .find((n) => n.kind === 'appearance_clothing')
      .data.results.find((r) => r.appearance_slot === 'Neck');
    expect(collar.imageUrl).toContain('collar-img');
    expect(collar.imageUrl).not.toContain('garbed-img');
  });

  it('hydrateStudioProjectFromTasks also recovers clothing via heal path', () => {
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'body' });
    project = { ...project, name: 'MeshMonk' };
    project = setClothingText(project, 'Chest: olive overshirt\nShoes: leather boots');
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    const [chest, shoes] = clothing.data.accessories;
    const chestName = studioClothingObjectName(project, chest, 0);
    const shoesName = studioClothingObjectName(project, shoes, 1);

    project = hydrateStudioProjectFromTasks(project, [
      {
        id: 't-chest',
        type: 'auto-rigging',
        status: 'completed',
        job_id: 'job-c',
        options: {
          object_name: chestName,
          appearance_slot: 'Chest',
          rig_mode: AUTO_RIG_MODES.APPEARANCE_COMPONENT,
        },
        result: {
          feature: 'appearance_component',
          mesh_url: '/api/v1/system/jobs/job-c/download',
        },
      },
      {
        id: 't-shoes',
        type: 'auto-rigging',
        status: 'completed',
        job_id: 'job-s',
        options: {
          object_name: shoesName,
          appearance_slot: 'Shoes',
          rig_mode: AUTO_RIG_MODES.APPEARANCE_COMPONENT,
        },
        result: {
          feature: 'appearance_component',
          mesh_url: '/api/v1/system/jobs/job-s/download',
        },
      },
    ]);

    const { done, total } = getClothingProgress(
      project.nodes.find((n) => n.kind === 'appearance_clothing'),
    );
    expect(done).toBe(2);
    expect(total).toBe(2);
  });

  it('heal with no Task Manager tasks keeps produced artifacts', () => {
    let project = createKreaTrellisTemplate({ prompt: 'x', projectName: 'keep_me' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: { imageUrl: '/api/v1/system/jobs/img/download', jobId: 'img' },
    });
    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: { meshUrl: '/api/v1/system/jobs/mesh/download', jobId: 'mesh' },
    });
    project = updateNode(project, rig.id, {
      status: 'completed',
      data: { meshUrl: '/api/v1/system/jobs/rig/download', jobId: 'rig' },
    });

    project = healStudioWorkspaceChain(project, []);
    expect(project.nodes.find((n) => n.kind === 'text_to_image').data.imageUrl).toContain('img');
    expect(project.nodes.find((n) => n.kind === 'image_to_3d').data.meshUrl).toContain('mesh');
    expect(project.nodes.find((n) => n.kind === 'auto_rigging').data.meshUrl).toContain('rig');
  });

  it('applyStudioTemplate keeps produced image and mesh when switching chips', () => {
    let project = createKreaTrellisTemplate({ prompt: 'knight', projectName: 'My knight' });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const imageId = image.id;
    const meshId = mesh.id;
    project = updateNode(project, image.id, {
      status: 'completed',
      data: { imageUrl: '/api/v1/system/jobs/img1/download', jobId: 'img1' },
    });
    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: { meshUrl: '/api/v1/system/jobs/mesh1/download', jobId: 'mesh1' },
    });

    const mage = applyStudioTemplate(project, 'krea_mage_pixel3dm');
    expect(mage.templateId).toBe('krea_mage_pixel3dm');
    expect(mage.name).toBe('My knight');
    expect(mage.id).toBe(project.id);
    expect(mage.nodes.find((n) => n.kind === 'text_to_image').id).toBe(imageId);
    expect(mage.nodes.find((n) => n.kind === 'image_to_3d').id).toBe(meshId);
    expect(mage.nodes.find((n) => n.kind === 'text_to_image').data.imageUrl).toContain('img1');
    expect(mage.nodes.find((n) => n.kind === 'image_to_3d').data.meshUrl).toContain('mesh1');
    expect(mage.nodes.find((n) => n.kind === 'image_edit')).toBeTruthy();

    const back = applyStudioTemplate(mage, 'krea_trellis2');
    expect(back.nodes.find((n) => n.kind === 'image_edit')).toBeFalsy();
    expect(back.nodes.find((n) => n.kind === 'text_to_image').data.imageUrl).toContain('img1');
    expect(back.nodes.find((n) => n.kind === 'image_to_3d').data.meshUrl).toContain('mesh1');
  });

  it('applyStudioTemplate restores clothing results when returning to Body+Cloth', () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'body',
      projectName: 'mannequin',
      clothingText: 'Chest: vest',
    });
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    project = updateNode(project, mesh.id, {
      status: 'completed',
      data: { meshUrl: '/api/v1/system/jobs/body/download', jobId: 'body' },
    });
    project = updateNode(project, clothing.id, {
      status: 'completed',
      data: {
        results: [{ label: 'vest', appearance_slot: 'Chest', traitUrl: '/vest.glb' }],
      },
    });

    const trellis = applyStudioTemplate(project, 'krea_trellis2');
    expect(trellis.nodes.find((n) => n.kind === 'appearance_clothing')).toBeFalsy();
    expect(trellis.nodes.find((n) => n.kind === 'image_to_3d').data.meshUrl).toContain('body');

    const restored = applyStudioTemplate(trellis, 'krea_composable_avatar_body');
    const clothingAfter = restored.nodes.find((n) => n.kind === 'appearance_clothing');
    expect(clothingAfter).toBeTruthy();
    expect(clothingAfter.data.results[0].traitUrl).toBe('/vest.glb');
    expect(restored.nodes.find((n) => n.kind === 'image_to_3d').data.meshUrl).toContain('body');
  });

  it('hydrateStudioProjectFromTasks ignores failed image-to-3d tasks and does not mark mesh completed', () => {
    let project = createKreaTrellisTemplate({ prompt: 'test runner', projectName: 'Runner' });
    const failedTask = {
      id: 'task_failed_mesh',
      job_id: 'job_failed_123',
      type: 'image-to-3d',
      status: 'failed',
      error: 'CUDA out of memory',
      result: {
        status: 'failed',
        error: 'CUDA out of memory',
        modelUrl: '/api/v1/system/jobs/job_failed_123/download',
      },
    };
    const hydrated = hydrateStudioProjectFromTasks(project, [failedTask]);
    const meshNode = hydrated.nodes.find((n) => n.kind === 'image_to_3d');
    expect(meshNode.status).not.toBe('completed');
    expect(meshNode.data.meshUrl).toBeFalsy();
  });
});

describe('studioGraph fresh-run guard (Run full pipeline)', () => {
  const RUN_START = '2026-10-23T22:27:00.000Z';
  const oldMeshTask = (name) => ({
    id: 't-old-mesh',
    type: 'image-to-3d',
    status: 'completed',
    job_id: 'job-old-mesh',
    createdAt: '2026-10-23T10:24:00.000Z',
    completedAt: '2026-10-23T10:30:00.000Z',
    options: { object_name: name },
    result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-old-mesh/download' },
  });
  const oldRigTask = (name) => ({
    id: 't-old-rig',
    type: 'auto-rigging',
    status: 'completed',
    job_id: 'job-old-rig',
    createdAt: '2026-10-23T10:31:00.000Z',
    completedAt: '2026-10-23T10:35:00.000Z',
    options: { object_name: name, studio_input_mesh_job_id: 'job-old-mesh' },
    result: { feature: 'auto_rigging', mesh_url: '/api/v1/system/jobs/job-old-rig/download' },
  });
  const freshCleared = () => {
    const project = clearStudioStageCardsForNewRun(createKreaTrellisTemplate({ prompt: 'body' }));
    return { project, name: project.name };
  };

  it('a fresh run does not adopt a mesh or rig made before it started', () => {
    const { project, name } = freshCleared();
    const fresh = setStudioFreshRunStart(project, RUN_START);
    expect(getStudioFreshRunStartMs(fresh)).toBe(Date.parse(RUN_START));
    const hydrated = hydrateStudioProjectFromTasks(fresh, [oldMeshTask(name), oldRigTask(name)]);
    const mesh = hydrated.nodes.find((n) => n.kind === 'image_to_3d');
    const rig = hydrated.nodes.find((n) => n.kind === 'auto_rigging');
    expect(mesh.data.meshUrl).toBeFalsy();
    expect(mesh.status).not.toBe('completed');
    expect(rig.data.meshUrl).toBeFalsy();
    const exportNode = hydrated.nodes.find((n) => n.kind === 'export_asset');
    expect(exportNode.data?.meshUrl).toBeFalsy();
  });

  it('a reload mid-run (mark set, no own mesh yet) keeps the mark', () => {
    const { project, name } = freshCleared();
    const reloaded = JSON.parse(JSON.stringify(setStudioFreshRunStart(project, RUN_START)));
    const hydrated = hydrateStudioProjectFromTasks(reloaded, [oldMeshTask(name)]);
    expect(getStudioFreshRunStartMs(hydrated)).toBe(Date.parse(RUN_START));
    expect(hydrated.nodes.find((n) => n.kind === 'image_to_3d').data.meshUrl).toBeFalsy();
  });

  it('a card keeps the mesh URL it already referenced after a reload with the mark set', () => {
    const { project, name } = freshCleared();
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    let p = updateNode(project, mesh.id, { status: 'idle', data: { jobId: 'job-old-mesh' } });
    if (clothing) {
      p = updateNode(p, clothing.id, {
        data: {
          results: [
            {
              label: 'coat',
              appearance_slot: 'Chest',
              meshUrl: '/api/v1/system/jobs/job-coat-mesh/download',
              meshJobId: 'job-coat-mesh',
              traitUrl: null,
            },
          ],
        },
      });
    }
    const reloaded = JSON.parse(JSON.stringify(setStudioFreshRunStart(p, RUN_START)));
    expect(filterTasksForStudioFreshRun(reloaded, [oldMeshTask(name)])).toHaveLength(1);
    const hydrated = hydrateStudioProjectFromTasks(reloaded, [oldMeshTask(name)]);
    const meshAfter = hydrated.nodes.find((n) => n.kind === 'image_to_3d');
    expect(meshAfter.status).toBe('completed');
    expect(meshAfter.data.meshUrl).toContain('job-old-mesh');
    if (clothing) {
      const res = hydrated.nodes.find((n) => n.kind === 'appearance_clothing').data.results;
      expect(res[0].meshUrl).toContain('job-coat-mesh');
    }
  });

  it('the mark is cleared once the run own mesh has landed', () => {
    const { project, name } = freshCleared();
    const fresh = setStudioFreshRunStart(project, RUN_START);
    const ownMesh = {
      ...oldMeshTask(name),
      id: 't-own-mesh',
      job_id: 'job-own-mesh',
      createdAt: '2026-10-23T22:40:00.000Z',
      completedAt: '2026-10-23T22:45:00.000Z',
      result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-own-mesh/download' },
    };
    const hydrated = hydrateStudioProjectFromTasks(fresh, [oldMeshTask(name), ownMesh]);
    expect(hydrated.nodes.find((n) => n.kind === 'image_to_3d').data.meshUrl).toContain('job-own-mesh');
    expect(getStudioFreshRunStartMs(hydrated)).toBe(0);
    expect(hydrated.data?.freshRunStartedAt).toBeUndefined();
  });

  it('a fresh run still adopts its own mesh job created after it started', () => {
    const { project, name } = freshCleared();
    const fresh = setStudioFreshRunStart(project, RUN_START);
    const ownMesh = {
      ...oldMeshTask(name),
      id: 't-new-mesh',
      job_id: 'job-new-mesh',
      createdAt: '2026-10-23T22:40:00.000Z',
      completedAt: '2026-10-23T22:45:00.000Z',
      result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-new-mesh/download' },
    };
    const hydrated = hydrateStudioProjectFromTasks(fresh, [oldMeshTask(name), ownMesh]);
    const mesh = hydrated.nodes.find((n) => n.kind === 'image_to_3d');
    expect(mesh.status).toBe('completed');
    expect(mesh.data.meshUrl).toContain('job-new-mesh');
  });

  it('Continue from last run (mark cleared) still reuses the older mesh', () => {
    const { project, name } = freshCleared();
    const continued = setStudioFreshRunStart(setStudioFreshRunStart(project, RUN_START), null);
    expect(getStudioFreshRunStartMs(continued)).toBe(0);
    expect(continued.data?.freshRunStartedAt).toBeUndefined();
    const hydrated = hydrateStudioProjectFromTasks(continued, [oldMeshTask(name)]);
    const mesh = hydrated.nodes.find((n) => n.kind === 'image_to_3d');
    expect(mesh.status).toBe('completed');
    expect(mesh.data.meshUrl).toContain('job-old-mesh');
  });

  it('no mark leaves the task list unchanged; the mark survives a save round-trip', () => {
    const { project, name } = freshCleared();
    const tasks = [oldMeshTask(name)];
    expect(filterTasksForStudioFreshRun(project, tasks)).toBe(tasks);
    expect(setStudioFreshRunStart(project, null)).toBe(project);
    const saved = JSON.parse(JSON.stringify(setStudioFreshRunStart(project, RUN_START)));
    expect(getStudioFreshRunStartMs(saved)).toBe(Date.parse(RUN_START));
    expect(filterTasksForStudioFreshRun(saved, tasks)).toHaveLength(0);
  });

  it('keeps the fresh-run mark after the mesh lands while clothing from this run is still missing', () => {
    const project = clearStudioStageCardsForNewRun(
      createKreaComposableAvatarBodyTemplate({ prompt: 'body' }),
    );
    const body = setClothingText(
      setStudioFreshRunStart(project, RUN_START),
      'Shoes: blue high top sneakers',
    );
    const ownMesh = {
      ...oldMeshTask(body.name),
      id: 't-own-mesh',
      job_id: 'job-own-mesh',
      createdAt: '2026-10-23T22:40:00.000Z',
      completedAt: '2026-10-23T22:45:00.000Z',
      result: { feature: 'image_to_3d', mesh_url: '/api/v1/system/jobs/job-own-mesh/download' },
    };
    const withMesh = hydrateStudioProjectFromTasks(body, [ownMesh]);
    expect(getStudioFreshRunStartMs(withMesh)).toBe(Date.parse(RUN_START));
    const shoeName = studioClothingObjectName(
      body,
      { label: 'blue high top sneakers', appearance_slot: 'Shoes' },
      0,
    );
    const again = hydrateStudioProjectFromTasks(withMesh, [
      ownMesh,
      {
        id: 't-old-shoes',
        type: 'auto-rigging',
        status: 'completed',
        job_id: 'job-old-shoes',
        created_at: '2026-10-23T14:00:00.000Z',
        options: {
          object_name: shoeName,
          appearance_slot: 'Shoes',
          rig_mode: AUTO_RIG_MODES.APPEARANCE_COMPONENT,
        },
        result: {
          feature: 'auto_rig',
          inputs: { rig_mode: AUTO_RIG_MODES.APPEARANCE_COMPONENT, appearance_slot: 'Shoes' },
          mesh_url: '/api/v1/system/jobs/job-old-shoes/download',
        },
      },
    ]);
    const clothing = again.nodes.find((n) => n.kind === 'appearance_clothing');
    expect(clothing.data.results || []).toHaveLength(0);
    expect(getStudioFreshRunStartMs(again)).toBe(Date.parse(RUN_START));
  });
});
