import { describe, it, expect, vi } from 'vitest';
import {
  createKreaTrellisMultiviewTemplate,
  createKreaTrellisTemplate,
  createKreaMageTrellisTemplate,
  createKreaComposableAvatarBodyTemplate,
  setPromptText,
  setEditPrompt,
  setClothingText,
  setClothingEditPrompt,
  setClothingLocked,
  setClothingUploadedImage,
  updateNode,
} from '../library/studioGraph.js';
import { runStudioPipeline, fetchImageAsFile, resumeGarbedBodyPreview } from '../library/studioGraphExecutor.js';

function withCompletedBodyRig(project, jobId = 'body-rig-1') {
  return {
    ...project,
    nodes: project.nodes.map((n) =>
      n.kind === 'auto_rigging'
        ? {
            ...n,
            status: 'completed',
            data: { ...n.data, jobId, meshUrl: `/api/v1/system/jobs/${jobId}/download` },
          }
        : n,
    ),
  };
}

function riggedClothingProject() {
  let project = createKreaComposableAvatarBodyTemplate({
    prompt: 'runner',
    projectName: 'Outfit',
    clothingText: 'Chest: navy hoodie\nLegs: charcoal joggers',
  });
  project = setPromptText(project, 'runner');
  project = setClothingText(project, 'Chest: navy hoodie\nLegs: charcoal joggers');
  return project;
}

function outfitFetchMock(calls) {
  return vi.fn(async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', body: init.body || null });
    if (String(url).includes('/auto-rigging/combine-outfit')) {
      return { ok: true, status: 200, json: async () => ({ job_id: 'combo-1', status: 'processing' }) };
    }
    if (String(url).includes('/system/jobs/combo-1')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: 'completed', result: { file_size_bytes: 123 } }),
      };
    }
    return { ok: true, status: 200, blob: async () => new Blob(['glb'], { type: 'model/gltf-binary' }) };
  });
}

function rigTaskMock() {
  let seq = 0;
  return vi.fn(async (taskData) => {
    seq += 1;
    const id = `${taskData.type}-${seq}`;
    if (taskData.type === 'text-to-image') {
      return { job_id: id, status: 'completed', image_url: `/api/v1/system/jobs/${id}/download` };
    }
    if (taskData.type === 'image-to-3d') {
      return { job_id: id, status: 'completed', mesh_url: `/api/v1/system/jobs/${id}/download` };
    }
    return { job_id: id, feature: 'auto_rig', status: 'completed', mesh_url: `/api/v1/system/jobs/${id}/download` };
  });
}

