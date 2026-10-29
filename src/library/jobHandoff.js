import { inferModelFileExtensionFromSource } from './taskModelUrl.js';

/**
 * Galaxy XR voice job → OpenNexus3DStudio handoff (DGX API is source of truth).
 */

/**
 * @param {string} studioBase e.g. https://surface-tailnet.example.net:3000
 * @param {string} jobId
 * @param {{ autoLoad?: boolean, openTasks?: boolean, prompt?: string }} [opts]
 * @returns {string}
 */
export function buildStudioHandoffUrl(studioBase, jobId, opts = {}) {
  const base = String(studioBase || '').trim().replace(/\/$/, '');
  if (!base || !jobId) return '';
  const params = new URLSearchParams();
  params.set('jobId', jobId);
  if (opts.autoLoad !== false) params.set('autoLoad', '1');
  if (opts.openTasks !== false) params.set('tasks', '1');
  if (opts.prompt) params.set('prompt', opts.prompt);
  return `${base}/?${params.toString()}`;
}

/**
 * Read handoff query params from the current page URL.
 * @returns {{ jobId: string, autoLoad: boolean, openTasks: boolean, prompt: string|null }|null}
 */
export function parseJobHandoffFromLocation(locationLike = typeof window !== 'undefined' ? window.location : null) {
  if (!locationLike?.search) return null;
  const params = new URLSearchParams(locationLike.search);
  const jobId = (params.get('jobId') || params.get('job') || '').trim();
  if (!jobId) return null;
  return {
    jobId,
    autoLoad: params.get('autoLoad') !== '0',
    openTasks: params.get('tasks') === '1' || params.get('openTasks') === '1',
    prompt: params.get('prompt') || null,
  };
}

/**
 * Studio canvas → viewport handoff (`/?loadMesh=<job-download-or-absolute-url>`).
 * @returns {string|null}
 */
export function parseLoadMeshFromLocation(locationLike = typeof window !== 'undefined' ? window.location : null) {
  if (!locationLike?.search) return null;
  const params = new URLSearchParams(locationLike.search);
  const raw = (params.get('loadMesh') || '').trim();
  return raw || null;
}

/**
 * Remove `loadMesh` from the URL without a navigation (avoids reload loops).
 */
export function clearLoadMeshFromLocation(locationLike = typeof window !== 'undefined' ? window.location : null) {
  if (!locationLike?.search || typeof window === 'undefined') return;
  const params = new URLSearchParams(locationLike.search);
  if (!params.has('loadMesh')) return;
  params.delete('loadMesh');
  const next = params.toString();
  const path = locationLike.pathname || '/';
  window.history.replaceState({}, '', next ? `${path}?${next}` : path);
}

const LOAD_MESH_FORMATS = new Set(['vrm', 'glb', 'fbx']);

/**
 * `?loadMesh=` URLs are often bare `/jobs/{id}/download` (no suffix), which the
 * viewport cannot type. Ask the job record for its format and append `asset=`.
 * Returns the URL unchanged when the format is already inferable or unknown.
 * @param {string} url resolved (absolute or proxy-relative) download URL
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<string>}
 */
export async function resolveLoadMeshFormat(url, { fetchImpl } = {}) {
  if (!url || inferModelFileExtensionFromSource(url)) return url;
  const base =
    typeof window !== 'undefined' && window.location?.href ? window.location.href : 'http://localhost/';
  let parsed;
  try {
    parsed = new URL(url, base);
  } catch {
    return url;
  }
  const m = parsed.pathname.match(/^(.*\/jobs\/([^/]+))\/download$/);
  if (!m) return url;
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) return url;
  try {
    const jobUrl = new URL(m[1], parsed);
    const res = await doFetch(jobUrl.toString(), { headers: { Accept: 'application/json' } });
    if (!res?.ok) return url;
    const job = await res.json();
    const r = job?.result || {};
    let fmt = String(r.format || r.output_format || '').toLowerCase();
    if (!LOAD_MESH_FORMATS.has(fmt)) {
      const path = String(r.output_vrm_path || r.output_mesh_path || '');
      const dot = path.lastIndexOf('.');
      fmt = dot > 0 ? path.slice(dot + 1).toLowerCase() : '';
    }
    if (!LOAD_MESH_FORMATS.has(fmt)) return url;
    parsed.searchParams.set('asset', fmt);
    // Keep proxy-relative URLs relative.
    return /^https?:\/\//i.test(url) ? parsed.toString() : `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}
