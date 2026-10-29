/**
 * Skin-weight mask math for the Adjuster brush.
 * A painted vertex binds fully to the chosen bone (weight 1 on that bone, 0 on the rest).
 * The heatmap is that bone's current influence: blue none, yellow partial, red full.
 */

export function readBoneInfluence(indexArray, weightArray, vertex, boneIndex, stride) {
  if (boneIndex < 0) return 0;
  const base = vertex * stride;
  let sum = 0;
  for (let k = 0; k < stride; k += 1) {
    if (indexArray[base + k] === boneIndex) sum += weightArray[base + k];
  }
  return sum;
}

/**
 * @returns {{ vertex: number, index: number[], weight: number[] } | null}
 * null when the vertex is already fully on that bone.
 */
export function writeFullBoneInfluence(indexArray, weightArray, vertex, boneIndex, stride) {
  if (boneIndex < 0) return null;
  if (readBoneInfluence(indexArray, weightArray, vertex, boneIndex, stride) >= 0.999) {
    return null;
  }
  const base = vertex * stride;
  const prevIndex = new Array(stride);
  const prevWeight = new Array(stride);
  for (let k = 0; k < stride; k += 1) {
    prevIndex[k] = indexArray[base + k];
    prevWeight[k] = weightArray[base + k];
    indexArray[base + k] = k === 0 ? boneIndex : 0;
    weightArray[base + k] = k === 0 ? 1 : 0;
  }
  return { vertex, index: prevIndex, weight: prevWeight };
}

export function restoreVertexInfluence(indexArray, weightArray, snapshot, stride) {
  const base = snapshot.vertex * stride;
  for (let k = 0; k < stride; k += 1) {
    indexArray[base + k] = snapshot.index[k];
    weightArray[base + k] = snapshot.weight[k];
  }
}

/** Blue (no influence) → yellow (partial) → red (full). */
export function heatmapRgb(influence) {
  const t = Math.min(1, Math.max(0, Number(influence) || 0));
  if (t < 0.5) {
    const u = t / 0.5;
    return [
      0.12 + u * (0.95 - 0.12),
      0.28 + u * (0.86 - 0.28),
      0.95 - u * (0.95 - 0.2),
    ];
  }
  const u = (t - 0.5) / 0.5;
  return [
    0.95,
    0.86 - u * (0.86 - 0.14),
    0.2 - u * (0.2 - 0.1),
  ];
}

export function writeHeatColors(colorArray, indexArray, weightArray, boneIndex, stride, vertexCount) {
  for (let i = 0; i < vertexCount; i += 1) {
    const [r, g, b] = heatmapRgb(
      readBoneInfluence(indexArray, weightArray, i, boneIndex, stride),
    );
    const c = i * 3;
    colorArray[c] = r;
    colorArray[c + 1] = g;
    colorArray[c + 2] = b;
  }
}

/**
 * World-space positions, tightly packed xyz.
 * @returns {number[]} vertex indices inside the sphere
 */
export function verticesWithinRadius(positions, hitX, hitY, hitZ, radius) {
  const r2 = radius * radius;
  const found = [];
  const count = Math.floor(positions.length / 3);
  for (let i = 0; i < count; i += 1) {
    const dx = positions[i * 3] - hitX;
    const dy = positions[i * 3 + 1] - hitY;
    const dz = positions[i * 3 + 2] - hitZ;
    if (dx * dx + dy * dy + dz * dz <= r2) found.push(i);
  }
  return found;
}

/**
 * Paint every vertex inside the brush fully onto boneIndex.
 * @returns {Array<{ vertex: number, index: number[], weight: number[] }>}
 */
export function applyWeightBrush({
  indexArray,
  weightArray,
  positions,
  hitX,
  hitY,
  hitZ,
  radius,
  boneIndex,
  stride,
}) {
  const changed = [];
  const vertices = verticesWithinRadius(positions, hitX, hitY, hitZ, radius);
  for (let n = 0; n < vertices.length; n += 1) {
    const snap = writeFullBoneInfluence(
      indexArray,
      weightArray,
      vertices[n],
      boneIndex,
      stride,
    );
    if (snap) changed.push(snap);
  }
  return changed;
}