describe('studioGraphExecutor', () => {
  it('fetchImageAsFile builds a File from a successful fetch', async () => {
    const blob = new Blob(['png'], { type: 'image/png' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => blob,
      })),
    );

    const file = await fetchImageAsFile(
      '/api/v1/system/jobs/abc/download',
      'http://127.0.0.1:7842',
      'out.png',
    );
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('out.png');
    vi.unstubAllGlobals();
  });

  it('runStudioPipeline Mage Edit template chains Krea → image-edit → mesh', async () => {
    let project = createKreaMageTrellisTemplate({
      prompt: 'red cube',
      editPrompt: 'plain white background',
      projectName: 'CubeEdit',
    });
    project = setPromptText(project, 'red cube');
    project = setEditPrompt(project, 'plain white background');

    const createAndStartTask = vi
      .fn()
      .mockResolvedValueOnce({
        job_id: 'img1',
        feature: 'text_to_image',
        status: 'completed',
      })
      .mockResolvedValueOnce({
        job_id: 'edit1',
        feature: 'image_edit',
        status: 'completed',
      })
      .mockResolvedValueOnce({
        job_id: 'mesh1',
        feature: 'image_to_textured_mesh',
        mesh_url: '/api/v1/system/jobs/mesh1/download',
        status: 'completed',
      });
    const listTasks = vi.fn(() => []);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['x'], { type: 'image/png' }),
      })),
    );

    const next = await runStudioPipeline(
      project,
      {
        createAndStartTask,
        listTasks,
        apiEndpoint: 'http://127.0.0.1:7842',
      },
      { until: 'image_to_3d' },
    );
    expect(createAndStartTask).toHaveBeenCalledTimes(3);
    expect(createAndStartTask.mock.calls[0][0].type).toBe('text-to-image');
    expect(createAndStartTask.mock.calls[1][0].type).toBe('image-edit');
    expect(createAndStartTask.mock.calls[1][0].prompt).toBe('plain white background');
    expect(createAndStartTask.mock.calls[2][0].type).toBe('image-to-3d');
    expect(next.nodes.find((n) => n.kind === 'image_edit').status).toBe('completed');
    vi.unstubAllGlobals();
  });

  it('runStudioPipeline single-image TRELLIS.2 template runs one Krea job', async () => {
    let project = createKreaTrellisTemplate({ prompt: 'red cube', projectName: 'Cube' });
    project = setPromptText(project, 'red cube');

    const createAndStartTask = vi
      .fn()
      .mockResolvedValueOnce({
        job_id: 'img1',
        feature: 'text_to_image',
        status: 'completed',
      })
      .mockResolvedValueOnce({
        job_id: 'mesh1',
        feature: 'image_to_textured_mesh',
        mesh_url: '/api/v1/system/jobs/mesh1/download',
        status: 'completed',
      });
    const listTasks = vi.fn(() => [
      {
        id: 'text-to-image_1',
        type: 'text-to-image',
        job_id: 'img1',
        result: { job_id: 'img1', feature: 'text_to_image' },
      },
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['x'], { type: 'image/png' }),
      })),
    );

    const next = await runStudioPipeline(
      project,
      {
        createAndStartTask,
        listTasks,
        apiEndpoint: 'http://127.0.0.1:7842',
      },
      { until: 'image_to_3d' },
    );
    expect(createAndStartTask).toHaveBeenCalledTimes(2);
    expect(createAndStartTask.mock.calls[0][0].type).toBe('text-to-image');
    expect(createAndStartTask.mock.calls[1][0].type).toBe('image-to-3d');
    expect(createAndStartTask.mock.calls[1][0].options.use_multiview_mesh).toBeFalsy();
    expect(next.nodes.find((n) => n.kind === 'image_to_3d').data.modelPreference).toBe(
      'pixal3d_image_to_textured_mesh',
    );
    vi.unstubAllGlobals();
  });

  it('runStudioPipeline generates 6 orthographic views then multiview mesh', async () => {
    let project = createKreaTrellisMultiviewTemplate({
      prompt: 'dragon knight',
      projectName: 'Knight',
    });
    project = setPromptText(project, 'dragon knight');

    let jobCounter = 0;
    const createAndStartTask = vi.fn(async (taskData) => {
      jobCounter += 1;
      const jobId = `job_${jobCounter}`;
      if (taskData.type === 'text-to-image') {
        return { job_id: jobId, feature: 'text_to_image', status: 'completed' };
      }
      return {
        job_id: jobId,
        feature: 'image_to_textured_mesh',
        mesh_url: `/api/v1/system/jobs/${jobId}/download`,
        status: 'completed',
      };
    });

    const listTasks = vi.fn(() =>
      Array.from({ length: jobCounter }, (_, i) => ({
        id: `text-to-image_${i + 1}`,
        type: 'text-to-image',
        job_id: `job_${i + 1}`,
        result: { job_id: `job_${i + 1}`, feature: 'text_to_image' },
      })),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['x'], { type: 'image/png' }),
      })),
    );

    const next = await runStudioPipeline(
      project,
      {
        createAndStartTask,
        listTasks,
        apiEndpoint: 'http://127.0.0.1:7842',
      },
      { until: 'image_to_3d' },
    );

    // 6 Krea views + 1 TRELLIS
    expect(createAndStartTask).toHaveBeenCalledTimes(7);
    const imageCalls = createAndStartTask.mock.calls.filter((c) => c[0].type === 'text-to-image');
    expect(imageCalls).toHaveLength(6);
    const seeds = imageCalls.map((c) => c[0].options.model_parameters?.seed);
    expect(new Set(seeds).size).toBe(1);
    expect(seeds[0]).toEqual(expect.any(Number));
    expect(imageCalls.every((c) => c[0].prompt.includes('character turnaround'))).toBe(true);

    const meshCall = createAndStartTask.mock.calls.find((c) => c[0].type === 'image-to-3d');
    expect(meshCall[0].options.use_multiview_mesh).toBe(true);
    expect(meshCall[0].options.model_preference).toBe('pixal3d_image_to_textured_mesh');
    expect(meshCall[0].options.reference_image_files).toHaveLength(5);
    expect(meshCall[0].imageFile).toBeInstanceOf(File);

    const imageNode = next.nodes.find((n) => n.kind === 'text_to_image');
    expect(imageNode.status).toBe('completed');
    expect(imageNode.data.views).toHaveLength(6);
    expect(imageNode.data.multiviewSeed).toEqual(expect.any(Number));

    vi.unstubAllGlobals();
  });

  it('runStudioPipeline until text_to_image skips mesh', async () => {
    let project = createKreaTrellisTemplate({ prompt: 'red cube', projectName: 'Cube' });
    project = setPromptText(project, 'red cube');

    const createAndStartTask = vi.fn().mockResolvedValueOnce({
      job_id: 'img1',
      feature: 'text_to_image',
      status: 'completed',
    });
    const listTasks = vi.fn(() => [
      {
        id: 'text-to-image_1',
        type: 'text-to-image',
        job_id: 'img1',
        result: { job_id: 'img1', feature: 'text_to_image' },
      },
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['x'], { type: 'image/png' }),
      })),
    );

    await runStudioPipeline(
      project,
      { createAndStartTask, listTasks, apiEndpoint: 'http://127.0.0.1:7842' },
      { until: 'text_to_image' },
    );
    expect(createAndStartTask).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });


  it('skips completed mesh and continues to auto_rigging for Body+Cloth resume', async () => {
    const project = createKreaComposableAvatarBodyTemplate({ prompt: 'athlete in briefs' });
    const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
    const withMesh = updateNode(project, mesh.id, {
      status: 'completed',
      data: {
        jobId: 'job-mesh-done',
        meshUrl: '/api/v1/system/jobs/job-mesh-done/download',
        completedAt: '2026-09-12T12:00:00.000Z',
      },
    });
    const createAndStartTask = vi.fn(async (taskData) => {
      if (taskData.type === 'image-to-3d') {
        throw new Error('should not re-queue mesh');
      }
      if (taskData.type === 'auto-rigging') {
        return {
          job_id: 'job-wrap',
          status: 'completed',
          result: {
            feature: 'template_wrap',
            mesh_url: '/api/v1/system/jobs/job-wrap/download',
          },
        };
      }
      if (taskData.type === 'text-to-image' || taskData.type?.includes('image')) {
        return {
          job_id: 'job-cloth',
          status: 'completed',
          result: { image_url: '/api/v1/system/jobs/job-cloth/download' },
        };
      }
      return { job_id: 'job-x', status: 'completed', result: {} };
    });
    const next = await runStudioPipeline(
      withMesh,
      { createAndStartTask, apiEndpoint: '/__dev_dgx_proxy', onProjectChange: () => {} },
      { skipKinds: ['text_to_image'], skipArc2AvatarHead: true },
    );
    expect(createAndStartTask.mock.calls.some((c) => c[0]?.type === 'image-to-3d')).toBe(false);
    expect(createAndStartTask.mock.calls.some((c) => c[0]?.type === 'auto-rigging')).toBe(true);
    const rig = next.nodes.find((n) => n.kind === 'auto_rigging');
    expect(rig.status).toBe('completed');
  });

  it('runStudioPipeline continues to auto_rigging after mesh', async () => {
    let project = createKreaTrellisTemplate({ prompt: 'red cube', projectName: 'Cube' });
    project = setPromptText(project, 'red cube');

    const createAndStartTask = vi
      .fn()
      .mockResolvedValueOnce({
        job_id: 'img1',
        feature: 'text_to_image',
        status: 'completed',
      })
      .mockResolvedValueOnce({
        job_id: 'mesh1',
        feature: 'image_to_textured_mesh',
        mesh_url: '/api/v1/system/jobs/mesh1/download',
        status: 'completed',
      })
      .mockResolvedValueOnce({
        job_id: 'rig1',
        feature: 'auto_rig',
        mesh_url: '/api/v1/system/jobs/rig1/download',
        status: 'completed',
      });
    const listTasks = vi.fn(() => [
      {
        id: 'text-to-image_1',
        type: 'text-to-image',
        job_id: 'img1',
        result: { job_id: 'img1', feature: 'text_to_image' },
      },
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['x'], { type: 'model/gltf-binary' }),
      })),
    );

    const next = await runStudioPipeline(project, {
      createAndStartTask,
      listTasks,
      apiEndpoint: 'http://127.0.0.1:7842',
    });
    expect(createAndStartTask).toHaveBeenCalledTimes(3);
    expect(createAndStartTask.mock.calls[2][0].type).toBe('auto-rigging');
    expect(createAndStartTask.mock.calls[2][0].options.model_preference).toBe(
      'skintokens_auto_rig',
    );
    expect(createAndStartTask.mock.calls[2][0].options.studio_input_mesh_job_id).toBe('mesh1');
    expect(createAndStartTask.mock.calls[2][1]).toBeFalsy();
    expect(next.nodes.find((n) => n.kind === 'auto_rigging').status).toBe('completed');
    expect(next.nodes.find((n) => n.kind === 'export_asset').data.meshUrl).toContain('rig1');
    vi.unstubAllGlobals();
  });

  it('Body+Cloth auto-rig does not pass a GLB File when the mesh job id is known', async () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'techwear runner',
      projectName: 'Runner',
      clothingText: 'Chest: navy hoodie',
    });
    project = setPromptText(project, 'techwear runner');
    project = setClothingText(project, 'Chest: navy hoodie');

    let seq = 0;
    const createAndStartTask = vi.fn(async (taskData, modelData) => {
      seq += 1;
      const id = `${taskData.type}-${seq}`;
      if (taskData.type === 'auto-rigging') {
        expect(modelData).toBeFalsy();
        expect(taskData.options.studio_input_mesh_job_id).toBeTruthy();
      }
      if (taskData.type === 'text-to-image') {
        return {
          job_id: id,
          feature: 'text_to_image',
          status: 'completed',
          image_url: `/api/v1/system/jobs/${id}/download`,
        };
      }
      if (taskData.type === 'image-to-3d') {
        return {
          job_id: id,
          feature: 'image_to_textured_mesh',
          mesh_url: `/api/v1/system/jobs/${id}/download`,
          status: 'completed',
        };
      }
      return {
        job_id: id,
        feature: 'auto_rig',
        mesh_url: `/api/v1/system/jobs/${id}/download`,
        status: 'completed',
      };
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['png'], { type: 'image/png' }),
      })),
    );

    const next = await runStudioPipeline(
      project,
      {
        createAndStartTask,
        listTasks: () => [],
        apiEndpoint: 'http://127.0.0.1:7842',
      },
      { skipArc2AvatarHead: true },
    );

    const rigCalls = createAndStartTask.mock.calls.filter((c) => c[0].type === 'auto-rigging');
    expect(rigCalls.length).toBe(2);
    expect(rigCalls.every((c) => !c[1])).toBe(true);
    const meshCalls = createAndStartTask.mock.calls.filter((c) => c[0].type === 'image-to-3d');
    expect(meshCalls.length).toBeGreaterThanOrEqual(2);
    expect(meshCalls.every((c) => c[0].options.model_preference === 'pixal3d_image_to_textured_mesh')).toBe(
      true,
    );
    expect(next.nodes.find((n) => n.kind === 'appearance_clothing').status).toBe('completed');
    vi.unstubAllGlobals();
  });

  it('keeps remaining clothing items when one garment mesh fails', async () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'techwear runner',
      projectName: 'Runner',
      clothingText: 'Chest: navy hoodie\nNeck: silver scarf',
    });
    project = setPromptText(project, 'techwear runner');
    project = setClothingText(project, 'Chest: navy hoodie\nNeck: silver scarf');

    let seq = 0;
    const createAndStartTask = vi.fn(async (taskData) => {
      seq += 1;
      const id = `${taskData.type}-${seq}`;
      if (
        taskData.type === 'image-to-3d' &&
        String(taskData.options?.object_name || '').includes('scarf')
      ) {
        throw new Error('simulated mesh failure');
      }
      if (taskData.type === 'text-to-image') {
        return {
          job_id: id,
          feature: 'text_to_image',
          status: 'completed',
          image_url: `/api/v1/system/jobs/${id}/download`,
        };
      }
      if (taskData.type === 'image-to-3d') {
        return {
          job_id: id,
          feature: 'image_to_textured_mesh',
          mesh_url: `/api/v1/system/jobs/${id}/download`,
          status: 'completed',
        };
      }
      return {
        job_id: id,
        feature: 'auto_rig',
        mesh_url: `/api/v1/system/jobs/${id}/download`,
        status: 'completed',
      };
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['png'], { type: 'image/png' }),
      })),
    );

    const next = await runStudioPipeline(
      project,
      {
        createAndStartTask,
        listTasks: () => [],
        apiEndpoint: 'http://127.0.0.1:7842',
      },
      { skipArc2AvatarHead: true },
    );

    const clothing = next.nodes.find((n) => n.kind === 'appearance_clothing');
    expect(clothing.status).toBe('completed');
    const results = clothing.data.results || [];
    expect(results.some((r) => r.error && String(r.objectName || '').includes('scarf'))).toBe(
      true,
    );
    expect(results.some((r) => r.traitUrl && String(r.objectName || '').includes('hoodie'))).toBe(
      true,
    );
    vi.unstubAllGlobals();
  });

  it('Body+Cloth creates clothed preview while mesh still uses nude image', async () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'athletic runner',
      projectName: 'GarbedPreview',
      clothingText: 'Chest: navy hoodie',
    });
    project = setPromptText(project, 'athletic runner');
    project = setClothingText(project, 'Chest: navy hoodie');

    let seq = 0;
    const createAndStartTask = vi.fn(async (taskData) => {
      seq += 1;
      const id = `${taskData.type}-${seq}`;
      if (taskData.type === 'text-to-image') {
        return {
          job_id: id,
          feature: 'text_to_image',
          status: 'completed',
          image_url: `/api/v1/system/jobs/${id}/download`,
        };
      }
      if (taskData.type === 'image-to-3d') {
        return {
          job_id: id,
          feature: 'image_to_textured_mesh',
          mesh_url: `/api/v1/system/jobs/${id}/download`,
          status: 'completed',
        };
      }
      return {
        job_id: id,
        feature: 'auto_rig',
        mesh_url: `/api/v1/system/jobs/${id}/download`,
        status: 'completed',
      };
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => ({
        ok: true,
        blob: async () =>
          new Blob([String(url)], {
            type: String(url).includes('.glb') ? 'model/gltf-binary' : 'image/png',
          }),
      })),
    );

    const next = await runStudioPipeline(
      project,
      {
        createAndStartTask,
        listTasks: () => [],
        apiEndpoint: 'http://127.0.0.1:7842',
      },
      { skipArc2AvatarHead: true, until: 'image_to_3d' },
    );

    const imageNode = next.nodes.find((n) => n.kind === 'text_to_image');
    expect(imageNode.status).toBe('completed');
    expect(imageNode.data.imageUrl).toBeTruthy();
    expect(imageNode.data.garbedImageUrl).toBeTruthy();
    expect(imageNode.data.garbedImageUrl).not.toBe(imageNode.data.imageUrl);

    const textCalls = createAndStartTask.mock.calls.filter((c) => c[0].type === 'text-to-image');
    expect(textCalls.length).toBeGreaterThanOrEqual(2);
    const nudeJob = String(imageNode.data.jobId || '');
    const bodyMeshCall = createAndStartTask.mock.calls.find((c) => c[0].type === 'image-to-3d');
    expect(bodyMeshCall).toBeTruthy();
    // Mesh input file is fetched from nude imageUrl (job download path).
    expect(nudeJob).toBeTruthy();
    expect(String(imageNode.data.imageUrl)).toContain(nudeJob);
    vi.unstubAllGlobals();
  });

  it('resume after a finished body image still creates the clothed preview then mesh', async () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'athletic runner',
      projectName: 'ResumeBody',
      clothingText: 'Chest: navy hoodie',
    });
    project = setPromptText(project, 'athletic runner');
    project = setClothingText(project, 'Chest: navy hoodie');
    const imageId = project.nodes.find((n) => n.kind === 'text_to_image').id;
    project = {
      ...project,
      nodes: project.nodes.map((n) =>
        n.id === imageId
          ? {
              ...n,
              status: 'completed',
              data: {
                ...n.data,
                imageUrl: '/api/v1/system/jobs/nude-body/download',
                jobId: 'nude-body',
              },
            }
          : n,
      ),
    };

    let seq = 0;
    const createAndStartTask = vi.fn(async (taskData) => {
      seq += 1;
      const id = `${taskData.type}-${seq}`;
      if (taskData.type === 'text-to-image') {
        return {
          job_id: id,
          feature: 'text_to_image',
          status: 'completed',
          image_url: `/api/v1/system/jobs/${id}/download`,
        };
      }
      return {
        job_id: id,
        feature: 'image_to_textured_mesh',
        mesh_url: `/api/v1/system/jobs/${id}/download`,
        status: 'completed',
      };
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => ({
        ok: true,
        blob: async () => new Blob([String(url)], { type: 'image/png' }),
      })),
    );

    const next = await runStudioPipeline(
      project,
      {
        createAndStartTask,
        listTasks: () => [],
        apiEndpoint: 'http://127.0.0.1:7842',
      },
      {
        skipArc2AvatarHead: true,
        skipKinds: ['text_to_image'],
        ensureGarbedPreview: true,
        until: 'image_to_3d',
      },
    );

    const imageNode = next.nodes.find((n) => n.kind === 'text_to_image');
    expect(imageNode.data.imageUrl).toContain('nude-body');
    expect(imageNode.data.jobId).toBe('nude-body');
    expect(imageNode.data.garbedImageUrl).toBeTruthy();
    expect(imageNode.data.garbedImageUrl).not.toContain('nude-body');
    const textCalls = createAndStartTask.mock.calls.filter((c) => c[0].type === 'text-to-image');
    expect(textCalls).toHaveLength(1);
    expect(textCalls[0][0].options.studio_preview_role).toBe('garbed');
    const meshNode = next.nodes.find((n) => n.kind === 'image_to_3d');
    expect(meshNode.status).toBe('completed');
    vi.unstubAllGlobals();
  });

  it('resumeGarbedBodyPreview follows a saved body image without regenerating it', async () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'athletic runner',
      projectName: 'ResumeGarbed',
      clothingText: 'Chest: navy hoodie',
    });
    project = setPromptText(project, 'athletic runner');
    project = setClothingText(project, 'Chest: navy hoodie');
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: {
        imageUrl: '/api/v1/system/jobs/nude-body/download',
        jobId: 'nude-body',
      },
    });
    const createAndStartTask = vi.fn(async () => ({
      job_id: 'garbed-1',
      feature: 'text_to_image',
      status: 'completed',
      image_url: '/api/v1/system/jobs/garbed-1/download',
    }));
    const next = await resumeGarbedBodyPreview(project, {
      createAndStartTask,
      listTasks: () => [],
      apiEndpoint: 'http://127.0.0.1:7842',
    });
    const imageNode = next.nodes.find((n) => n.kind === 'text_to_image');
    expect(imageNode.data.imageUrl).toContain('nude-body');
    expect(imageNode.data.jobId).toBe('nude-body');
    expect(imageNode.data.garbedImageUrl).toContain('garbed-1');
    expect(createAndStartTask).toHaveBeenCalledTimes(1);
    expect(createAndStartTask.mock.calls[0][0].options.studio_preview_role).toBe('garbed');
    const garbedPrompt = createAndStartTask.mock.calls[0][0].prompt;
    expect(garbedPrompt).toContain('ICT humanoid template head');
    expect(garbedPrompt).toContain('each finger separately visible');
    expect(garbedPrompt).toContain('fingernail on the thumb and on every finger');
  });

  it('clothing force-rerun with editPrompt runs Mage Edit then remesh', async () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'runner',
      projectName: 'MageCloth',
      clothingText: 'Chest: navy hoodie',
    });
    project = setPromptText(project, 'runner');
    project = setClothingText(project, 'Chest: navy hoodie');
    project = setClothingEditPrompt(project, 0, 'cleaner silhouette, white background');

    const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
    project = withCompletedBodyRig(project);
    project = {
      ...project,
      nodes: project.nodes.map((n) =>
        n.id === clothingNode.id
          ? {
              ...n,
              status: 'completed',
              data: {
                ...n.data,
                results: [
                  {
                    label: 'navy hoodie',
                    appearance_slot: 'Chest',
                    objectName: 'navy_hoodie_magecloth_garment',
                    imageUrl: '/api/v1/system/jobs/garment-img/download',
                    imageJobId: 'garment-img',
                    meshUrl: '/api/v1/system/jobs/garment-mesh/download',
                    meshJobId: 'garment-mesh',
                    traitUrl: '/api/v1/system/jobs/garment-rig/download',
                    jobId: 'garment-rig',
                  },
                ],
              },
            }
          : n,
      ),
    };

    let seq = 0;
    const createAndStartTask = vi.fn(async (taskData) => {
      seq += 1;
      const id = `${taskData.type}-${seq}`;
      if (taskData.type === 'image-edit') {
        return {
          job_id: id,
          feature: 'image_edit',
          status: 'completed',
          image_url: `/api/v1/system/jobs/${id}/download`,
        };
      }
      if (taskData.type === 'image-to-3d') {
        return {
          job_id: id,
          feature: 'image_to_textured_mesh',
          mesh_url: `/api/v1/system/jobs/${id}/download`,
          status: 'completed',
        };
      }
      return {
        job_id: id,
        feature: 'auto_rig',
        mesh_url: `/api/v1/system/jobs/${id}/download`,
        status: 'completed',
      };
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['png'], { type: 'image/png' }),
      })),
    );

    const next = await runStudioPipeline(
      project,
      {
        createAndStartTask,
        listTasks: () => [],
        apiEndpoint: 'http://127.0.0.1:7842',
      },
      {
        skipKinds: ['text_to_image', 'image_to_3d', 'auto_rigging'],
        clothingIndexes: [0],
        forceClothingIndexes: [0],
        skipArc2AvatarHead: true,
        skipCombinedOutfit: true,
      },
    );

    const types = createAndStartTask.mock.calls.map((c) => c[0].type);
    expect(types[0]).toBe('image-edit');
    expect(createAndStartTask.mock.calls[0][0].prompt).toMatch(/cleaner silhouette/i);
    expect(types).toContain('image-to-3d');
    expect(types).toContain('auto-rigging');
    expect(types.filter((t) => t === 'text-to-image')).toHaveLength(0);
    const results = next.nodes.find((n) => n.kind === 'appearance_clothing')?.data?.results || [];
    expect(results[0]?.imageUrl).toBeTruthy();
    expect(results[0]?.traitUrl).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('a locked uploaded image with no rig still meshes and rigs, then later runs skip it', async () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'runner',
      projectName: 'LockedUpload',
      clothingText: 'Chest: navy hoodie',
    });
    project = setPromptText(project, 'runner');
    project = setClothingText(project, 'Chest: navy hoodie');
    project = setClothingLocked(project, 0, true);
    project = setClothingUploadedImage(project, 0, {
      imageUrl: '/api/v1/system/jobs/uploaded-hoodie/download',
    });
    project = withCompletedBodyRig(project);

    const createAndStartTask = vi.fn(async (taskData) => {
      const id = taskData.type === 'image-to-3d' ? 'hoodie-mesh' : 'hoodie-rig';
      if (taskData.type === 'image-to-3d') {
        return {
          job_id: id,
          feature: 'image_to_textured_mesh',
          mesh_url: `/api/v1/system/jobs/${id}/download`,
          status: 'completed',
        };
      }
      return {
        job_id: id,
        feature: 'auto_rig',
        mesh_url: `/api/v1/system/jobs/${id}/download`,
        status: 'completed',
      };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['png'], { type: 'image/png' }),
      })),
    );
    const deps = {
      createAndStartTask,
      listTasks: () => [],
      apiEndpoint: 'http://127.0.0.1:7842',
    };
    const opts = {
      skipKinds: ['text_to_image', 'image_to_3d', 'auto_rigging'],
      clothingIndexes: [0],
      forceClothingIndexes: [0],
      skipArc2AvatarHead: true,
      skipCombinedOutfit: true,
    };
    const generated = await runStudioPipeline(project, deps, opts);
    const types = createAndStartTask.mock.calls.map((c) => c[0].type);
    expect(types).toEqual(['image-to-3d', 'auto-rigging']);
    const generatedRow = generated.nodes.find((n) => n.kind === 'appearance_clothing')?.data?.results?.[0];
    expect(generatedRow?.imageUrl).toBe('/api/v1/system/jobs/uploaded-hoodie/download');
    expect(generatedRow?.imageSource).toBe('upload');
    expect(generatedRow?.traitUrl).toBeTruthy();

    createAndStartTask.mockClear();
    const skipped = await runStudioPipeline(generated, deps, opts);
    expect(createAndStartTask).not.toHaveBeenCalled();
    const skippedRow = skipped.nodes.find((n) => n.kind === 'appearance_clothing')?.data?.results?.[0];
    expect(skippedRow?.traitUrl).toBe(generatedRow?.traitUrl);
    vi.unstubAllGlobals();
  });

  it('splits an unrigged piece from the fully clothed preview instead of Krea', async () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'runner',
      projectName: 'PreviewSplit',
      clothingText: 'Chest: navy hoodie',
    });
    project = setPromptText(project, 'runner');
    project = setClothingText(project, 'Chest: navy hoodie');
    project = withCompletedBodyRig(project);
    project = {
      ...project,
      nodes: project.nodes.map((n) =>
        n.kind === 'text_to_image'
          ? {
              ...n,
              data: {
                ...n.data,
                garbedImageUrl: '/api/v1/system/jobs/preview/download',
                garbedJobId: 'preview',
              },
            }
          : n.kind === 'appearance_clothing'
            ? {
                ...n,
                data: {
                  ...n.data,
                  results: [
                    {
                      label: 'navy hoodie',
                      appearance_slot: 'Chest',
                      imageUrl: '/api/v1/system/jobs/krea-old/download',
                      imageJobId: 'krea-old',
                    },
                  ],
                },
              }
            : n,
      ),
    };

    let seq = 0;
    const createAndStartTask = vi.fn(async (taskData) => {
      seq += 1;
      const id = `${taskData.type}-${seq}`;
      if (taskData.type === 'image-edit') {
        return {
          job_id: id,
          feature: 'image_edit',
          status: 'completed',
          image_url: `/api/v1/system/jobs/${id}/download`,
        };
      }
      if (taskData.type === 'image-to-3d') {
        return {
          job_id: id,
          feature: 'image_to_textured_mesh',
          mesh_url: `/api/v1/system/jobs/${id}/download`,
          status: 'completed',
        };
      }
      return {
        job_id: id,
        feature: 'auto_rig',
        mesh_url: `/api/v1/system/jobs/${id}/download`,
        status: 'completed',
      };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => ({
        ok: true,
        blob: async () => new Blob([String(url)], { type: 'image/png' }),
      })),
    );

    const next = await runStudioPipeline(
      project,
      {
        createAndStartTask,
        listTasks: () => [],
        apiEndpoint: 'http://127.0.0.1:7842',
      },
      {
        skipKinds: ['text_to_image', 'image_to_3d', 'auto_rigging'],
        clothingIndexes: [0],
        skipArc2AvatarHead: true,
        skipCombinedOutfit: true,
      },
    );

    const types = createAndStartTask.mock.calls.map((c) => c[0].type);
    expect(types[0]).toBe('image-edit');
    expect(createAndStartTask.mock.calls[0][0].prompt).toMatch(/navy hoodie/i);
    expect(createAndStartTask.mock.calls[0][0].prompt).toMatch(/isolate only this one garment/i);
    expect(createAndStartTask.mock.calls[0][0].prompt).toMatch(/must stay visible/i);
    expect(createAndStartTask.mock.calls[0][0].prompt).not.toMatch(/NO visible body|NO person/);
    expect(types.filter((t) => t === 'text-to-image')).toHaveLength(0);
    const fetched = globalThis.fetch.mock.calls.map((c) => String(c[0]));
    expect(fetched.some((url) => url.includes('preview'))).toBe(true);
    expect(fetched.some((url) => url.includes('krea-old'))).toBe(false);
    const results = next.nodes.find((n) => n.kind === 'appearance_clothing')?.data?.results || [];
    expect(results[0]?.imageSource).toBe('clothed-preview');
    expect(results[0]?.traitUrl).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('re-mages and re-rigs a piece that already has a rig when the clothed preview exists', async () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'runner',
      projectName: 'PreviewRerig',
      clothingText: 'Chest: navy hoodie',
    });
    project = setPromptText(project, 'runner');
    project = setClothingText(project, 'Chest: navy hoodie');
    project = withCompletedBodyRig(project);
    project = {
      ...project,
      nodes: project.nodes.map((n) =>
        n.kind === 'text_to_image'
          ? {
              ...n,
              data: {
                ...n.data,
                garbedImageUrl: '/api/v1/system/jobs/preview/download',
                garbedJobId: 'preview',
              },
            }
          : n.kind === 'appearance_clothing'
            ? {
                ...n,
                data: {
                  ...n.data,
                  results: [
                    {
                      label: 'navy hoodie',
                      appearance_slot: 'Chest',
                      imageUrl: '/api/v1/system/jobs/krea-old/download',
                      imageJobId: 'krea-old',
                      meshUrl: '/api/v1/system/jobs/old-mesh/download',
                      meshJobId: 'old-mesh',
                      traitUrl: '/api/v1/system/jobs/old-rig/download',
                      jobId: 'old-rig',
                    },
                  ],
                },
              }
            : n,
      ),
    };

    let seq = 0;
    const createAndStartTask = vi.fn(async (taskData) => {
      seq += 1;
      const id = `${taskData.type}-${seq}`;
      if (taskData.type === 'image-edit') {
        return {
          job_id: id,
          feature: 'image_edit',
          status: 'completed',
          image_url: `/api/v1/system/jobs/${id}/download`,
        };
      }
      if (taskData.type === 'image-to-3d') {
        return {
          job_id: id,
          feature: 'image_to_textured_mesh',
          mesh_url: `/api/v1/system/jobs/${id}/download`,
          status: 'completed',
        };
      }
      return {
        job_id: id,
        feature: 'auto_rig',
        mesh_url: `/api/v1/system/jobs/${id}/download`,
        status: 'completed',
      };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['png'], { type: 'image/png' }),
      })),
    );

    const next = await runStudioPipeline(
      project,
      {
        createAndStartTask,
        listTasks: () => [],
        apiEndpoint: 'http://127.0.0.1:7842',
      },
      {
        skipKinds: ['text_to_image', 'image_to_3d', 'auto_rigging'],
        skipArc2AvatarHead: true,
        skipCombinedOutfit: true,
      },
    );

    const types = createAndStartTask.mock.calls.map((c) => c[0].type);
    expect(types[0]).toBe('image-edit');
    expect(types).toContain('image-to-3d');
    expect(types).toContain('auto-rigging');
    expect(types.filter((t) => t === 'text-to-image')).toHaveLength(0);
    const results = next.nodes.find((n) => n.kind === 'appearance_clothing')?.data?.results || [];
    expect(results[0]?.imageSource).toBe('clothed-preview');
    expect(results[0]?.traitUrl).toBeTruthy();
    expect(results[0]?.traitUrl).not.toContain('old-rig');
    expect(results[0]?.meshUrl).not.toContain('old-mesh');
    vi.unstubAllGlobals();
  });

  it('garment without a body auto-rig job errors (no appearance_base fallback)', async () => {
    const project = riggedClothingProject();
    const calls = [];
    vi.stubGlobal('fetch', outfitFetchMock(calls));
    const createAndStartTask = rigTaskMock();
    const next = await runStudioPipeline(
      project,
      { createAndStartTask, listTasks: () => [], apiEndpoint: 'http://127.0.0.1:7842' },
      { skipKinds: ['text_to_image', 'image_to_3d', 'auto_rigging'], skipArc2AvatarHead: true },
    );
    const types = createAndStartTask.mock.calls.map((c) => c[0].type);
    expect(types).not.toContain('auto-rigging');
    const results = next.nodes.find((n) => n.kind === 'appearance_clothing')?.data?.results || [];
    expect(results.length).toBe(2);
    for (const r of results) {
      expect(r.error).toMatch(/No fitted body/);
      expect(r.traitUrl).toBeFalsy();
    }
    expect(calls.some((c) => c.url.includes('combine-outfit'))).toBe(false);
    vi.unstubAllGlobals();
  });

  it('end of run combines body + every rigged piece and Rerun reuses an unchanged merge', async () => {
    const project = withCompletedBodyRig(riggedClothingProject(), 'body-rig-1');
    const calls = [];
    vi.stubGlobal('fetch', outfitFetchMock(calls));
    const createAndStartTask = rigTaskMock();
    const deps = { createAndStartTask, listTasks: () => [], apiEndpoint: 'http://127.0.0.1:7842' };
    const opts = {
      skipKinds: ['text_to_image', 'image_to_3d', 'auto_rigging'],
      skipArc2AvatarHead: true,
      combinePollMs: 0,
    };
    const next = await runStudioPipeline(project, deps, opts);
    const rigCalls = createAndStartTask.mock.calls.filter((c) => c[0].type === 'auto-rigging');
    expect(rigCalls.length).toBe(2);
    for (const c of rigCalls) expect(c[0].options.fit_body_job_id).toBe('body-rig-1');
    const post = calls.filter((c) => c.url.includes('combine-outfit'));
    expect(post.length).toBe(1);
    const body = JSON.parse(post[0].body);
    expect(body.body_job_id).toBe('body-rig-1');
    expect(body.pieces.map((p) => p.slot).sort()).toEqual(['Chest', 'Waist']);
    const exportNode = next.nodes.find((n) => n.kind === 'export_asset');
    expect(exportNode.status).toBe('completed');
    expect(exportNode.data.combinedOutfitUrl).toBe('/api/v1/system/jobs/combo-1/download?asset=vrm');
    expect(exportNode.data.combinedOutfit.slots.sort()).toEqual(['Chest', 'Waist']);

    // Card Rerun / Continue: rigged pieces are skipped and the merge is reused.
    const before = createAndStartTask.mock.calls.length;
    const again = await runStudioPipeline(next, deps, opts);
    expect(createAndStartTask.mock.calls.length).toBe(before);
    expect(calls.filter((c) => c.url.includes('combine-outfit')).length).toBe(1);
    expect(again.nodes.find((n) => n.kind === 'export_asset').data.combinedOutfitUrl).toBe(
      '/api/v1/system/jobs/combo-1/download?asset=vrm',
    );
    vi.unstubAllGlobals();
  });

  it('a locked text-to-image card and a locked clothed preview do not start image jobs', async () => {
    let project = createKreaComposableAvatarBodyTemplate({
      prompt: 'runner',
      projectName: 'Lock',
      clothingText: 'Chest: hoodie',
    });
    project = setPromptText(project, 'runner');
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: {
        imageUrl: '/api/v1/system/jobs/body/download',
        jobId: 'body',
        locked: true,
        garbedLocked: true,
      },
    });
    const createAndStartTask = vi.fn(async () => ({
      job_id: 'should-not-run',
      feature: 'text_to_image',
      status: 'completed',
      image_url: '/api/v1/system/jobs/should-not-run/download',
    }));
    const next = await runStudioPipeline(
      project,
      { createAndStartTask, listTasks: () => [], apiEndpoint: 'http://127.0.0.1:7842' },
      { until: 'text_to_image', forceKinds: ['text_to_image'], skipArc2AvatarHead: true },
    );
    expect(createAndStartTask).not.toHaveBeenCalled();
    const kept = next.nodes.find((n) => n.kind === 'text_to_image');
    expect(kept.data.imageUrl).toContain('body');
    expect(kept.data.garbedImageUrl || null).toBeFalsy();

    const uploaded = updateNode(project, image.id, {
      data: { locked: false, imageSource: 'upload', imageUrl: '/api/v1/system/jobs/up/download' },
    });
    await resumeGarbedBodyPreview(uploaded, {
      createAndStartTask,
      listTasks: () => [],
      apiEndpoint: 'http://127.0.0.1:7842',
    });
    expect(createAndStartTask).not.toHaveBeenCalled();
  });
});
