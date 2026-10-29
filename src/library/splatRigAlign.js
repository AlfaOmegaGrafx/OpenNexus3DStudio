/**
 * Put a T-pose Gaussian cloud on a T-pose skeleton.
 * A single-image splat often comes back turned, with the arms too low.
 * This turns the cloud upright, lifts the arm slabs onto the hands,
 * and sits the head on the morph head.
 */

const TURNS = axisTurns();

/**
 * @param {ArrayLike<number>} points
 * @param {SkeletonTarget} skeleton
 * @returns {Float32Array}
 */
export function warpSplatOntoSkeleton(points, skeleton) {
  return alignSplatToSkeleton(points, skeleton).points;
}

/**
 * @param {ArrayLike<number>} points
 * @param {SkeletonTarget} skeleton
 * @returns {{ points: Float32Array, rotation: number[] }}
 */
export function alignSplatToSkeleton(points, skeleton) {
  const count = Math.floor(points.length / 3);
  const out = new Float32Array(count * 3);
  const identity = [0, 0, 0, 1];
  if (count === 0) return { points: out, rotation: identity };

  const stride = Math.max(1, Math.floor(count / 4000));
  let best = TURNS[0];
  let bestScore = Infinity;
  for (const turn of TURNS) {
    const score = scoreTurn(points, count, stride, turn);
    if (score < bestScore) {
      bestScore = score;
      best = turn;
    }
  }

  let pose = measurePose(points, count, 1, best);
  best = standHeadAboveFeet(points, count, 1, best, pose);
  pose = measurePose(points, count, 1, best);
  const fit = fitPose(pose, skeleton);
  for (let i = 0; i < count; i += 1) {
    const placed = placePoint(
      applyTurn(best, points[i * 3], points[i * 3 + 1], points[i * 3 + 2]),
      fit,
    );
    out[i * 3] = placed[0];
    out[i * 3 + 1] = placed[1];
    out[i * 3 + 2] = placed[2];
  }
  return { points: out, rotation: quatFromTurn(best) };
}

/**
 * Half the distance between the two hands after the cloud is turned upright.
 * Bone length uses this before the cloud is fitted to the skeleton.
 * @param {ArrayLike<number>} points
 * @returns {number}
 */
export function splatArmHalfReach(points) {
  const count = Math.floor(points.length / 3);
  if (count === 0) return 0;
  const stride = Math.max(1, Math.floor(count / 4000));
  let best = TURNS[0];
  let bestScore = Infinity;
  for (const turn of TURNS) {
    const score = scoreTurn(points, count, stride, turn);
    if (score < bestScore) {
      bestScore = score;
      best = turn;
    }
  }
  let pose = measurePose(points, count, stride, best);
  best = standHeadAboveFeet(points, count, stride, best, pose);
  pose = measurePose(points, count, stride, best);
  return Math.abs(pose.rightX - pose.leftX) / 2;
}

/**
 * The feet-up cloud has its arms at the low end, beside the head.
 * Turn that end up. An upright cloud whose arms only droop stays as it is.
 */
function standHeadAboveFeet(points, count, stride, best, pose) {
  if (pose.topSplit && !pose.bottomSplit) {
    best = flipAroundX(best);
    pose = measurePose(points, count, stride, best);
  }
  const armFraction = (pose.armY - pose.footY) / (pose.height || 1);
  // Arms in the bottom of the cloud and two feet at the top: the head is down there with the arms.
  if (armFraction < 0.2 && pose.topSplit) best = flipAroundX(best);
  return best;
}

function flipAroundX(turn) {
  return {
    axis: turn.axis.slice(),
    sign: [turn.sign[0], -turn.sign[1], -turn.sign[2]],
  };
}

function scoreTurn(points, count, stride, turn) {
  const pose = measurePose(points, count, stride, turn);
  if (pose.height < 1e-3) return 1e6;
  if (pose.armSpan < pose.height * 0.45) return 1e6;
  if (pose.depthSpan > pose.height * 0.55) return 1e6;
  if (pose.centralHeight < pose.height * 0.55) return 1e6;
  if (pose.noseY < pose.footY + pose.height * 0.5) return 1e6;
  const face = pose.nose < 0 ? 0.05 : 0;
  return (pose.armThickness / pose.height) + (pose.depthSpan / pose.height) + face;
}

