/**
 * Galaxy XR hand tracking — palm toward the face, gaze on that hand, fist
 * closed — chooses first-person view (including from free flight / God mode).
 */
import * as THREE from 'three';

const PALM_DOT = 0.65;
const GAZE_DOT = 0.72;
const MIN_HAND_M = 0.12;
const MAX_HAND_M = 0.6;
const FIST_TIP_M = 0.1;
const HOLD_FRAMES = 8;

const TIP_JOINTS = [
  'index-finger-tip',
  'middle-finger-tip',
  'ring-finger-tip',
  'pinky-finger-tip',
];

/**
 * @param {XRJointPose|null|undefined} jointPose
 * @returns {THREE.Vector3|null}
 */
function jointPosition(jointPose) {
  const p = jointPose?.transform?.position;
  if (!p) return null;
  return new THREE.Vector3(p.x, p.y, p.z);
}

/**
 * Palm faces the camera, the headset is looking at the wrist, and the
 * fingertips are curled in. Positions are in the same space as the camera.
 *
 * @param {{ wrist: THREE.Vector3, indexMeta: THREE.Vector3, pinkyMeta: THREE.Vector3, tips: THREE.Vector3[], cameraPos: THREE.Vector3, cameraForward: THREE.Vector3 }} pose
 * @returns {boolean}
 */
export function evaluatePalmFistFirstPerson(pose) {
  const wrist = pose?.wrist;
  const indexMeta = pose?.indexMeta;
  const pinkyMeta = pose?.pinkyMeta;
  const tips = pose?.tips;
  const cameraPos = pose?.cameraPos;
  const cameraForward = pose?.cameraForward;
  if (!wrist || !indexMeta || !pinkyMeta || !tips || tips.length < 4) return false;
  if (!cameraPos || !cameraForward) return false;

  const palm = new THREE.Vector3()
    .crossVectors(indexMeta.clone().sub(wrist), pinkyMeta.clone().sub(wrist));
  if (palm.lengthSq() < 1e-8) return false;
  palm.normalize();

  const toCam = cameraPos.clone().sub(wrist);
  const dist = toCam.length();
  if (dist < MIN_HAND_M || dist > MAX_HAND_M) return false;
  toCam.multiplyScalar(1 / dist);
  if (palm.dot(toCam) < PALM_DOT) return false;

  const gaze = wrist.clone().sub(cameraPos).normalize();
  const forward = cameraForward.clone().normalize();
  if (forward.dot(gaze) < GAZE_DOT) return false;

  let sum = 0;
  for (const tip of tips) sum += tip.distanceTo(wrist);
  return sum / tips.length <= FIST_TIP_M;
}

/**
 * @param {XRFrame|null|undefined} frame
 * @param {XRReferenceSpace|null|undefined} referenceSpace
 * @param {XRInputSource|null|undefined} inputSource
 * @param {THREE.Camera|null|undefined} camera
 * @returns {boolean}
 */
export function readPalmFistFirstPerson(frame, referenceSpace, inputSource, camera) {
  const hand = inputSource?.hand;
  if (!hand || !frame?.getJointPose || !referenceSpace || !camera) return false;

  const at = (name) => {
    const space = hand.get?.(name);
    if (!space) return null;
    return jointPosition(frame.getJointPose(space, referenceSpace));
  };

  const wrist = at('wrist');
  const indexMeta = at('index-finger-metacarpal');
  const pinkyMeta = at('pinky-finger-metacarpal');
  const tips = TIP_JOINTS.map(at);
  if (tips.some((tip) => !tip)) return false;

  const cameraPos = new THREE.Vector3();
  const cameraForward = new THREE.Vector3();
  camera.getWorldPosition(cameraPos);
  camera.getWorldDirection(cameraForward);

  return evaluatePalmFistFirstPerson({
    wrist,
    indexMeta,
    pinkyMeta,
    tips,
    cameraPos,
    cameraForward,
  });
}

export class SpacetimeXrPalmFist {
  constructor() {
    this._hold = 0;
    this._latched = false;
  }

  reset() {
    this._hold = 0;
    this._latched = false;
  }

  /**
   * @returns {boolean} true on the frame the gesture should choose first person
   */
  consume(active) {
    if (!active) {
      this._hold = 0;
      this._latched = false;
      return false;
    }
    if (this._latched) return false;
    this._hold += 1;
    if (this._hold < HOLD_FRAMES) return false;
    this._latched = true;
    return true;
  }
}
