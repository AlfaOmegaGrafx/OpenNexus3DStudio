/**
 * Persist OpenNexus3DStudio task list across refresh and route changes.
 */

import { TASK_TYPE_TO_FEATURE } from './aiModelsCatalog.js';
import { enrichCompletedJobPayload } from './taskModelUrl.js';
import { resolveObjectNameFromJob } from './objectNameUtils.js';

export const TASK_STORAGE_KEY = 'opennexus3d_tasks_v1';
export const DELETED_JOBS_STORAGE_KEY = 'opennexus3d_deleted_jobs_v1';
export const SYNC_COMPLETED_ONLY_STORAGE_KEY = 'opennexus3d_sync_completed_only_v1';
export const MAX_STORED_TASKS = 100;
export const MAX_DELETED_JOB_IDS = 500;
/** Matches 3DAIGC-API Redis job TTL (24h). */
export const JOB_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Mirrors taskManager pollJobStatus defaults (3s interval). */
export const TASK_POLL_INTERVAL_MS = 3000;
export const TASK_POLL_MAX_ATTEMPTS = 200;
export const TASK_POLL_LONG_MAX_ATTEMPTS = 600;
export const TASK_POLL_STALE_GRACE_MS = 5 * 60 * 1000;
/** statusPollingUnavailable rows stop pretending to run after this. */
export const STATUS_POLL_UNAVAILABLE_STALE_MS = 15 * 60 * 1000;

export const STALE_RUNNING_TASK_ERROR =
  'Lost track of this job in the browser. The server may have already finished — use Task Manager → Sync DGX to refresh, or delete this row.';

const LONG_RUNNING_TASK_TYPES = new Set([
  'image-to-3d',
  'image-to-splat',
  'avatar-from-image',
  'image-to-world',
]);

/**
 * Max time the UI should keep polling before treating a running row as detached.
 * @param {object} [task]
 */
export function getTaskPollBudgetMs(task) {
  const attempts = LONG_RUNNING_TASK_TYPES.has(task?.type)
    ? TASK_POLL_LONG_MAX_ATTEMPTS
    : TASK_POLL_MAX_ATTEMPTS;
  return attempts * TASK_POLL_INTERVAL_MS + TASK_POLL_STALE_GRACE_MS;
}

/**
 * Running task exceeded local poll budget or status polling was never available.
 * @param {object} task
 * @param {number} [nowMs]
 */
export function isRunningTaskDetached(task, nowMs = Date.now()) {
  if (!task || task.status !== 'running') return false;
  const anchor = task.startedAt || task.createdAt;
  if (!anchor) return false;
  const elapsed = nowMs - toDate(anchor).getTime();
  if (!Number.isFinite(elapsed) || elapsed < 0) return false;
  if (task.result?.statusPollingUnavailable) {
    return elapsed > STATUS_POLL_UNAVAILABLE_STALE_MS;
  }
  return elapsed > getTaskPollBudgetMs(task);
}

const FEATURE_TO_TASK_TYPE = Object.fromEntries(
  Object.entries(TASK_TYPE_TO_FEATURE)
    .filter(([, feature]) => feature)
    .map(([taskType, feature]) => [feature, taskType]),
);

const API_STATUS_TO_TASK_STATUS = {
  queued: 'pending',
  pending: 'pending',
  processing: 'running',
  running: 'running',
  completed: 'completed',
  success: 'completed',
  done: 'completed',
  succeeded: 'completed',
  failed: 'failed',
  error: 'failed',
  cancelled: 'failed',
  canceled: 'failed',
};

/**
 * @param {unknown} value
 * @returns {Date}
 */