function measurePose(points, count, stride, turn) {
  /** @type {number[][]} */
  const sample = [];
  for (let i = 0; i < count; i += stride) {
    sample.push(applyTurn(turn, points[i * 3], points[i * 3 + 1], points[i * 3 + 2]));
  }
  const ys = sample.map((p) => p[1]).sort((a, b) => a - b);
  const xs = sample.map((p) => p[0]).sort((a, b) => a - b);
  const zs = sample.map((p) => p[2]).sort((a, b) => a - b);
  let footY = percentile(ys, 0.02);
  let headY = percentile(ys, 0.98);
  const leftX = percentile(xs, 0.02);
  const rightX = percentile(xs, 0.98);
  const height = headY - footY;
  const armSpan = rightX - leftX;
  const depthSpan = percentile(zs, 0.98) - percentile(zs, 0.02);

  let maxAbsX = 0;
  for (const p of sample) maxAbsX = Math.max(maxAbsX, Math.abs(p[0]));
  const armCut = maxAbsX * 0.55;
  let armMin = Infinity;
  let armMax = -Infinity;
  let armN = 0;
  let armSum = 0;
  let centralMin = Infinity;
  let centralMax = -Infinity;
  const midX = (leftX + rightX) / 2;
  const column = Math.max(armSpan * 0.18, 1e-4);
  for (const p of sample) {
    if (Math.abs(p[0]) >= armCut) {
      armN += 1;
      armSum += p[1];
      if (p[1] < armMin) armMin = p[1];
      if (p[1] > armMax) armMax = p[1];
    }
    if (Math.abs(p[0] - midX) <= column) {
      if (p[1] < centralMin) centralMin = p[1];
      if (p[1] > centralMax) centralMax = p[1];
    }
  }
  const armY = armN ? armSum / armN : (footY + headY) / 2;
  const armThickness = armN ? armMax - armMin : height;
  if (Number.isFinite(centralMin) && centralMax - centralMin > height * 0.8) {
    footY = centralMin;
    headY = centralMax;
  }
  const fittedHeight = headY - footY;

  const upper = sample.filter((p) => p[1] >= footY + fittedHeight * 0.72);
  const upperZ = upper.map((p) => p[2]).sort((a, b) => a - b);
  const bodyZ = percentile(zs, 0.5);
  let nose = 1;
  let noseAbs = -1;
  let noseY = headY;
  for (const p of sample) {
    const d = Math.abs(p[2] - bodyZ);
    if (d > noseAbs) {
      noseAbs = d;
      nose = Math.sign(p[2] - bodyZ) || 1;
      noseY = p[1];
    }
  }

  const belly = sample.filter((p) => {
    const t = (p[1] - footY) / (fittedHeight || 1);
    return t > 0.28 && t < 0.55;
  });
  const bellyAbs = belly.map((p) => Math.abs(p[0] - midX)).sort((a, b) => a - b);
  const torsoHalf = bellyAbs.length ? percentile(bellyAbs, 0.85) : column;

  return {
    footY,
    headY,
    height: fittedHeight,
    leftX,
    rightX,
    armSpan,
    depthSpan,
    armY,
    armThickness,
    centralHeight: centralMax - centralMin,
    nose,
    noseY,
    topSplit: isSplit(sample.filter((p) => p[1] >= headY - fittedHeight * 0.12)),
    bottomSplit: isSplit(sample.filter((p) => p[1] <= footY + fittedHeight * 0.12)),
    midX,
    torsoHalf,
    footZ: bodyZ,
    headZ: upperZ.length ? percentile(upperZ, 0.5) : bodyZ,
  };
}

function fitPose(pose, skeleton) {
  const meshFoot = skeleton.feet[1];
  const meshHead = skeleton.head[1];
  const meshArm = (skeleton.leftHand[1] + skeleton.rightHand[1]) / 2;
  const meshMidX = (skeleton.leftHand[0] + skeleton.rightHand[0]) / 2;
  const meshSpan = Math.abs(skeleton.rightHand[0] - skeleton.leftHand[0]) || pose.armSpan || 1;
  const yScale = (meshHead - meshFoot) / (pose.height || 1);
  const armScale = meshSpan / (pose.armSpan || meshSpan);
  const forwardSign = -Math.sign(skeleton.forward?.[2] || 1) * (pose.nose || 1);
  const predictedHeadZ = skeleton.feet[2] + (pose.headZ - pose.footZ) * forwardSign;
  return {
    pose,
    meshFoot,
    meshHead,
    meshArm,
    meshMidX,
    yScale,
    armScale,
    forwardSign,
    footZ: skeleton.feet[2],
    handZ: ((skeleton.leftHand[2] || 0) + (skeleton.rightHand[2] || 0)) / 2,
    headFixX: skeleton.head[0] - meshMidX,
    headFixZ: skeleton.head[2] - predictedHeadZ,
  };
}

