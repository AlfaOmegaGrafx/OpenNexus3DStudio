/**
 * Assign each Gaussian a copy of the nearest mesh vertex's bone weights.
 * Spark's SplatSkinning accepts four bone indices and four weights per splat.
 * Bone indices must stay in 0..255 because the texture packs the index in one byte.
 */

const MAX_BONE = 255;

/**
 * @param {ArrayLike<number>} points xyz triplets, splat centers
 * @param {ArrayLike<number>} vertices xyz triplets, mesh vertices in the same space
 * @param {ArrayLike<number>} bones four bone indices per vertex
 * @param {ArrayLike<number>} weights four weights per vertex
 * @returns {{ bones: Uint16Array, weights: Float32Array }}
 */
export function bindPointsToVertices(points, vertices, bones, weights) {
  const pointCount = Math.floor(points.length / 3);
  const vertCount = Math.floor(vertices.length / 3);
  const outBones = new Uint16Array(pointCount * 4);
  const outWeights = new Float32Array(pointCount * 4);
  if (pointCount === 0) {
    return { bones: outBones, weights: outWeights };
  }
  if (vertCount === 0) {
    for (let i = 0; i < pointCount; i += 1) outWeights[i * 4] = 1;
    return { bones: outBones, weights: outWeights };
  }

  const nearest = nearestVertexIndices(points, vertices);
  for (let p = 0; p < pointCount; p += 1) {
    writeVertexWeights(outBones, outWeights, p, nearest[p], bones, weights);
  }
  return { bones: outBones, weights: outWeights };
}

/**
 * Index of the closest vertex for each point. -1 when the mesh is empty.
 * @param {ArrayLike<number>} points
 * @param {ArrayLike<number>} vertices
 * @returns {Int32Array}
 */
export function nearestVertexIndices(points, vertices) {
  const pointCount = Math.floor(points.length / 3);
  const vertCount = Math.floor(vertices.length / 3);
  const nearest = new Int32Array(pointCount);
  nearest.fill(-1);
  if (pointCount === 0 || vertCount === 0) return nearest;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < vertCount; i += 1) {
    const x = vertices[i * 3];
    const y = vertices[i * 3 + 1];
    const z = vertices[i * 3 + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0);
  const cell = span < 1e-6 ? 1 : Math.max(span / Math.cbrt(vertCount), 1e-4);
  /** @type {Map<string, number[]>} */
  const grid = new Map();
  const cellKey = (ix, iy, iz) => `${ix},${iy},${iz}`;
  for (let i = 0; i < vertCount; i += 1) {
    const ix = Math.floor(vertices[i * 3] / cell);
    const iy = Math.floor(vertices[i * 3 + 1] / cell);
    const iz = Math.floor(vertices[i * 3 + 2] / cell);
    const key = cellKey(ix, iy, iz);
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(i);
  }

  for (let p = 0; p < pointCount; p += 1) {
    const x = points[p * 3];
    const y = points[p * 3 + 1];
    const z = points[p * 3 + 2];
    const ix = Math.floor(x / cell);
    const iy = Math.floor(y / cell);
    const iz = Math.floor(z / cell);
    let best = -1;
    let bestD = Infinity;
    for (let radius = 1; radius <= 8; radius += 1) {
      if (best >= 0 && (radius - 1) * cell >= bestD) break;
      for (let dx = -radius; dx <= radius; dx += 1) {
        for (let dy = -radius; dy <= radius; dy += 1) {
          for (let dz = -radius; dz <= radius; dz += 1) {
            if (radius > 1 && Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) < radius) {
              continue;
            }
            const bucket = grid.get(cellKey(ix + dx, iy + dy, iz + dz));
            if (!bucket) continue;
            for (let n = 0; n < bucket.length; n += 1) {
              const vi = bucket[n];
              const ddx = vertices[vi * 3] - x;
              const ddy = vertices[vi * 3 + 1] - y;
              const ddz = vertices[vi * 3 + 2] - z;
              const d = ddx * ddx + ddy * ddy + ddz * ddz;
              if (d < bestD) {
                bestD = d;
                best = vi;
              }
            }
          }
        }
      }
    }
    nearest[p] = best;
  }
  return nearest;
}

/**
 * @param {Uint16Array} outBones
 * @param {Float32Array} outWeights
 * @param {number} pointIndex
 * @param {number} vertexIndex
 * @param {ArrayLike<number>} bones
 * @param {ArrayLike<number>} weights
 */
function writeVertexWeights(outBones, outWeights, pointIndex, vertexIndex, bones, weights) {
  const dst = pointIndex * 4;
  if (vertexIndex < 0) {
    outWeights[dst] = 1;
    return;
  }
  const src = vertexIndex * 4;
  let sum = 0;
  for (let k = 0; k < 4; k += 1) {
    const bone = bones[src + k] || 0;
    const weight = bone > MAX_BONE ? 0 : (weights[src + k] || 0);
    outBones[dst + k] = bone > MAX_BONE ? 0 : bone;
    outWeights[dst + k] = weight;
    sum += weight;
  }
  if (sum <= 1e-8) {
    outBones[dst] = Math.min(MAX_BONE, bones[src] || 0);
    outWeights[dst] = 1;
    outWeights[dst + 1] = 0;
    outWeights[dst + 2] = 0;
    outWeights[dst + 3] = 0;
    return;
  }
  for (let k = 0; k < 4; k += 1) outWeights[dst + k] /= sum;
}