function toDate(value) {
  if (value instanceof Date) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const naiveApiIso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;
    const parsed = new Date(naiveApiIso.test(trimmed) ? `${trimmed}Z` : trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

/**
 * @param {object} task
 * @returns {object}
 */
export function serializeTaskForStorage(task) {
  const { imageFile, ...rest } = task;
  return {
    ...rest,
    createdAt: task.createdAt ? toDate(task.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: task.updatedAt ? toDate(task.updatedAt).toISOString() : new Date().toISOString(),
    startedAt: task.startedAt ? toDate(task.startedAt).toISOString() : undefined,
    completedAt: task.completedAt ? toDate(task.completedAt).toISOString() : undefined,
    hadImageFile: Boolean(imageFile),
  };
}

/**
 * @param {object} stored
 * @returns {object}
 */
export function deserializeTaskFromStorage(stored) {
  if (!stored || typeof stored !== 'object') return null;
  const { hadImageFile, ...rest } = stored;
  return {
    ...rest,
    imageFile: null,
    createdAt: toDate(stored.createdAt),
    updatedAt: toDate(stored.updatedAt),
    startedAt: stored.startedAt ? toDate(stored.startedAt) : null,
    completedAt: stored.completedAt ? toDate(stored.completedAt) : null,
    hadImageFile: Boolean(hadImageFile),
  };
}

/**
 * @param {object} task
 * @param {object} job
 * @returns {object}
 */
export function applyJobTimestampsToTask(task, job) {
  if (!task || !job || typeof job !== 'object') return task;
  if (job.started_at) task.startedAt = toDate(job.started_at);
  else if (job.created_at && !task.startedAt) task.startedAt = toDate(job.created_at);
  if (job.completed_at) task.completedAt = toDate(job.completed_at);
  return task;
}

/** US Eastern — matches 3DAIGC-API job clock (`America/New_York`). */
export const TASK_JOB_TIMEZONE = 'America/New_York';

/**
 * @param {unknown} value
 * @returns {string}
 */
export function formatTaskTimestamp(value) {
  if (!value) return '—';
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '—';

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TASK_JOB_TIMEZONE,
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).formatToParts(date);

  const part = (type) => parts.find((entry) => entry.type === type)?.value ?? '';
  const dateStr = `${part('month')}-${part('day')}-${part('year')}`;
  const timeStr = `${part('hour')}:${part('minute')}:${part('second')} ${part('dayPeriod')}`.trim();
  const tz = part('timeZoneName');
  return tz ? `${dateStr} ${timeStr} ${tz}` : `${dateStr} ${timeStr}`;
}

/**
 * @param {object} task
 * @returns {boolean}
 */
export function isTaskStale(task) {
  if (!task || typeof task !== 'object') return false;
  const anchor = task.completedAt || task.createdAt;
  if (!anchor) return false;
  const ms = toDate(anchor).getTime();
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms > JOB_RETENTION_MS;
}

/**
 * @param {object} job
 * @returns {boolean}
 */
export function isApiJobStale(job) {
  if (!job || typeof job !== 'object') return false;
  const raw = job.completed_at || job.created_at;
  if (!raw) return false;
  const ms = toDate(raw).getTime();
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms > JOB_RETENTION_MS;
}

/**
 * Studio Tasks "Completed only" Sync pref. Default ON so Sync DGX loads
 * completed jobs only (successes and repaired false-fails), not real fails.
 * Stored as "1" / "0" in localStorage, same pattern as other task prefs.
 * @returns {boolean}
 */
export function loadSyncCompletedOnlyPref() {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    const raw = window.localStorage.getItem(SYNC_COMPLETED_ONLY_STORAGE_KEY);
    if (raw === null || raw === undefined || raw === '') return true;
    if (raw === '0' || raw === 'false') return false;
    return raw !== 'false';
  } catch {
    return true;
  }
}

/**
 * @param {boolean} value
 */
export function saveSyncCompletedOnlyPref(value) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SYNC_COMPLETED_ONLY_STORAGE_KEY, value ? '1' : '0');
  } catch {
    // private mode / quota
  }
}

/**
 * @param {object[]} tasks
 * @returns {{ kept: object[], removed: object[] }}
 */
export function partitionStaleTasks(tasks) {
  const kept = [];
  const removed = [];
  for (const task of tasks || []) {
    if (isTaskStale(task)) removed.push(task);
    else kept.push(task);
  }
  return { kept, removed };
}

const TERMINAL_TASK_STATUSES = new Set(['completed', 'failed', 'cancelled']);

/**
 * Drop terminal local tasks whose job_id is absent from a *complete* API history
 * snapshot. Incomplete pages must not prune (would delete jobs beyond the page).
 *
 * @param {object[]} tasks
 * @param {Iterable<string>} historyJobIds
 * @param {{ historyComplete?: boolean }} [options]
 * @returns {{ kept: object[], removed: object[] }}
 */
export function partitionTasksMissingFromApiHistory(tasks, historyJobIds, options = {}) {
  const { historyComplete = false } = options;
  if (!historyComplete) {
    return { kept: [...(tasks || [])], removed: [] };
  }
  const present = new Set(
    [...(historyJobIds || [])].filter((id) => typeof id === 'string' && id.trim()),
  );
  const kept = [];
  const removed = [];
  for (const task of tasks || []) {
    const jobId = resolveTaskJobId(task);
    if (!jobId || !TERMINAL_TASK_STATUSES.has(task?.status)) {
      kept.push(task);
      continue;
    }
    if (present.has(jobId)) kept.push(task);
    else removed.push(task);
  }
  return { kept, removed };
}

/**
 * @param {number} ms
 * @returns {string}
 */