function placePoint(p, fit) {
  const pose = fit.pose;
  const yLinear = fit.meshFoot + (p[1] - pose.footY) * fit.yScale;
  const x = fit.meshMidX + (p[0] - pose.midX) * fit.armScale;
  const z = fit.footZ + (p[2] - pose.footZ) * fit.forwardSign;
  const torso = Math.max(pose.torsoHalf * fit.armScale, 1e-4);
  const reach = Math.max((pose.armSpan * fit.armScale) / 2, torso + 1e-4);
  const r = (Math.abs(x - fit.meshMidX) - torso) / (reach - torso);
  // The source arms are one horizontal slab. Level that slab with the
  // hand as soon as it leaves the chest, so the arm does not slope up.
  const band = Math.max(pose.height * 0.05, Math.min(pose.armThickness * 0.5, pose.height * 0.12));
  const onSlab = Math.abs(p[1] - pose.armY) <= band;
  const onArm = onSlab ? smoothstep(0, 0.08, r) : smoothstep(0.42, 0.62, r);
  const slab = Math.max(-0.03, Math.min(0.03, (p[1] - pose.armY) * fit.yScale));
  const y = yLinear * (1 - onArm) + (fit.meshArm + slab) * onArm;
  const zArm = fit.handZ + Math.max(-0.035, Math.min(0.035, z - fit.handZ));
  const zOut = z * (1 - onArm) + zArm * onArm;
  const neck = fit.meshFoot + (fit.meshHead - fit.meshFoot) * 0.72;
  const headWeight = smoothstep(neck, fit.meshHead, y) * (1 - onArm);
  return [
    x + fit.headFixX * headWeight,
    y,
    zOut + fit.headFixZ * headWeight,
  ];
}

function smoothstep(edge0, edge1, x) {
  const span = edge1 - edge0 || 1;
  const t = Math.min(1, Math.max(0, (x - edge0) / span));
  return t * t * (3 - 2 * t);
}

function applyTurn(turn, x, y, z) {
  const src = [x, y, z];
  return [
    turn.sign[0] * src[turn.axis[0]],
    turn.sign[1] * src[turn.axis[1]],
    turn.sign[2] * src[turn.axis[2]],
  ];
}

function quatFromTurn(turn) {
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let src = 0; src < 3; src += 1) {
    for (let dst = 0; dst < 3; dst += 1) {
      if (turn.axis[dst] === src) m[src * 3 + dst] = turn.sign[dst];
    }
  }
  const m00 = m[0];
  const m10 = m[1];
  const m20 = m[2];
  const m01 = m[3];
  const m11 = m[4];
  const m21 = m[5];
  const m02 = m[6];
  const m12 = m[7];
  const m22 = m[8];
  const trace = m00 + m11 + m22;
  let x;
  let y;
  let z;
  let w;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    w = 0.25 * s;
    x = (m21 - m12) / s;
    y = (m02 - m20) / s;
    z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }
  const len = Math.hypot(x, y, z, w) || 1;
  return [x / len, y / len, z / len, w / len];
}

function axisTurns() {
  const axes = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];
  const signs = [1, -1];
  const turns = [];
  for (const axis of axes) {
    for (const sx of signs) {
      for (const sy of signs) {
        for (const sz of signs) {
          if (sx * sy * sz * permutationSign(axis) < 0) continue;
          turns.push({ axis, sign: [sx, sy, sz] });
        }
      }
    }
  }
  return turns;
}

function permutationSign(axis) {
  let sign = 1;
  const copy = axis.slice();
  for (let i = 0; i < copy.length; i += 1) {
    while (copy[i] !== i) {
      const j = copy[i];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      sign = -sign;
    }
  }
  return sign;
}

function isSplit(band) {
  if (!band || band.length < 4) return false;
  let neg = 0;
  let pos = 0;
  for (const p of band) {
    if (p[0] < -0.02) neg += 1;
    else if (p[0] > 0.02) pos += 1;
  }
  const count = band.length;
  return neg > count * 0.25 && pos > count * 0.25;
}

function percentile(sorted, t) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * t)));
  return sorted[index];
}

/**
 * @typedef {{
 *   head: ArrayLike<number>,
 *   feet: ArrayLike<number>,
 *   leftHand: ArrayLike<number>,
 *   rightHand: ArrayLike<number>,
 *   forward?: ArrayLike<number>,
 * }} SkeletonTarget
 */
