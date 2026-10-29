/**
 * Face-shape offsets for a splat, taken from a mesh that already has blendshapes.
 * A relative morph is a displacement. An absolute morph is a full position,
 * and the offset is that position minus the rest vertex.
 */

/**
 * @param {Float32Array} out xyz offsets, one per vertex
 * @param {ArrayLike<number>} base rest positions
 * @param {ArrayLike<ArrayLike<number>>} morphs
 * @param {ArrayLike<number>} influences
 * @param {boolean} relative
 */
export function writeMorphOffsets(out, base, morphs, influences, relative) {
  out.fill(0);
  const count = Math.floor(out.length / 3);
  for (let m = 0; m < morphs.length; m += 1) {
    const weight = influences[m] || 0;
    if (weight === 0) continue;
    const morph = morphs[m];
    if (!morph) continue;
    for (let i = 0; i < count; i += 1) {
      const o = i * 3;
      if (relative) {
        out[o] += weight * (morph[o] || 0);
        out[o + 1] += weight * (morph[o + 1] || 0);
        out[o + 2] += weight * (morph[o + 2] || 0);
      } else {
        out[o] += weight * ((morph[o] || 0) - (base[o] || 0));
        out[o + 1] += weight * ((morph[o + 1] || 0) - (base[o + 1] || 0));
        out[o + 2] += weight * ((morph[o + 2] || 0) - (base[o + 2] || 0));
      }
    }
  }
  return out;
}
