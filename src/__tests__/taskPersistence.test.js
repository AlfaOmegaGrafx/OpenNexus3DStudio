import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
  TASK_STORAGE_KEY,
  JOB_RETENTION_MS,
  applyJobTimestampsToTask,
  deserializeTaskFromStorage,
  featureToTaskType,
  formatTaskDurationMs,
  formatTaskTimestamp,
  getTaskElapsedMs,
  getTaskPollBudgetMs,
  isApiJobStale,
  isRunningTaskDetached,
  isTaskStale,
  loadPersistedTasks,
  mapApiJobStatusToTaskStatus,
  resolveTaskJobId,
  serializeTaskForStorage,
  summarizeTaskError,
  taskFromApiJob,
  writeTaskStorageSnapshot,
  markJobDeletedLocally,
  isJobDeletedLocally,
  partitionTasksMissingFromApiHistory,
} from '../library/taskPersistence.js';

describe('taskPersistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('serializes tasks without File objects', () => {
    const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
    const stored = serializeTaskForStorage({
      id: 'task_1',
      type: 'image-to-world',
      prompt: 'Room',
      imageFile: file,
      createdAt: new Date('2026-06-09T04:00:00.000Z'),
      updatedAt: new Date('2026-06-09T04:01:00.000Z'),
      status: 'completed',
    });
    expect(stored.hadImageFile).toBe(true);
    expect(stored.imageFile).toBeUndefined();
    expect(stored.createdAt).toBe('2026-06-09T04:00:00.000Z');
  });

  it('round-trips tasks through localStorage', () => {
    const now = new Date();
    writeTaskStorageSnapshot(
      [
        {
          id: 'task_1',
          type: 'image-to-world',
          prompt: 'Room',
          status: 'completed',
          job_id: '07da4284-e8be-4aca-938a-d5e4f9777582',
          createdAt: now,
          updatedAt: now,
          completedAt: now,
        },
      ],
      'http://api.test',
    );
    const restored = loadPersistedTasks('http://api.test');
    expect(restored).toHaveLength(1);
    expect(restored[0].id).toBe('task_1');
    expect(restored[0].job_id).toBe('07da4284-e8be-4aca-938a-d5e4f9777582');
    expect(restored[0].createdAt).toBeInstanceOf(Date);
  });

  it('resolveTaskJobId reads nested and synthetic ids', () => {
    expect(resolveTaskJobId({ job_id: 'abc-123' })).toBe('abc-123');
    expect(resolveTaskJobId({ result: { job_id: 'nested-1' } })).toBe('nested-1');
    expect(resolveTaskJobId({ id: 'job_xyz' })).toBe('xyz');
  });

  it('tracks deleted job ids locally', () => {
    markJobDeletedLocally('job-a');
    expect(isJobDeletedLocally('job-a')).toBe(true);
    expect(isJobDeletedLocally('job-b')).toBe(false);
  });

  it('prunes terminal local tasks missing from a complete API history', () => {
    const now = new Date();
    const tasks = [
      {
        id: 'keep',
        status: 'completed',
        job_id: 'alive-1',
        createdAt: now,
        completedAt: now,
      },
      {
        id: 'drop',
        status: 'completed',
        job_id: 'deleted-on-dgx',
        createdAt: now,
        completedAt: now,
      },
      {
        id: 'running',
        status: 'running',
        job_id: 'not-in-history-yet',
        createdAt: now,
      },
    ];
    const incomplete = partitionTasksMissingFromApiHistory(tasks, ['alive-1'], {
      historyComplete: false,
    });
    expect(incomplete.removed).toHaveLength(0);
    expect(incomplete.kept).toHaveLength(3);

    const complete = partitionTasksMissingFromApiHistory(tasks, ['alive-1'], {
      historyComplete: true,
    });
    expect(complete.kept.map((t) => t.id).sort()).toEqual(['keep', 'running']);
    expect(complete.removed.map((t) => t.id)).toEqual(['drop']);
  });

  it('maps API jobs to UI tasks', () => {
    const task = taskFromApiJob({
      job_id: '07da4284-e8be-4aca-938a-d5e4f9777582',
      feature: 'image_to_world',
      status: 'completed',
      created_at: '2026-06-09T16:53:16.120945',
      started_at: '2026-06-09T16:53:16.488157',
      completed_at: '2026-06-09T16:53:26.493834',
      inputs: { world_name: 'Room' },
      result: {
        world_manifest_url: '/api/v1/system/jobs/07da4284-e8be-4aca-938a-d5e4f9777582/download?asset=manifest',
      },
    });
    expect(task.type).toBe('image-to-world');
    expect(task.status).toBe('completed');
    expect(task.prompt).toBe('Room');
    expect(task.result.world_manifest_url).toContain('asset=manifest');
    expect(task.startedAt).toBeInstanceOf(Date);
    expect(task.completedAt).toBeInstanceOf(Date);
    expect(getTaskElapsedMs(task)).toBe(10005);
  });

  it('taskFromApiJob copies clothing rig_mode from inputs into options', () => {
    const task = taskFromApiJob({
      job_id: 'e19159cc-8bcc-4340-8085-3b2ff3a13901',
      feature: 'auto_rig',
      status: 'completed',
      created_at: '2026-09-14T15:22:37.629511-04:00',
      inputs: {
        rig_mode: 'appearance_component',
        appearance_slot: 'Chest',
        object_name: 'studio_bc_sweatshirt',
      },
      result: {
        mesh_url: '/api/v1/system/jobs/e19159cc-8bcc-4340-8085-3b2ff3a13901/download',
        generation_info: {
          model: 'appearance_component_auto_rig',
          rig_mode: 'appearance_component',
        },
      },
    });
    expect(task.type).toBe('auto-rigging');
    expect(task.options.rig_mode).toBe('appearance_component');
    expect(task.options.appearance_slot).toBe('Chest');
    expect(task.options.object_name).toContain('sweatshirt');
  });

  it('taskFromApiJob prefers clothing_label for Task Manager title', () => {
    const task = taskFromApiJob({
      job_id: '30596c6b-0000-0000-0000-000000000001',
      feature: 'image_to_textured_mesh',
      status: 'completed',
      created_at: '2026-09-15T03:24:25.000Z',
      inputs: {
        clothing_label: 'urban washed blue graphic sweatshirt',
        appearance_slot: 'Chest',
        object_name: 'studio_bc_sweatshirt',
        prompt:
          'urban washed blue graphic sweatshirt, Chest slot wearable for humanoid avatar',
      },
      result: {
        mesh_url: '/api/v1/system/jobs/30596c6b-0000-0000-0000-000000000001/download',
      },
    });
    expect(task.name).toBe('urban washed blue graphic sweatshirt');
    expect(task.options.clothing_label).toBe('urban washed blue graphic sweatshirt');
    expect(task.options.appearance_slot).toBe('Chest');
    expect(task.prompt).toMatch(/urban washed blue graphic sweatshirt/);
  });

  it('enrichTasksWithClothingLabels backfills mesh jobs from sibling auto_rig', async () => {
    const {
      enrichTasksWithClothingLabels,
      humanizeStudioObjectName,
      extractGarmentLabelFromPrompt,
      isApiFeaturePrompt,
      formatStudioPreviewLabel,
    } = await import('../library/taskPersistence.js');
    expect(
      humanizeStudioObjectName(
        'studio_bc_20260914T1909_urban_washed_blue_graphic_sweatshirt_Tex',
      ),
    ).toBe('urban washed blue graphic sweatshirt');
    expect(
      humanizeStudioObjectName(
        'studio_bc_20260916T0339_studio_bc_20260915T1533_urban_washed_blue_graphic_sweatshirt',
      ),
    ).toBe('urban washed blue graphic sweatshirt');
    expect(
      extractGarmentLabelFromPrompt(
        'urban washed blue graphic sweatshirt, Chest slot wearable for humanoid avatar, …',
      ),
    ).toEqual({ label: 'urban washed blue graphic sweatshirt', slot: 'Chest' });
    expect(isApiFeaturePrompt('image_to_textured_mesh')).toBe(true);
    expect(isApiFeaturePrompt('urban washed blue graphic sweatshirt')).toBe(false);
    const { isJunkDisplayName, buildTaskNameFromJob } = await import('../library/taskPersistence.js');
    expect(isJunkDisplayName('202609')).toBe(true);
    expect(isJunkDisplayName('API job')).toBe(true);
    expect(isJunkDisplayName('urban washed blue graphic sweatshirt')).toBe(false);
    expect(humanizeStudioObjectName('studio_bc_202609')).toBe(null);
    expect(
      buildTaskNameFromJob({
        feature: 'auto_rig',
        inputs: { object_name: 'studio_bc_20260915T0000' },
      }),
    ).toBe('Rigged body');
    expect(
      formatStudioPreviewLabel({
        objectName: 'studio_bc_20260916T0345_studio_bc_garbed',
        prompt: 'muscular male, cyberpunk streetwear silhouette, technowear',
        role: 'garbed',
      }),
    ).toBe('Generated Image Fully Clothed Preview');
    expect(
      formatStudioPreviewLabel({
        objectName: 'studio_bc_20260916T0345_asset_garbed',
        prompt:
          'muscular male, full body adult humanoid, wearing a complete outfit, fully dressed and garbed',
      }),
    ).toBe('Generated Image Fully Clothed Preview');
    expect(
      formatStudioPreviewLabel({
        objectName:
          'studio_bc_20260914T1909_urban_washed_blue_graphic_sweatshirt_Tex',
        role: 'mesh',
      }),
    ).toBe('urban washed blue graphic sweatshirt');

    const meshGlb =
      'outputs/meshes/pixal3d_image_to_textured_mesh_upload_bec499cb-4f34-41ac-9bdc-30ed17e649ea_1789413347.glb';
    const tasks = [
      {
        id: 'job_2a18beaf',
        type: 'image-to-3d',
        name: 'Image To 3d',
        prompt: 'image_to_textured_mesh',
        options: {},
        startedAt: new Date('2026-09-14T15:15:47-04:00'),
        result: {
          output_mesh_path: meshGlb,
          inputs: {
            image_path: 'uploads/image/aa/upload_bec499cb-4f34-41ac-9bdc-30ed17e649ea.png',
          },
        },
      },
      {
        id: 'job_e19159cc',
        type: 'auto-rigging',
        name: 'studio_bc_20260914T1909_urban_washed_blue_graphic_sweatshirt_Tex',
        options: {
          rig_mode: 'appearance_component',
          appearance_slot: 'Chest',
          object_name: 'studio_bc_20260914T1909_urban_washed_blue_graphic_sweatshirt_Tex',
          mesh_path: meshGlb,
        },
        result: {
          inputs: {
            mesh_path: meshGlb,
            appearance_slot: 'Chest',
            object_name: 'studio_bc_20260914T1909_urban_washed_blue_graphic_sweatshirt_Tex',
            rig_mode: 'appearance_component',
          },
        },
      },
    ];
    expect(enrichTasksWithClothingLabels(tasks)).toBeGreaterThanOrEqual(1);
    expect(tasks[0].options.clothing_label).toBe('urban washed blue graphic sweatshirt');
    expect(tasks[0].options.appearance_slot).toBe('Chest');
    expect(tasks[0].name).toBe('urban washed blue graphic sweatshirt');
    expect(isApiFeaturePrompt(tasks[0].prompt)).toBe(false);
    // Junk studio_* auto-rig titles get rewritten on the second pass.
    expect(tasks[1].name).toBe('urban washed blue graphic sweatshirt');
  });

  it('rewrites numeric/API-job titles to word labels', async () => {
    const { enrichTasksWithClothingLabels } = await import('../library/taskPersistence.js');
    const tasks = [
      {
        id: 'job_num',
        type: 'auto-rigging',
        name: '202609',
        prompt: '202609',
        options: { object_name: 'studio_bc_20260915T0000' },
        startedAt: new Date('2026-09-15T00:00:00Z'),
      },
      {
        id: 'job_api',
        type: 'image-to-3d',
        name: 'API job',
        prompt: 'API job',
        options: {},
        startedAt: new Date('2026-09-15T00:01:00Z'),
        result: { output_mesh_path: 'outputs/meshes/body.glb' },
      },
    ];
    expect(enrichTasksWithClothingLabels(tasks)).toBeGreaterThanOrEqual(1);
    expect(tasks[0].name).toBe('Rigged body');
    expect(tasks[0].prompt).toBe('');
    expect(tasks[1].name).toBe('Body mesh');
    expect(tasks[1].prompt).toBe('');
  });

  it('formats elapsed durations for task rows', () => {
    expect(formatTaskDurationMs(9500)).toBe('10s');
    expect(formatTaskDurationMs(65000)).toBe('1m 5s');
    expect(formatTaskDurationMs(-1)).toBe('—');
  });

  it('formats task timestamps in US Eastern with mm-dd-yyyy', () => {
    const formatted = formatTaskTimestamp('2026-06-18T20:41:54.127912-04:00');
    expect(formatted).toMatch(/^06-18-2026 \d{1,2}:\d{2}:\d{2} (AM|PM) (EDT|EST)$/);
    expect(formatTaskTimestamp(null)).toBe('—');
  });

  it('applies API timestamps onto running tasks', () => {
    const task = { startedAt: null, completedAt: null };
    applyJobTimestampsToTask(task, {
      created_at: '2026-06-09T16:53:16.120945',
      started_at: '2026-06-09T16:53:16.488157',
      completed_at: '2026-06-09T16:53:26.493834',
    });
    expect(task.startedAt.toISOString()).toBe('2026-06-09T16:53:16.488Z');
    expect(task.completedAt.toISOString()).toBe('2026-06-09T16:53:26.493Z');
  });

  it('maps API statuses to task statuses', () => {
    expect(mapApiJobStatusToTaskStatus('processing')).toBe('running');
    expect(mapApiJobStatusToTaskStatus('completed')).toBe('completed');
    expect(featureToTaskType('image_to_world')).toBe('image-to-world');
  });

  it('summarizes failed task errors to one line', () => {
    expect(summarizeTaskError('Worker process terminated before job completed')).toBe(
      'Worker process terminated before job completed',
    );
    expect(
      summarizeTaskError(
        'Pixal3D inference failed (exit -15):\n\n[SPARSE] Conv backend: flex_gemm\nlong stack…',
      ),
    ).toBe('Pixal3D inference failed (exit -15):');
    expect(summarizeTaskError(`Error: ${'x'.repeat(200)}`).endsWith('…')).toBe(true);
  });

  it('ignores invalid storage payloads', () => {
    localStorage.setItem(TASK_STORAGE_KEY, '{"bad":true}');
    expect(loadPersistedTasks()).toEqual([]);
    expect(deserializeTaskFromStorage(null)).toBeNull();
  });

  it('drops tasks older than 24h on load and save', () => {
    const staleCreated = new Date(Date.now() - JOB_RETENTION_MS - 60_000);
    writeTaskStorageSnapshot(
      [
        {
          id: 'task_stale',
          type: 'image-to-3d',
          prompt: 'old',
          status: 'completed',
          job_id: 'stale-job-1',
          createdAt: staleCreated,
          updatedAt: staleCreated,
          completedAt: staleCreated,
        },
        {
          id: 'task_fresh',
          type: 'image-to-3d',
          prompt: 'new',
          status: 'completed',
          job_id: 'fresh-job-1',
          createdAt: new Date(),
          updatedAt: new Date(),
          completedAt: new Date(),
        },
      ],
      'http://api.test',
    );
    const restored = loadPersistedTasks('http://api.test');
    expect(restored).toHaveLength(1);
    expect(restored[0].id).toBe('task_fresh');
    expect(isTaskStale({ status: 'running', createdAt: staleCreated })).toBe(true);
    expect(
      isApiJobStale({
        job_id: 'old',
        status: 'completed',
        created_at: staleCreated.toISOString(),
        completed_at: staleCreated.toISOString(),
      }),
    ).toBe(true);
  });

  it('isRunningTaskDetached uses poll budget and statusPollingUnavailable grace', () => {
    const now = Date.parse('2026-06-21T12:00:00.000Z');
    const recent = new Date(now - 5 * 60 * 1000);
    const oldMesh = new Date(now - getTaskPollBudgetMs({ type: 'auto-rig' }) - 1000);
    const oldWorld = new Date(now - getTaskPollBudgetMs({ type: 'image-to-world' }) - 1000);

    expect(
      isRunningTaskDetached(
        { status: 'running', type: 'auto-rig', startedAt: recent },
        now,
      ),
    ).toBe(false);
    expect(
      isRunningTaskDetached(
        { status: 'running', type: 'auto-rig', startedAt: oldMesh },
        now,
      ),
    ).toBe(true);
    expect(
      isRunningTaskDetached(
        { status: 'running', type: 'image-to-world', startedAt: oldWorld },
        now,
      ),
    ).toBe(true);
    expect(
      isRunningTaskDetached(
        {
          status: 'running',
          startedAt: new Date(now - 20 * 60 * 1000),
          result: { statusPollingUnavailable: true },
        },
        now,
      ),
    ).toBe(true);
  });
});
