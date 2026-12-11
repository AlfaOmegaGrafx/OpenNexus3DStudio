import { describe, expect, it } from 'vitest';
import {
  decodeBufferHead,
  inferPreviewMeshFormat,
  isGaussianSplatPlyHeader,
  parsePreviewMeshBuffer,
} from '../library/taskMeshPreviewLoad.js';
import { getTaskResultFileExtension } from '../library/taskModelUrl.js';

function buf(str) {
  return new TextEncoder().encode(str).buffer;
}

describe('inferPreviewMeshFormat', () => {
  it('detects AutoRemesher-style OBJ comments, not JSON', () => {
    const buffer = buf('# AutoRemesher 1.2.0\n# https://autoremesher.dust3d.org/\nv -0.02 0.01 0.00\nf 1 1 1\n');
    expect(inferPreviewMeshFormat({ buffer })).toBe('obj');
    expect(inferPreviewMeshFormat({ contentType: 'application/wavefront-obj' })).toBe('obj');
  });

  it('detects Instant Meshes OBJ that starts with a vertex', () => {
    const buffer = buf('v 0.130899 0.0624855 -0.0765674\nv 0.13054 0.0620423 -0.0713285\nf 1 2 2\n');
    expect(inferPreviewMeshFormat({ buffer })).toBe('obj');
  });

  it('detects trimesh UV-unwrap OBJ comments', () => {
    const buffer = buf('# https://github.com/mikedh/trimesh\nmtllib material.mtl\nusemtl material_0\nv 0 0 0\n');
    expect(inferPreviewMeshFormat({ buffer })).toBe('obj');
  });

  it('detects glTF binary magic even on a bare job download URL', () => {
    const bytes = new Uint8Array(12);
    bytes.set([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    expect(
      inferPreviewMeshFormat({
        buffer: bytes.buffer,
        url: '/api/v1/system/jobs/abc/download',
        contentType: 'model/gltf-binary',
      }),
    ).toBe('glb');
  });

  it('classifies 3DGS ply headers as splat, mesh ply as ply', () => {
    const splat = [
      'ply',
      'format binary_little_endian 1.0',
      'element vertex 3',
      'property float x',
      'property float y',
      'property float z',
      'property float f_dc_0',
      'property float f_dc_1',
      'property float f_dc_2',
      'property float opacity',
      'property float scale_0',
      'property float scale_1',
      'property float scale_2',
      'property float rot_0',
      'property float rot_1',
      'property float rot_2',
      'property float rot_3',
      'end_header',
      '',
    ].join('\n');
    const mesh = [
      'ply',
      'format ascii 1.0',
      'element vertex 1',
      'property float x',
      'property float y',
      'property float z',
      'end_header',
      '0 0 0',
      '',
    ].join('\n');
    expect(isGaussianSplatPlyHeader(splat)).toBe(true);
    expect(isGaussianSplatPlyHeader(mesh)).toBe(false);
    expect(inferPreviewMeshFormat({ buffer: buf(splat), fileExtension: 'ply' })).toBe('splat');
    expect(inferPreviewMeshFormat({ buffer: buf(mesh), fileExtension: 'ply' })).toBe('ply');
  });

  it('uses output_mesh_path via getTaskResultFileExtension for retopo / UV jobs', () => {
    expect(
      getTaskResultFileExtension({
        feature: 'mesh_retopology',
        output_mesh_path: 'outputs/meshes/autoremesher_retopology_goblin.obj',
        mesh_url: '/api/v1/system/jobs/aaa/download',
        retopology_info: { output_format: 'obj', poly_type: 'quad' },
      }),
    ).toBe('obj');
    expect(
      getTaskResultFileExtension({
        feature: 'uv_unwrapping',
        output_mesh_path: 'outputs/meshes/xatlas_uv_unwrapping_goblin.obj',
        mesh_url: '/api/v1/system/jobs/bbb/download',
        uv_info: { output_format: 'obj' },
      }),
    ).toBe('obj');
    expect(
      getTaskResultFileExtension({
        feature: 'uv_unwrapping',
        output_mesh_path: 'outputs/meshes/autouv_uv_unwrapping_goblin.glb',
        mesh_url: '/api/v1/system/jobs/ccc/download',
        uv_info: { output_format: 'glb' },
      }),
    ).toBe('glb');
  });
});

describe('parsePreviewMeshBuffer', () => {
  it('parses a minimal OBJ without JSON.parse errors', async () => {
    const obj = [
      '# https://autoremesher.dust3d.org/',
      'v 0 0 0',
      'v 1 0 0',
      'v 0 1 0',
      'f 1 2 3',
      '',
    ].join('\n');
    const result = await parsePreviewMeshBuffer(buf(obj), 'obj');
    expect(result.format).toBe('obj');
    expect(result.root).toBeTruthy();
    expect(result.root.isObject3D).toBe(true);
  });

  it('does not feed OBJ text to GLTFLoader (the reported card error)', async () => {
    const obj = buf('# https://github.com/mikedh/trimesh\nv 0.130899 0.0 0.0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');
    const format = inferPreviewMeshFormat({ buffer: obj, contentType: 'application/wavefront-obj' });
    expect(format).toBe('obj');
    await expect(parsePreviewMeshBuffer(obj, format)).resolves.toMatchObject({ format: 'obj' });
  });

  it('returns a splat descriptor for 3DGS ply rather than mesh-loading it', async () => {
    const splat = buf(
      'ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nproperty float f_dc_0\nproperty float f_dc_1\nproperty float f_dc_2\nproperty float opacity\nproperty float scale_0\nproperty float rot_0\nend_header\n',
    );
    const format = inferPreviewMeshFormat({ buffer: splat, fileExtension: 'ply' });
    expect(format).toBe('splat');
    const result = await parsePreviewMeshBuffer(splat, format);
    expect(result.splatBuffer).toBeTruthy();
    expect(result.format).toBe('splat');
  });
});

describe('decodeBufferHead', () => {
  it('reads an ASCII prefix', () => {
    expect(decodeBufferHead(buf('v 0.130899 0.0 0.0\n'), 8)).toMatch(/^v 0\.130/);
  });
});