export function formatTaskDurationMs(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min < 60) return sec ? `${min}m ${sec}s` : `${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  return remMin ? `${hr}h ${remMin}m` : `${hr}h`;
}

/**
 * @param {object} task
 * @returns {number|null}
 */
export function getTaskElapsedMs(task) {
  if (!task || typeof task !== 'object') return null;
  const start = task.startedAt || task.createdAt;
  const end = task.completedAt;
  if (!start || !end) return null;
  const ms = toDate(end).getTime() - toDate(start).getTime();
  return ms >= 0 ? ms : null;
}

/**
 * @returns {{ version: number, apiEndpoint: string, tasks: object[], savedAt: string }|null}
 */
export function readTaskStorageSnapshot() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(TASK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tasks)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * @param {object[]} tasks
 * @param {string} [apiEndpoint]
 */
export function writeTaskStorageSnapshot(tasks, apiEndpoint = '') {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const { kept } = partitionStaleTasks(tasks);
    const serialized = kept
      .slice(0, MAX_STORED_TASKS)
      .map(serializeTaskForStorage)
      .filter(Boolean);
    window.localStorage.setItem(
      TASK_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        apiEndpoint: apiEndpoint || '',
        tasks: serialized,
        savedAt: new Date().toISOString(),
      }),
    );
  } catch (error) {
    console.warn('[taskPersistence] Failed to save tasks:', error?.message || error);
  }
}

/**
 * @param {object|null|undefined} task
 * @returns {string|null}
 */
export function resolveTaskJobId(task) {
  if (!task || typeof task !== 'object') return null;
  if (typeof task.job_id === 'string' && task.job_id.trim()) return task.job_id.trim();
  const nested = task.result;
  if (nested && typeof nested === 'object') {
    const fromResult = nested.job_id || nested.jobId;
    if (typeof fromResult === 'string' && fromResult.trim()) return fromResult.trim();
  }
  if (typeof task.id === 'string' && task.id.startsWith('job_')) {
    return task.id.slice(4);
  }
  return null;
}

/**
 * @returns {Set<string>}
 */
export function readDeletedJobIds() {
  if (typeof window === 'undefined' || !window.localStorage) return new Set();
  try {
    const raw = window.localStorage.getItem(DELETED_JOBS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id) => typeof id === 'string' && id.trim()));
  } catch {
    return new Set();
  }
}

/**
 * @param {string} jobId
 */
export function markJobDeletedLocally(jobId) {
  if (!jobId || typeof window === 'undefined' || !window.localStorage) return;
  const ids = readDeletedJobIds();
  ids.add(jobId);
  const trimmed = Array.from(ids).slice(-MAX_DELETED_JOB_IDS);
  window.localStorage.setItem(DELETED_JOBS_STORAGE_KEY, JSON.stringify(trimmed));
}

/**
 * @param {string} jobId
 * @returns {boolean}
 */
export function isJobDeletedLocally(jobId) {
  if (!jobId) return false;
  return readDeletedJobIds().has(jobId);
}

/**
 * @param {object[]} tasks
 * @returns {object[]}
 */
export function sortTasksForDisplay(tasks) {
  return [...tasks].sort((a, b) => {
    const aTime = toDate(a?.createdAt).getTime();
    const bTime = toDate(b?.createdAt).getTime();
    return bTime - aTime;
  });
}

/**
 * Completed/failed rows: newest first.
 * @param {object[]} tasks
 * @returns {object[]}
 */
export function sortCompletedTasksByRecency(tasks) {
  return [...tasks].sort((a, b) => {
    const aTime = toDate(a?.completedAt || a?.updatedAt || a?.createdAt).getTime();
    const bTime = toDate(b?.completedAt || b?.updatedAt || b?.createdAt).getTime();
    return bTime - aTime;
  });
}

/**
 * @param {string} [apiEndpoint]
 * @returns {object[]}
 */
export function loadPersistedTasks(apiEndpoint = '') {
  const snapshot = readTaskStorageSnapshot();
  if (!snapshot?.tasks?.length) return [];
  const restored = snapshot.tasks
    .map(deserializeTaskFromStorage)
    .filter((task) => task && typeof task.id === 'string')
    .filter((task) => !isTaskStale(task))
    .filter((task) => {
      const jobId = resolveTaskJobId(task);
      return !jobId || !isJobDeletedLocally(jobId);
    });
  if (!apiEndpoint || !snapshot.apiEndpoint) return restored;
  return restored;
}

/**
 * @param {string} feature
 * @returns {string}
 */
export function featureToTaskType(feature) {
  if (!feature || typeof feature !== 'string') return 'image-to-3d';
  return FEATURE_TO_TASK_TYPE[feature] || 'image-to-3d';
}

/**
 * @param {string} status
 * @returns {string}
 */
export function mapApiJobStatusToTaskStatus(status) {
  const key = String(status || '').toLowerCase();
  return API_STATUS_TO_TASK_STATUS[key] || 'running';
}

/**
 * One-line summary for Task Manager failed rows (full text on expand).
 * @param {unknown} error
 * @param {{ maxLen?: number }} [opts]
 * @returns {string}
 */
export function summarizeTaskError(error, opts = {}) {
  const maxLen = Math.max(24, Number(opts.maxLen) || 96);
  const raw = String(error ?? '').replace(/\r\n/g, '\n').trim();
  if (!raw) return 'Job failed';
  const firstLine = raw.split('\n').find((line) => line.trim()) || raw;
  const cleaned = firstLine.replace(/^Error:\s*/i, '').trim() || 'Job failed';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/**
 * Reject machine leftovers that must never be Task Manager / Studio titles.
 * @param {string} [raw]
 * @returns {boolean}
 */
export function isJunkDisplayName(raw) {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (isApiFeaturePrompt(s)) return true;
  if (/^api job$/i.test(s)) return true;
  if (/^preview$/i.test(s)) return true;
  // Timestamp / date fragments from peeled studio_bc_202609… ids
  if (/^\d+$/.test(s)) return true;
  if (/^20\d{2}(\d{2})?$/i.test(s)) return true; // 2026, 202609
  if (/^\d{8}T\d{0,6}$/i.test(s)) return true;
  if (/^studio[_-]/i.test(s)) return true;
  if (/^job[_-]/i.test(s)) return true;
  if (/image_to_textured_mesh/i.test(s)) return true;
  if (/^Image To 3d\b/i.test(s)) return true;
  return false;
}

/** Clothing Studio Body+Cloth clothed preview — Task Manager / stage card title. */
export const GARBED_PREVIEW_DISPLAY_NAME = 'Generated Image Fully Clothed Preview';

/**
 * True for Body+Cloth fully-clothed Krea preview jobs (not the nude mesh source).
 * @param {object|null|undefined} taskOrParts
 * @returns {boolean}
 */
export function isGarbedPreviewTask(taskOrParts) {
  if (!taskOrParts || typeof taskOrParts !== 'object') return false;
  const opts =
    taskOrParts.options && typeof taskOrParts.options === 'object'
      ? taskOrParts.options
      : taskOrParts;
  if (opts.studio_preview_role === 'garbed' || taskOrParts.studio_preview_role === 'garbed') {
    return true;
  }
  const objectName = String(
    opts.object_name || taskOrParts.objectName || taskOrParts.name || '',
  );
  if (/_garbed$/i.test(objectName) || /_garbed[_-]/i.test(objectName)) return true;
  const prompt = String(taskOrParts.prompt || opts.prompt || '');
  if (/fully dressed and garbed/i.test(prompt)) return true;
  if (/Fully clothed preview/i.test(String(taskOrParts.name || ''))) return true;
  return false;
}

/**
 * Strip Studio `studio_<code>_<timestamp>_…` wrappers (incl. nested re-exports)
 * into a readable label.
 * e.g. studio_bc_20260914T1909_urban_washed_blue_graphic_sweatshirt_Tex
 *   → urban washed blue graphic sweatshirt
 * @param {string} [raw]
 * @returns {string|null}
 */
export function humanizeStudioObjectName(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  // Peel nested studio_<code>_<YYYYMMDDTHHMM>_ prefixes (Body+Cloth re-exports nest these).
  let guard = 0;
  while (guard++ < 10) {
    const nested = s.match(/^studio[_-]?[a-z0-9]+[_-](\d{8}T\d{3,6})[_-]+(.+)$/i);
    if (!nested) break;
    s = nested[2];
  }
  s = s.replace(/^studio[_-]?[a-z0-9]+[_-]?/i, '');
  // Drop leading date stamps even when incomplete (studio_bc_202609 → 202609).
  s = s.replace(/^\d{8}T\d{0,6}[_-]*/i, '');
  s = s.replace(/^20\d{4}[_-]*/i, ''); // 202609 / 20260914 leftovers
  s = s.replace(/^\d{6,8}[_-]*/i, '');
  // Role suffixes only — do not strip trailing "_body" from names like "composable_body".
  s = s.replace(/_(Tex|img|mesh|rig|vrm|glb|garbed)$/i, '');
  s = s.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || /^(job|garbed|body|asset|studio)\b/i.test(s)) return null;
  if (isJunkDisplayName(s)) return null;
  if (/^[a-f0-9-]{16,}$/i.test(s)) return null;
  // Must contain at least one letter — never return pure digits.
  if (!/[a-z]/i.test(s)) return null;
  return s;
}

/**
 * Human-readable label for Clothing Studio stage / graph previews
 * (matches Task Manager clothing card title style).
 *
 * @param {{
 *   objectName?: string|null,
 *   prompt?: string|null,
 *   projectName?: string|null,
 *   role?: 'garbed'|'body'|'mesh'|'rig'|'image'|'edit'|string|null,
 * }} [opts]
 * @returns {string}
 */
export function formatStudioPreviewLabel(opts = {}) {
  const objectName = opts.objectName || '';
  const prompt = opts.prompt || '';
  const projectName = opts.projectName || '';
  const role = opts.role || null;

  // Body+Cloth clothed preview — always the Studio product name (not subject prompt).
  if (
    role === 'garbed' ||
    isGarbedPreviewTask({ objectName, prompt, options: { object_name: objectName } })
  ) {
    return GARBED_PREVIEW_DISPLAY_NAME;
  }

  const garment = extractGarmentLabelFromPrompt(prompt);
  if (garment?.label && !isJunkDisplayName(garment.label)) return garment.label;

  const humanized = humanizeStudioObjectName(objectName);
  // Prefer a multi-word humanized slug (real garment / subject), not leftover junk.
  if (humanized && !isJunkDisplayName(humanized) && (/\s/.test(humanized) || humanized.length >= 12)) {
    return humanized;
  }

  const promptSubject = (() => {
    const text = String(prompt || '').trim();
    if (!text || isApiFeaturePrompt(text) || isJunkDisplayName(text)) return null;
    const first = text.split(',')[0].trim();
    if (
      first.length >= 3 &&
      first.length <= 96 &&
      !/^studio[_-]/i.test(first) &&
      !isJunkDisplayName(first) &&
      /[a-z]/i.test(first)
    ) {
      return first;
    }
    if (text.length <= 96 && /[a-z]/i.test(text)) return text;
    if (/[a-z]/i.test(text)) return `${text.slice(0, 72).trimEnd()}…`;
    return null;
  })();
  if (promptSubject) return promptSubject;

  if (humanized && !isJunkDisplayName(humanized)) return humanized;

  const project = String(projectName || '').trim();
  if (project && !isJunkDisplayName(project) && !/^studio[_-]/i.test(project) && /[a-z]/i.test(project)) {
    return project;
  }

  if (role === 'rig') return 'Rigged body';
  if (role === 'mesh') return 'Body mesh';
  if (role === 'edit') return 'Edited image';
  if (role === 'image') return 'Generated image';
  return 'Preview';
}

/**
 * Garment subject prefix from Appearance / Krea prompts.
 * @param {string} [prompt]
 * @returns {{ label: string, slot: string|null }|null}
 */
export function extractGarmentLabelFromPrompt(prompt) {
  const text = String(prompt || '').trim();
  if (!text) return null;
  const slotWear = text.match(
    /^(.+?),\s*(Body|Head|Face|Hair|Chest|Legs|Feet|Shoes|Hands|Waist|Back|Neck|Ears|Eyes|Mouth)\s+slot\s+wearable\b/i,
  );
  if (slotWear) {
    return { label: slotWear[1].trim(), slot: slotWear[2] };
  }
  const appearance = text.match(/^Appearance clothing\s+(.+)$/i);
  if (appearance) {
    return { label: appearance[1].trim(), slot: null };
  }
  return null;
}

/**
 * True when the stored "prompt" is just an API feature id (not user text).
 * @param {string} [prompt]
 */
export function isApiFeaturePrompt(prompt) {
  const p = String(prompt || '').trim();
  if (!p) return true;
  return /^(image_to_textured_mesh|image_to_raw_mesh|text_to_image|text_to_textured_mesh|auto_rig|image_to_world)(_[a-z0-9]+)?$/i.test(
    p,
  );
}

/**
 * Basename for matching mesh_path ↔ Pixel3D output across image-to-3d / auto_rig jobs.
 * @param {string} [pathOrUrl]
 */
export function meshArtifactStem(pathOrUrl) {
  const raw = String(pathOrUrl || '').trim();
  if (!raw) return null;
  const noQuery = raw.split('?')[0];
  const base = noQuery.split('/').pop() || '';
  if (!base || base === 'download') return null;
  return base.replace(/\.(glb|gltf|vrm)$/i, '').toLowerCase();
}

/**
 * After DGX sync: copy clothing_label / appearance_slot / prompt onto mesh tasks
 * that were created before those fields were persisted, by matching sibling
 * auto_rig (mesh_path) and text_to_image (garment prompt) rows.
 *
 * @param {object[]} tasks
 * @returns {number} number of tasks enriched
 */
export function enrichTasksWithClothingLabels(tasks) {
  if (!Array.isArray(tasks) || tasks.length < 2) return 0;
  /** @type {Map<string, object>} stem → auto_rig task */
  const autoRigByStem = new Map();
  /** @type {Map<string, object>} upload uuid → auto_rig task */
  const autoRigByUpload = new Map();
  /** @type {object[]} */
  const textToImage = [];

  const uploadIdFrom = (path) => {
    const m = String(path || '').match(/upload_([a-f0-9-]+)/i);
    return m ? m[1].toLowerCase() : null;
  };

  for (const task of tasks) {
    const opts = task?.options && typeof task.options === 'object' ? task.options : {};
    const inputs =
      task?.result?.inputs && typeof task.result.inputs === 'object'
        ? task.result.inputs
        : {};
    const isAutoRig =
      task?.type === 'auto-rigging' ||
      opts.rig_mode === 'appearance_component' ||
      inputs.rig_mode === 'appearance_component';
    if (isAutoRig) {
      const meshPath =
        opts.mesh_path ||
        inputs.mesh_path ||
        task?.result?.generation_info?.input_mesh ||
        '';
      const stem = meshArtifactStem(meshPath);
      if (stem) autoRigByStem.set(stem, task);
      const upload = uploadIdFrom(meshPath);
      if (upload) autoRigByUpload.set(upload, task);
    }
    if (task?.type === 'text-to-image') {
      textToImage.push(task);
    }
  }

  let enriched = 0;
  for (const task of tasks) {
    if (!task || task.type !== 'image-to-3d') continue;
    const opts = task.options && typeof task.options === 'object' ? task.options : {};
    task.options = opts;
    if (opts.clothing_label && String(opts.clothing_label).trim()) continue;

    const inputs =
      task.result?.inputs && typeof task.result.inputs === 'object' ? task.result.inputs : {};
    const meshPath =
      task.result?.output_mesh_path ||
      inputs.output_mesh_path ||
      task.result?.generation_info?.output_mesh_path ||
      '';
    const imagePath =
      inputs.image_path || task.result?.generation_info?.input_image || '';
    const stem = meshArtifactStem(meshPath);
    const upload = uploadIdFrom(meshPath) || uploadIdFrom(imagePath);

    let rigTask = (stem && autoRigByStem.get(stem)) || (upload && autoRigByUpload.get(upload)) || null;
    // Fuzzy: any auto_rig stem containing this upload id
    if (!rigTask && upload) {
      for (const [s, t] of autoRigByStem) {
        if (s.includes(upload)) {
          rigTask = t;
          break;
        }
      }
    }

    let label = null;
    let slot = null;
    let prompt = null;

    if (rigTask) {
      const objectName =
        rigTask.options?.object_name ||
        rigTask.result?.inputs?.object_name ||
        rigTask.name ||
        '';
      label = humanizeStudioObjectName(objectName);
      slot =
        rigTask.options?.appearance_slot ||
        rigTask.result?.inputs?.appearance_slot ||
        null;
    }

    if (!label && textToImage.length) {
      const meshStart = toDate(task.startedAt || task.createdAt).getTime();
      let best = null;
      let bestDt = Infinity;
      for (const img of textToImage) {
        const imgDone = toDate(img.completedAt || img.startedAt || img.createdAt).getTime();
        const dt = meshStart - imgDone;
        if (dt < -60_000 || dt > 30 * 60_000) continue;
        const extracted = extractGarmentLabelFromPrompt(img.prompt || img.options?.prompt);
        if (!extracted?.label) continue;
        if (dt < bestDt) {
          bestDt = dt;
          best = extracted;
          prompt = img.prompt;
        }
      }
      if (best) {
        label = best.label;
        slot = slot || best.slot;
      }
    }

    if (!label) {
      label = humanizeStudioObjectName(opts.object_name || inputs.object_name || task.name);
    }
    if (!label) continue;

    opts.clothing_label = label;
    if (slot) opts.appearance_slot = slot;
    if (prompt && (!task.prompt || isApiFeaturePrompt(task.prompt))) {
      task.prompt = prompt;
    } else if (!task.prompt || isApiFeaturePrompt(task.prompt)) {
      task.prompt = slot ? `${label}, ${slot} slot wearable for humanoid avatar` : label;
    }
    if (
      !task.name ||
      isJunkDisplayName(task.name) ||
      isApiFeaturePrompt(task.name) ||
      /^Image To 3d/i.test(String(task.name)) ||
      /image_to_textured_mesh/i.test(String(task.name))
    ) {
      task.name = label;
    }
    enriched += 1;
  }

  // Second pass: rewrite junk titles on auto-rig / body mesh / any leftover rows.
  for (const task of tasks) {
    if (!task || typeof task !== 'object') continue;
    const opts = task.options && typeof task.options === 'object' ? task.options : {};
    task.options = opts;
    const inputs =
      task.result?.inputs && typeof task.result.inputs === 'object' ? task.result.inputs : {};

    if (opts.clothing_label && isJunkDisplayName(opts.clothing_label)) {
      delete opts.clothing_label;
    }
    if (task.prompt && isJunkDisplayName(task.prompt)) {
      task.prompt = '';
    }

    // Body+Cloth clothed preview → Clothing Studio product title.
    if (isGarbedPreviewTask(task) && task.name !== GARBED_PREVIEW_DISPLAY_NAME) {
      task.name = GARBED_PREVIEW_DISPLAY_NAME;
      if (!opts.studio_preview_role) opts.studio_preview_role = 'garbed';
      enriched += 1;
      continue;
    }

    const needsNameFix =
      !task.name ||
      isJunkDisplayName(task.name) ||
      /\.\.\.\s*$/.test(String(task.name)) ||
      String(task.name).includes('...');
    if (!needsNameFix) continue;

    let label =
      (opts.clothing_label && !isJunkDisplayName(opts.clothing_label)
        ? String(opts.clothing_label).trim()
        : null) ||
      humanizeStudioObjectName(opts.object_name || inputs.object_name || '') ||
      extractGarmentLabelFromPrompt(task.prompt || inputs.prompt)?.label ||
      null;

    if (!label && (task.type === 'image-to-3d' || task.type === 'auto-rigging')) {
      const meshPath =
        task.result?.output_mesh_path ||
        inputs.output_mesh_path ||
        opts.mesh_path ||
        inputs.mesh_path ||
        '';
      const stem = meshArtifactStem(meshPath);
      const upload = uploadIdFrom(meshPath);
      const rigTask =
        task.type === 'auto-rigging'
          ? null
          : (stem && autoRigByStem.get(stem)) || (upload && autoRigByUpload.get(upload)) || null;
      if (rigTask) {
        label =
          (rigTask.options?.clothing_label &&
          !isJunkDisplayName(rigTask.options.clothing_label)
            ? String(rigTask.options.clothing_label).trim()
            : null) ||
          humanizeStudioObjectName(
            rigTask.options?.object_name ||
              rigTask.result?.inputs?.object_name ||
              '',
          );
        if (rigTask.options?.appearance_slot && !opts.appearance_slot) {
          opts.appearance_slot = rigTask.options.appearance_slot;
        }
        if (
          rigTask.options?.clothing_label &&
          !opts.clothing_label &&
          !isJunkDisplayName(rigTask.options.clothing_label)
        ) {
          opts.clothing_label = rigTask.options.clothing_label;
        }
      }
    }

    if (!label && textToImage.length && (task.type === 'image-to-3d' || task.type === 'auto-rigging')) {
      const meshStart = toDate(task.startedAt || task.createdAt).getTime();
      let best = null;
      let bestDt = Infinity;
      for (const img of textToImage) {
        const imgDone = toDate(img.completedAt || img.startedAt || img.createdAt).getTime();
        const dt = meshStart - imgDone;
        if (dt < -60_000 || dt > 30 * 60_000) continue;
        const extracted = extractGarmentLabelFromPrompt(img.prompt || img.options?.prompt);
        if (!extracted?.label || isJunkDisplayName(extracted.label)) continue;
        if (dt < bestDt) {
          bestDt = dt;
          best = extracted;
        }
      }
      if (best) {
        label = best.label;
        if (best.slot && !opts.appearance_slot) opts.appearance_slot = best.slot;
        if (!opts.clothing_label) opts.clothing_label = best.label;
      }
    }

    if (!label) {
      label = formatStudioPreviewLabel({
        objectName: opts.object_name || '',
        prompt: task.prompt,
        projectName: opts.object_name,
        role:
          task.type === 'auto-rigging'
            ? 'rig'
            : task.type === 'image-to-3d'
              ? 'mesh'
              : task.type === 'text-to-image'
                ? 'image'
                : null,
      });
    }
    if (!label || isJunkDisplayName(label) || label === 'Preview') continue;

    task.name = label;
    enriched += 1;
  }
  return enriched;
}

/**
 * @param {object} job
 * @returns {string}
 */
export function buildTaskPromptFromJob(job) {
  const inputs = job?.inputs && typeof job.inputs === 'object' ? job.inputs : {};
  const candidates = [
    inputs.world_name,
    inputs.prompt,
    inputs.text_prompt,
    inputs.text,
    inputs.clothing_label,
  ];
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim() && !isApiFeaturePrompt(value) && !isJunkDisplayName(value)) {
      return value.trim();
    }
  }
  // Prefer humanized Studio object_name over raw feature ids.
  const objectName = resolveObjectNameFromJob(job);
  const humanized = humanizeStudioObjectName(objectName);
  if (humanized && !isJunkDisplayName(humanized)) return humanized;
  // Empty — UI hides junk prompts; never surface "API job".
  return '';
}

/**
 * @param {object} job
 * @returns {string}
 */
export function buildTaskNameFromJob(job) {
  const inputs = job?.inputs && typeof job.inputs === 'object' ? job.inputs : {};
  if (
    isGarbedPreviewTask({
      prompt: inputs.prompt || inputs.text_prompt || '',
      options: {
        object_name: inputs.object_name,
        studio_preview_role: inputs.studio_preview_role,
      },
      name: inputs.object_name,
    })
  ) {
    return GARBED_PREVIEW_DISPLAY_NAME;
  }
  const clothingLabel =
    typeof inputs.clothing_label === 'string' ? inputs.clothing_label.trim() : '';
  if (clothingLabel && !isJunkDisplayName(clothingLabel)) return clothingLabel;
  const garment = extractGarmentLabelFromPrompt(
    inputs.prompt || inputs.text_prompt || '',
  );
  if (garment?.label && !isJunkDisplayName(garment.label)) return garment.label;
  const objectName = resolveObjectNameFromJob(job);
  const humanized = humanizeStudioObjectName(objectName);
  if (humanized && !isJunkDisplayName(humanized)) return humanized;
  const type = featureToTaskType(job?.feature);
  const label = type.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const prompt = buildTaskPromptFromJob(job);
  // Avoid "Image To 3d - image_to_textured_mesh" when prompt is just the feature id.
  if (prompt && prompt !== job?.feature && prompt !== job?.metadata?.feature_type) {
    const promptGarment = extractGarmentLabelFromPrompt(prompt);
    if (promptGarment?.label && !isJunkDisplayName(promptGarment.label)) {
      return promptGarment.label;
    }
    if (!isApiFeaturePrompt(prompt) && !isJunkDisplayName(prompt) && !/^studio[_-]/i.test(prompt)) {
      const first = prompt.split(',')[0].trim();
      if (first.length >= 3 && first.length <= 96 && !isJunkDisplayName(first)) return first;
      if (!isJunkDisplayName(prompt)) return `${label} - ${prompt}`;
    }
  }
  // Word fallbacks by type — never numbers / "API job".
  if (type === 'auto-rigging') return 'Rigged body';
  if (type === 'image-to-3d') return 'Body mesh';
  if (type === 'text-to-image') return 'Generated image';
  return label;
}

/**
 * Build a UI task record from GET /jobs/history or /jobs/{id} payload.
 * @param {object} jobStatus
 * @param {object} [existing]
 * @returns {object}
 */
export function taskFromApiJob(jobStatus, existing = null) {
  const jobId = jobStatus?.job_id || jobStatus?.jobId;
  if (!jobId) return null;

  const status = mapApiJobStatusToTaskStatus(jobStatus?.status);
  const type = existing?.type || featureToTaskType(jobStatus?.feature);
  const prompt = existing?.prompt || buildTaskPromptFromJob(jobStatus);
  const resultPayload = jobStatus?.result && typeof jobStatus.result === 'object'
    ? jobStatus.result
    : null;

  const completedSource = resultPayload
    ? { ...jobStatus, result: resultPayload }
    : jobStatus?.status === 'completed' || jobStatus?.status === 'failed'
      ? jobStatus
      : null;
  const completedResult =
    completedSource && (status === 'completed' || status === 'failed')
      ? enrichCompletedJobPayload(completedSource, jobId, type)
      : existing?.result || null;

  const createdAt = existing?.createdAt || toDate(jobStatus?.created_at || Date.now());
  const updatedAt = toDate(
    jobStatus?.completed_at || jobStatus?.started_at || jobStatus?.created_at || Date.now(),
  );
  const startedAt =
    existing?.startedAt ||
    (jobStatus?.started_at
      ? toDate(jobStatus.started_at)
      : jobStatus?.created_at
        ? toDate(jobStatus.created_at)
        : null);
  const completedAt =
    status === 'completed' || status === 'failed'
      ? existing?.completedAt ||
        (jobStatus?.completed_at ? toDate(jobStatus.completed_at) : updatedAt)
      : existing?.completedAt || null;

  const objectName = resolveObjectNameFromJob(jobStatus);
  const mergedOptions = { ...(existing?.options || {}) };
  if (objectName) mergedOptions.object_name = objectName;
  const inputs =
    jobStatus?.inputs && typeof jobStatus.inputs === 'object' ? jobStatus.inputs : {};
  if (inputs.rig_mode && !mergedOptions.rig_mode) {
    mergedOptions.rig_mode = inputs.rig_mode;
  }
  if (inputs.appearance_slot && !mergedOptions.appearance_slot) {
    mergedOptions.appearance_slot = inputs.appearance_slot;
  }
  if (inputs.clothing_label && !mergedOptions.clothing_label) {
    mergedOptions.clothing_label = inputs.clothing_label;
  }
  if (inputs.studio_preview_role && !mergedOptions.studio_preview_role) {
    mergedOptions.studio_preview_role = inputs.studio_preview_role;
  }
  if (inputs.model_preference && !mergedOptions.model_preference) {
    mergedOptions.model_preference = inputs.model_preference;
  }
  if (inputs.mesh_path && !mergedOptions.mesh_path) {
    mergedOptions.mesh_path = inputs.mesh_path;
  }
  if (inputs.object_name && !mergedOptions.object_name) {
    mergedOptions.object_name = inputs.object_name;
  }
  // Keep raw inputs on result so clothing enrichment can match mesh↔auto_rig.
  if (completedResult && inputs && typeof inputs === 'object') {
    if (!completedResult.inputs) completedResult.inputs = { ...inputs };
    if (jobStatus.output_mesh_path && !completedResult.output_mesh_path) {
      completedResult.output_mesh_path = jobStatus.output_mesh_path;
    }
    if (
      jobStatus.result?.output_mesh_path &&
      !completedResult.output_mesh_path
    ) {
      completedResult.output_mesh_path = jobStatus.result.output_mesh_path;
    }
  }
  const clothingPrompt =
    typeof inputs.prompt === 'string' && inputs.prompt.trim() ? inputs.prompt.trim() : '';
  const textPrompt =
    typeof inputs.text_prompt === 'string' && inputs.text_prompt.trim()
      ? inputs.text_prompt.trim()
      : '';
  const resolvedPrompt = clothingPrompt || textPrompt || prompt;
  const resolvedPromptClean = isApiFeaturePrompt(resolvedPrompt)
    ? humanizeStudioObjectName(objectName) || resolvedPrompt
    : resolvedPrompt;

  return {
    id: existing?.id || `job_${jobId}`,
    type,
    // Refresh ellipsis-truncated / feature-id titles from clothing_label / object_name.
    name: (() => {
      const nextName = buildTaskNameFromJob(jobStatus);
      const prev = existing?.name;
      if (!prev || isJunkDisplayName(prev)) return nextName;
      if (/\.\.\.\s*$/.test(String(prev)) || String(prev).includes('...')) return nextName;
      if (/image_to_textured_mesh/i.test(String(prev)) && nextName !== prev) return nextName;
      if (inputs.clothing_label && nextName === String(inputs.clothing_label).trim()) {
        return nextName;
      }
      // Prefer freshly humanized names over stale timestamp leftovers.
      if (nextName && !isJunkDisplayName(nextName) && nextName !== prev) {
        const prevHuman = humanizeStudioObjectName(prev);
        if (!prevHuman || isJunkDisplayName(prevHuman) || prevHuman === prev) {
          return nextName;
        }
      }
      return prev;
    })(),
    prompt: (() => {
      const prev = existing?.prompt;
      if (prev && !isApiFeaturePrompt(prev) && !isJunkDisplayName(prev)) return prev;
      if (resolvedPromptClean && !isApiFeaturePrompt(resolvedPromptClean) && !isJunkDisplayName(resolvedPromptClean)) {
        return resolvedPromptClean;
      }
      // Never persist junk prompts ("202609", "API job").
      return '';
    })(),
    imageFile: null,
    options: mergedOptions,
    status,
    progress: status === 'completed' ? 100 : status === 'failed' ? existing?.progress || 0 : existing?.progress || 10,
    progressIndeterminate: status === 'running' || status === 'pending',
    createdAt,
    updatedAt,
    startedAt,
    completedAt,
    job_id: jobId,
    result: status === 'completed' || status === 'failed' ? completedResult : existing?.result || { job_id: jobId },
    error:
      status === 'failed'
        ? jobStatus?.error || jobStatus?.message || existing?.error || 'Job failed'
        : existing?.error || null,
    syncedFromApi: true,
    origin: existing?.origin || null,
    handoffSource: existing?.handoffSource || null,
    autoLoadOnComplete: existing?.autoLoadOnComplete ?? false,
  };
}
