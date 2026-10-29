import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  isGaussianRigFloorPose,
  placeGaussianRigVrm,
  retainPlayerGaussianForVrm,
} from '../library/gaussianRigVrm.js';

function sunkBody() {
  const scene = new THREE.Group();
  scene.userData.vrm = {};
  const geometry = new THREE.BoxGeometry(0.4, 1.0, 0.2);
  geometry.translate(0, 0.05, 0);
  scene.add(new THREE.Mesh(geometry));
  return scene;
}

describe('gaussian rig VRM placement', () => {
  it('recognizes a pelvis-on-the-floor body and leaves a standing VRM alone', () => {
    expect(isGaussianRigFloorPose(-0.454, 0.581)).toBe(true);
    expect(isGaussianRigFloorPose(0, 1.6)).toBe(false);
    expect(isGaussianRigFloorPose(-0.01, 1.7)).toBe(false);
    expect(isGaussianRigFloorPose(0.467, 0.602)).toBe(false);
  });

  it('turns the gaussian rig and stands it on its feet', () => {
    const scene = sunkBody();
    expect(placeGaussianRigVrm(scene)).toBe(true);
    expect(scene.rotation.y).toBeCloseTo(Math.PI);
    const box = new THREE.Box3().setFromObject(scene);
    expect(box.min.y).toBeGreaterThan(-0.001);
    expect(placeGaussianRigVrm(scene)).toBe(false);
  });

  it('does not turn a gaussian rig whose eyes already face the camera', () => {
    const scene = sunkBody();
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, 4, 4));
    eye.name = 'AvatarLeftEyeball';
    eye.position.set(0, 0.4, 0.2);
    scene.add(eye);
    expect(placeGaussianRigVrm(scene)).toBe(true);
    expect(scene.rotation.y).toBe(0);
    const box = new THREE.Box3().setFromObject(scene);
    expect(box.min.y).toBeGreaterThan(-0.001);
  });

  it('turns a gaussian rig whose eyes are on the far side', () => {
    const scene = sunkBody();
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, 4, 4));
    eye.name = 'AvatarRightEyeball';
    eye.position.set(0, 0.4, -0.2);
    scene.add(eye);
    expect(placeGaussianRigVrm(scene)).toBe(true);
    expect(scene.rotation.y).toBeCloseTo(Math.PI);
  });

  it('keeps a player gaussian when a skinned VRM is loaded onto it', () => {
    const splat = { userData: { isGaussianSplat: true } };
    expect(retainPlayerGaussianForVrm(splat, true)).toBe(splat);
    expect(retainPlayerGaussianForVrm(splat, false)).toBe(null);
    expect(retainPlayerGaussianForVrm(
      { userData: { isGaussianSplat: true, isWorldEnvironment: true } },
      true,
    )).toBe(null);
    expect(retainPlayerGaussianForVrm({ userData: { vrm: {} } }, true)).toBe(null);
  });

  it('does not move a VRM that already stands on the floor', () => {
    const scene = new THREE.Group();
    scene.userData.vrm = {};
    const geometry = new THREE.BoxGeometry(0.4, 1.6, 0.2);
    geometry.translate(0, 0.8, 0);
    scene.add(new THREE.Mesh(geometry));
    expect(placeGaussianRigVrm(scene)).toBe(false);
    expect(scene.rotation.y).toBe(0);
    expect(scene.position.y).toBe(0);
  });
});
