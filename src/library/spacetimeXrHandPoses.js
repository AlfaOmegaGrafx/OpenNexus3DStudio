/**
 * Space-Time hand poses. Priority (highest wins):
 * pinch, spread, thumb up/down, point, fist, open palm.
 * Controllers and hands are never used together.
 */
import * as THREE from 'three';

const PINCH_M = 0.028;
const CURL_M = 0.075;
const EXT_M = 0.09;
const THUMB_M = 0.045;

const JOINTS = [
  'wrist',
  'thumb-tip',
  'index-finger-tip',
  'middle-finger-tip',
  'ring-finger-tip',
  'pinky-finger-tip',
];

/**
 * @param {Record<string, { x: number, y: number, z: number }>} joints
 * @returns {'pinch'|'spread'|'thumb-up'|'thumb-down'|'point'|'fist'|'palm'|'none'}
 */
export function classifyHandPose(joints) {
  const wrist = joints?.wrist;
  const thumb = joints?.['thumb-tip'];
  const index = joints?.['index-finger-tip'];
  const middle = joints?.['middle-finger-tip'];
  const ring = joints?.['ring-finger-tip'];
  const pinky = joints?.['pinky-finger-tip'];
  if (!wrist || !thumb || !index || !middle || !ring || !pinky) return 'none';

  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  if (d(thumb, index) < PINCH_M) return 'pinch';

  const tips = [index, middle, ring, pinky];
  const reach = tips.map((tip) => d(tip, wrist));
  const spread = (() => {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < tips.length; i += 1) {
      for (let j = i + 1; j < tips.length; j += 1) {
        sum += d(tips[i], tips[j]);
        n += 1;
      }
    }
    return n ? sum / n : 0;
  })();
  const allOut = reach.every((r) => r > EXT_M);
  if (allOut && spread > 0.05) return 'spread';

  const thumbReach = d(thumb, wrist);
  if (thumb.y - wrist.y > THUMB_M && thumbReach > 0.05) return 'thumb-up';
  if (wrist.y - thumb.y > THUMB_M && thumbReach > 0.05) return 'thumb-down';

  if (reach[0] > EXT_M && reach.slice(1).every((r) => r < CURL_M)) return 'point';
  if (reach.every((r) => r < CURL_M)) return 'fist';
  if (allOut) return 'palm';
  return 'none';
}

/**
 * @param {XRFrame|null} frame
 * @param {XRReferenceSpace|null} referenceSpace
 * @param {XRInputSource|null|undefined} inputSource
 */
export function readHandJoints(frame, referenceSpace, inputSource) {
  if (!frame || !referenceSpace || !inputSource?.hand) return null;
  /** @type {Record<string, THREE.Vector3>} */
  const joints = {};
  for (const name of JOINTS) {
    const joint = inputSource.hand.get(name);
    if (!joint) return null;
    let pose = null;
    try {
      pose = frame.getJointPose(joint, referenceSpace);
    } catch {
      pose = null;
    }
    if (!pose?.transform?.position) return null;
    const p = pose.transform.position;
    joints[name] = new THREE.Vector3(p.x, p.y, p.z);
  }
  return joints;
}

/**
 * Left point → left-stick axes in the current view.
 * WebXR stick forward is negative Y.
 * @param {Record<string, { x: number, y: number, z: number }>} joints
 * @param {{ x: number, y: number, z: number }} forward
 * @param {{ x: number, y: number, z: number }} right
 */
export function pointStickAxes(joints, forward, right) {
  const wrist = joints.wrist;
  const index = joints['index-finger-tip'];
  const fx = index.x - wrist.x;
  const fz = index.z - wrist.z;
  const len = Math.hypot(fx, fz) || 1;
  const along = (fx / len) * forward.x + (fz / len) * forward.z;
  const side = (fx / len) * right.x + (fz / len) * right.z;
  return { x: side, y: -along };
}
