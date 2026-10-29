import { describe, it, expect } from 'vitest';
import {
  faceImportedGlbTowardCamera,
  isAnimSafeGoldmeshGltf,
  isBlenderExportedGltf,
  isDgxApiExportedGltf,
  isPreservedOrientationGltf,
  isViewportExportedGltf,
  shouldPreserveExportedOrientation,
} from '../library/modelOrientationUtils.js';

describe('isViewportExportedGltf', () => {
  it('detects THREE.GLTFExporter generator from remote log exports', () => {
    expect(isViewportExportedGltf({ generator: 'THREE.GLTFExporter r180' })).toBe(true);
  });

  it('ignores Blender and other generators', () => {
    expect(
      isViewportExportedGltf({ generator: 'Khronos glTF Blender I/O v4.0.44' }),
    ).toBe(false);
  });

  it('handles missing asset', () => {
    expect(isViewportExportedGltf(null)).toBe(false);
    expect(isViewportExportedGltf(undefined)).toBe(false);
  });
});

describe('isBlenderExportedGltf', () => {
  it('detects Khronos glTF Blender I/O from DGX avatar-from-image GLBs', () => {
    const asset = { generator: 'Khronos glTF Blender I/O v4.0.44' };
    expect(isBlenderExportedGltf(asset)).toBe(true);
    expect(isDgxApiExportedGltf(asset)).toBe(true);
  });
});

describe('shouldPreserveExportedOrientation', () => {
  it('preserves avatar-from-image and template rig loads', () => {
    expect(
      shouldPreserveExportedOrientation({
        avatarFromImage: true,
        fromAigc: true,
      }),
    ).toBe(true);
    expect(
      shouldPreserveExportedOrientation({
        templateRig: true,
        autoRigMeta: { rig_info: { rig_mode: 'template' } },
      }),
    ).toBe(true);
    expect(
      shouldPreserveExportedOrientation({
        fromAigc: true,
        autoRigMeta: { rig_info: { rig_mode: 'template_wrap', wrap_status: 'head_stitch' } },
      }),
    ).toBe(true);
  });

  it('preserves DGX Blender-exported skinned GLBs', () => {
    expect(
      shouldPreserveExportedOrientation(
        { fromAigc: true, autoRigMeta: { bone_count: 50 } },
        null,
        { generator: 'Khronos glTF Blender I/O v4.0.44' },
      ),
    ).toBe(true);
  });

  it('preserves OpenNexus anim_safe_goldmesh remounts (USER-GATE LeftHand −0.34)', () => {
    const asset = { generator: 'OpenNexus anim_safe_goldmesh' };
    expect(isAnimSafeGoldmeshGltf(asset)).toBe(true);
    expect(isPreservedOrientationGltf(asset)).toBe(true);
    expect(
      shouldPreserveExportedOrientation({ fromAigc: true }, null, asset),
    ).toBe(true);
  });
});

describe('faceImportedGlbTowardCamera', () => {
  function root(userData, rotationY = 0) {
    return {
      rotation: { y: rotationY },
      userData,
      updateMatrixWorld() {},
    };
  }

  it('turns an imported GLB once so the front faces the camera', () => {
    const model = root({ isImportedGlb: true });
    expect(faceImportedGlbTowardCamera(model)).toBe(true);
    expect(model.rotation.y).toBeCloseTo(Math.PI);
    expect(faceImportedGlbTowardCamera(model)).toBe(false);
    expect(model.rotation.y).toBeCloseTo(Math.PI);
  });

  it('leaves a VRM root alone and still turns a saved GLB', () => {
    const vrm = root({ isImportedGlb: true, vrm: { meta: {} } }, 1.2);
    const saved = root({ isImportedGlb: true, preserveExportedOrientation: true });
    expect(faceImportedGlbTowardCamera(vrm)).toBe(false);
    expect(vrm.rotation.y).toBe(1.2);
    expect(faceImportedGlbTowardCamera(saved)).toBe(true);
    expect(saved.rotation.y).toBeCloseTo(Math.PI);
  });
});
