/**
 * Orbit clip limits for a mesh card.
 * Zoom, pan, and rotate stay on. The near plane tracks the camera so a
 * dolly cannot slice the mesh away, and minDistance stays outside the
 * bounding sphere so the camera cannot pass through the model.
 *
 * @param {number} distance Camera-to-target distance
 * @param {number} radius Bounding-sphere radius
 * @returns {{ near: number, far: number, minDistance: number }}
 */
export function meshPreviewViewLimits(distance, radius) {
  const safeDistance = Math.max(Number(distance) || 0, 1e-4);
  const safeRadius = Math.max(Number(radius) || 0, 1e-4);
  const near = Math.max(Math.min(safeDistance * 0.01, safeRadius * 0.05), 0.001);
  const far = Math.max(safeDistance + safeRadius * 8, 50);
  const minDistance = Math.max(safeRadius * 1.05, 0.05);
  return { near, far, minDistance };
}
