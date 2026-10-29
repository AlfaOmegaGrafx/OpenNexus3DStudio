import { describe, it, expect } from 'vitest';
import {
  getTaskResultModelUrl,
  getTaskResultMeshUrl,
  getTaskResultMotionUrl,
  getTaskResultFileExtension,
  getTaskResultFbxUrl,
  getAutoRigMetaFromResult,
  resolveTaskModelUrl,
  inferModelFileExtensionFromSource,
  buildJobDownloadUrl,
  extractJobProgress,
  maybeProxyApiAssetUrl,
  enrichCompletedJobPayload,
  normalizeTaskLoadPayload,
  resolveTextToImageDownloadUrl,
  getTaskResultImageUrl,
  isTextToImageTaskResult,
  isTextToMotionTaskResult,
  collapseDevDgxProxyPrefix,
  toApiRelativeAssetPath,
  DEV_DGX_PROXY_PREFIX,
  extractServerMeshPathFromJob,
  isServerFilesystemArtifactPath,
} from '../library/taskModelUrl.js';

describe('taskModelUrl', () => {
  it('extractServerMeshPathFromJob prefers filesystem output over download URLs', () => {
    expect(isServerFilesystemArtifactPath('/outputs/garment.glb')).toBe(true);
    expect(isServerFilesystemArtifactPath('outputs/meshes/a.glb')).toBe(true);
    expect(isServerFilesystemArtifactPath('/api/v1/system/jobs/abc/download')).toBe(false);
    expect(
      extractServerMeshPathFromJob({
        job_id: 'mesh-1',
        status: 'completed',
        result: {
          output_mesh_path: '/outputs/garment.glb',
          mesh_url: '/api/v1/system/jobs/mesh-1/download',
        },
      }),
    ).toBe('/outputs/garment.glb');
    expect(
      extractServerMeshPathFromJob({
        result: { mesh_url: '/api/v1/system/jobs/mesh-1/download' },
      }),
    ).toBeNull();
  });

  it('collapses doubled __dev_dgx_proxy prefixes', () => {
    const id = 'e7b79dee-be07-478b-a386-2686e5e4b9cc';
    const doubled = `${DEV_DGX_PROXY_PREFIX}${DEV_DGX_PROXY_PREFIX}/api/v1/system/jobs/${id}/download`;
    const once = `${DEV_DGX_PROXY_PREFIX}/api/v1/system/jobs/${id}/download`;
    expect(collapseDevDgxProxyPrefix(doubled)).toBe(once);
    expect(resolveTaskModelUrl(doubled, DEV_DGX_PROXY_PREFIX)).toBe(once);
    expect(buildJobDownloadUrl({ modelUrl: once, job_id: id }, id, DEV_DGX_PROXY_PREFIX)).toBe(
      once,
    );
  });

  it('getTaskResultMeshUrl prefers mesh paths over splat sidecars', () => {
    const url = getTaskResultMeshUrl({
      job_id: 'mesh-job',
      feature: 'image_to_textured_mesh',
      output_splat_path: '/outputs/preview.ply',
      output_mesh_path: '/outputs/model.glb',
    });
    expect(url).toBe('/outputs/model.glb');
  });

  it('getTaskResultMeshUrl falls back to job download for mesh jobs', () => {
    expect(getTaskResultMeshUrl({ job_id: 'abc-123', feature: 'auto_rig' })).toBe(
      '/api/v1/system/jobs/abc-123/download',
    );
  });

  it('text-to-image jobs do not resolve as mesh downloads', () => {
    const imageResult = {
      job_id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      feature: 'text_to_image',
      output_image_path: 'outputs/images/krea2_turbo_text_to_image_image_123.png',
      mesh_file_info: { file_extension: '.png' },
      generation_info: { inference_mode: 'local_open_weights', output_format: 'png' },
    };
    expect(isTextToImageTaskResult(imageResult)).toBe(true);
    expect(getTaskResultMeshUrl(imageResult)).toBeNull();
    expect(getTaskResultModelUrl(imageResult)).toBeNull();
    expect(getTaskResultImageUrl(imageResult)).toBe(
      '/api/v1/system/jobs/a1b2c3d4-e5f6-7890-abcd-ef1234567890/download',
    );
    expect(getTaskResultFileExtension(imageResult)).toBe('png');
    const enriched = enrichCompletedJobPayload(imageResult, imageResult.job_id, 'text-to-image');
    expect(enriched.mesh_url).toBeUndefined();
    expect(enriched.image_url).toBe(
      '/api/v1/system/jobs/a1b2c3d4-e5f6-7890-abcd-ef1234567890/download',
    );
  });

  it('getTaskResultImageUrl prefers relative job download over absolute mesh_url/modelUrl', () => {
    const imageResult = {
      job_id: 'img-job-1',
      feature: 'text_to_image',
      output_image_path: 'outputs/images/krea2_turbo_text_to_image_image_123.png',
      modelUrl: 'http://192.168.1.158:7842/api/v1/system/jobs/img-job-1/download',
      mesh_url: 'http://127.0.0.1:7842/api/v1/system/jobs/img-job-1/download',
    };
    expect(getTaskResultImageUrl(imageResult)).toBe(
      '/api/v1/system/jobs/img-job-1/download',
    );
    expect(
      toApiRelativeAssetPath(
        'http://127.0.0.1:7842/api/v1/system/jobs/abc/download',
      ),
    ).toBe('/api/v1/system/jobs/abc/download');
  });

  it('getTaskResultImageUrl falls back to job download when only job_id is present', () => {
    expect(
      getTaskResultImageUrl({
        job_id: 'img-job-2',
        feature: 'text_to_image',
        output_image_path: 'outputs/images/foo.png',
      }),
    ).toBe('/api/v1/system/jobs/img-job-2/download');
  });

  it('resolveTextToImageDownloadUrl falls back from task row with filesystem path only', () => {
    const url = resolveTextToImageDownloadUrl({
      id: 'job_img-job-3',
      type: 'text-to-image',
      status: 'completed',
      result: {
        job_id: 'img-job-3',
        feature: 'text_to_image',
        output_image_path: 'outputs/images/foo.png',
      },
    });
    expect(url).toBe('/api/v1/system/jobs/img-job-3/download');
  });

  it('text-to-motion jobs do not resolve as mesh downloads', () => {
    const motionResult = {
      job_id: '850ff7ae-1d86-4a7c-b75d-58f78be425b9',
      feature: 'text_to_motion',
      mesh_url: 'http://127.0.0.1:7842/api/v1/system/jobs/850ff7ae/download',
      mesh_file_info: { file_extension: '.json' },
      result: {
        output_studio_motion_path: 'outputs/motions/foo.studio_motion.json',
        generation_info: { output_format: 'studio_motion' },
      },
    };
    expect(isTextToMotionTaskResult(motionResult)).toBe(true);
    expect(getTaskResultMeshUrl(motionResult)).toBeNull();
    expect(getTaskResultModelUrl(motionResult)).toBeNull();
    expect(getTaskResultMotionUrl(motionResult)).toBe(
      'http://127.0.0.1:7842/api/v1/system/jobs/850ff7ae/download',
    );
    const enriched = enrichCompletedJobPayload(motionResult, motionResult.job_id, 'text-to-motion');
    expect(enriched.mesh_url).toBeUndefined();
    expect(enriched.motion_url).toBe(
      'http://127.0.0.1:7842/api/v1/system/jobs/850ff7ae/download',
    );
  });

  it('getTaskResultFileExtension prefers mesh extension when both paths exist', () => {
    const ext = getTaskResultFileExtension(
      {
        output_splat_path: '/outputs/env.ply',
        output_mesh_path: '/outputs/model.glb',
        mesh_file_info: { file_extension: '.ply' },
      },
      { preferMesh: true },
    );
    expect(ext).toBe('glb');
  });

  it('getTaskResultFileExtension returns vrm for clothing / wrap format', () => {
    expect(
      getTaskResultFileExtension({
        format: 'vrm',
        output_mesh_path: '/outputs/rigged/body.vrm',
        mesh_url: '/api/v1/system/jobs/abc/download',
      }),
    ).toBe('vrm');
    expect(
      getTaskResultFileExtension({
        output_vrm_path: '/outputs/rigged/garment.vrm',
        mesh_url: '/api/v1/system/jobs/abc/download',
      }),
    ).toBe('vrm');
  });

  it('extracts mesh_url and nested result paths', () => {
    expect(getTaskResultModelUrl({ modelUrl: '/a.glb' })).toBe('/a.glb');
    expect(getTaskResultModelUrl({ mesh_url: '/b.glb' })).toBe('/b.glb');
    expect(getTaskResultModelUrl({ result: { mesh_url: '/c.glb' } })).toBe('/c.glb');
    expect(getTaskResultModelUrl({ job_id: 'abc-123' })).toBe('/api/v1/system/jobs/abc-123/download');
    expect(getTaskResultModelUrl(null)).toBeNull();
  });

  it('keeps a clothing studio upload on the page', () => {
    expect(resolveTaskModelUrl('/studio-uploads/abc.png', '/__dev_dgx_proxy')).toBe(
      '/studio-uploads/abc.png',
    );
    expect(
      resolveTaskModelUrl('/__dev_dgx_proxy/studio-uploads/abc.png', 'http://192.168.1.10:7842'),
    ).toBe('/studio-uploads/abc.png');
  });

  it('prefixes relative paths with api endpoint', () => {
    expect(resolveTaskModelUrl('/outputs/foo.glb', 'http://192.168.1.10:7842')).toBe(
      'http://192.168.1.10:7842/outputs/foo.glb',
    );
    expect(resolveTaskModelUrl('https://cdn.example/m.glb', 'http://local')).toBe(
      'https://cdn.example/m.glb',
    );
  });

  it('does not guess glb for bare job download URLs (format comes from result)', () => {
    const url =
      'http://dgx-spark.local:7842/api/v1/system/jobs/f51628ad-f2a6-4703-b621-cd2def5cf4c6/download';
    expect(inferModelFileExtensionFromSource(url)).toBe('');
    expect(
      getTaskResultFileExtension({
        format: 'vrm',
        mesh_url: url,
        mesh_file_info: { file_extension: '.vrm' },
      }),
    ).toBe('vrm');
  });

  it('getTaskResultFbxUrl prefers job download with asset=fbx', () => {
    expect(getTaskResultFbxUrl({ job_id: 'rig-job-1' })).toBe(
      '/api/v1/system/jobs/rig-job-1/download?asset=fbx',
    );
  });

  it('template_wrap prefers VRM for mesh URL and extension (animations / humanoid)', () => {
    const wrap = {
      job_id: 'wrap-1',
      format: 'vrm',
      rig_info: { rig_mode: 'template_wrap' },
      output_mesh_path: '/outputs/rigged/body.vrm',
      output_mesh_path_glb: '/outputs/rigged/body.glb',
    };
    expect(getTaskResultMeshUrl(wrap)).toBe(
      '/api/v1/system/jobs/wrap-1/download?asset=vrm',
    );
    expect(getTaskResultFileExtension(wrap)).toBe('vrm');
    expect(
      inferModelFileExtensionFromSource(
        'http://dgx-spark.local:7842/api/v1/system/jobs/wrap-1/download?asset=vrm',
      ),
    ).toBe('vrm');
  });

  it('getTaskResultFbxUrl derives path from output_fbx_path or glb sibling', () => {
    expect(
      getTaskResultFbxUrl({
        output_fbx_path: '/outputs/rigged/model.fbx',
      }),
    ).toBe('/outputs/rigged/model.fbx');
    expect(
      getTaskResultFbxUrl({
        output_mesh_path: '/outputs/rigged/model.glb',
      }),
    ).toBe('/outputs/rigged/model.fbx');
  });

  it('getAutoRigMetaFromResult reads bone_count from nested result', () => {
    const meta = getAutoRigMetaFromResult({
      job_id: 'j1',
      result: { bone_count: 20, rig_info: { rig_mode: 'skeleton' } },
    });
    expect(meta.bone_count).toBe(20);
    expect(meta.job_id).toBe('j1');
    expect(meta.rig_info.rig_mode).toBe('skeleton');
  });

  it('detects fbx for job download with asset=fbx query', () => {
    const url =
      'http://dgx-spark.local:7842/api/v1/system/jobs/abc/download?asset=fbx';
    expect(inferModelFileExtensionFromSource(url)).toBe('fbx');
  });

  it('buildJobDownloadUrl falls back to standard download path', () => {
    const url = buildJobDownloadUrl({ status: 'completed' }, 'job-1', 'http://dgx:7842');
    expect(url).toBe('http://dgx:7842/api/v1/system/jobs/job-1/download');
  });

  it('extractJobProgress parses percent from API message', () => {
    const { percent, indeterminate } = extractJobProgress({
      status: 'processing',
      progress: 0,
      message: 'Texturing mesh 67%',
    });
    expect(percent).toBe(67);
    expect(indeterminate).toBe(false);
  });

  it('extractJobProgress uses API progress 0.0–1.0 scale', () => {
    const { percent, indeterminate } = extractJobProgress({
      status: 'processing',
      progress: 0.42,
      message: 'Texturing',
    });
    expect(percent).toBe(42);
    expect(indeterminate).toBe(false);
  });

  it('extractJobProgress is indeterminate when processing with progress 0', () => {
    const { percent, indeterminate } = extractJobProgress({
      status: 'processing',
      progress: 0,
    });
    expect(percent).toBeNull();
    expect(indeterminate).toBe(true);
  });

  it('extractJobProgress returns 100% when completed', () => {
    const { percent, indeterminate } = extractJobProgress({
      status: 'completed',
      progress: 1,
    });
    expect(percent).toBe(100);
    expect(indeterminate).toBe(false);
  });

  it('extractJobProgress returns 100% when completed with progress 1.0', () => {
    const { percent } = extractJobProgress({ status: 'completed', progress: 1.0 });
    expect(percent).toBe(100);
  });

  it('extractJobProgress marks failed jobs as terminal failure', () => {
    const { failed, indeterminate } = extractJobProgress({
      status: 'failed',
      error: 'Worker process exited before model load completed',
    });
    expect(failed).toBe(true);
    expect(indeterminate).toBe(false);
  });

  it('enrichCompletedJobPayload promotes nested result URLs to top level', () => {
    const enriched = enrichCompletedJobPayload(
      {
        job_id: '07da4284-e8be-4aca-938a-d5e4f9777582',
        feature: 'image_to_world',
        status: 'completed',
        result: {
          feature: 'image_to_world',
          mesh_url: 'http://127.0.0.1:7842/api/v1/system/jobs/07da4284-e8be-4aca-938a-d5e4f9777582/download',
          world_manifest_url:
            '/api/v1/system/jobs/07da4284-e8be-4aca-938a-d5e4f9777582/download?asset=manifest',
          world_base_url: '/api/v1/system/jobs/07da4284-e8be-4aca-938a-d5e4f9777582/world/',
          mesh_file_info: { file_extension: '.ply' },
        },
      },
      '07da4284-e8be-4aca-938a-d5e4f9777582',
      'image-to-world',
    );
    expect(enriched.mesh_url).toContain('/download');
    expect(enriched.world_manifest_url).toContain('asset=manifest');
    expect(enriched.pipelineStage).toBe('world_package');
    expect(getTaskResultModelUrl(enriched)).toContain('/download');
  });

  it('normalizeTaskLoadPayload merges synced task row for load handlers', () => {
    const payload = normalizeTaskLoadPayload({
      id: 'job_4fcf2cef-d4c0-4286-84d1-fc0b60e78b92',
      type: 'auto-rigging',
      job_id: '4fcf2cef-d4c0-4286-84d1-fc0b60e78b92',
      result: {
        job_id: '4fcf2cef-d4c0-4286-84d1-fc0b60e78b92',
        feature: 'auto_rig',
        result: {
          mesh_url: 'http://127.0.0.1:7842/api/v1/system/jobs/4fcf2cef-d4c0-4286-84d1-fc0b60e78b92/download',
          mesh_file_info: { file_extension: '.glb' },
        },
      },
    });
    expect(payload.mesh_url).toContain('/download');
    expect(getTaskResultFileExtension(payload)).toBe('glb');
  });

  it('maybeProxyApiAssetUrl rewrites cross-origin API paths in dev', () => {
    const original = globalThis.window;
    globalThis.window = { location: { origin: 'https://192.168.1.32:3000' } };
    try {
      const out = maybeProxyApiAssetUrl(
        'http://dgx-spark.local:7842/api/v1/system/jobs/x/download',
      );
      expect(out).toBe(
        'https://192.168.1.32:3000/__dev_dgx_proxy/api/v1/system/jobs/x/download',
      );
    } finally {
      globalThis.window = original;
    }
  });
});
