/**
 * Run studio graph nodes via TaskContext createAndStartTask.
 * Keeps download URL rules aligned with taskModelUrl (job download path).
 */
import {
  resolveTextToImageDownloadUrl,
  getTaskResultModelUrl,
  getTaskResultMeshUrl,
  resolveTaskModelUrl,
} from './taskModelUrl.js';
import {
  buildOrthographicMultiviewPrompts,
  buildTextToImageNegativePrompt,
  buildTextToImagePrompt,
  clothedPreviewGarmentIsolationPrompt,
  composeGarbedBodyPreviewPrompt,
  createMultiviewSeed,
  normalizeTextToImagePromptOptions,
} from './textToImagePromptOptions.js';
import { cropHeadlessBodyReferenceImage } from './headlessBodyImageCrop.js';
import {
  clothingImageContentArea,
  clothingPieceUsesMageSplit,
  forwardClothingPieceImage,
  maskClothingSlotView,
} from './clothingSlotView.js';
import { sampleFaceSkinSwatch } from './sampleFaceSkinSwatch.js';
import {
  getPromptText,
  getRunnablePipelineOrder,
  getStudioTemplate,
  getTextToImagePromptOptions,
  setTextToImagePromptOptions,
  getClothingText,
  updateNode,
  studioTaskScopeOptions,
  studioClothingObjectName,
  setHeadJobId,
  setHeadSplatUrl,
  jobIdFromArtifactUrl,
  nodeHasStudioArtifact,
  clothingAccessoryIsLocked,
  clothingLockedCardSkipsRun,
} from './studioGraph.js';
import { get3daigcAuthHeaders } from './taskManager.js';
import { resolveStudioUploadUrl } from './studioUploadStore.js';
import {
  collectCombinedOutfitPieces,
  combinedOutfitSignature,
  requestCombinedOutfit,
} from './studioCombinedOutfit.js';
import { beginMeshChargeSession, endMeshChargeSession, setPendingMeshCharge } from './paidApiClient.js';
import { isClothingAccessoryChargeSelected } from './studioClothingChargeSelection.js';
import { buildStudioObjectName } from './studioOutputId.js';
import {
  getDefaultAutoRigOutputFormat,
  resolveAutoRigModelForTask,
} from './aiModelsCatalog.js';
import {
  AUTO_RIG_MODES,
  DEFAULT_HUMANOID_TEMPLATE_ID,
  HEAD_TRACK,
  TEMPLATE_RIG_MODEL_ID,
  fetchArc2AvatarStatus,
  headTrackUsesArc2Avatar,
  headTrackUsesMeshMonk,
  headTrackIsNone,
  normalizeHeadTrack,
} from './avatarPipelineCatalog.js';
import {
  buildAppearanceComponentAutoRigOptions,
  buildAppearanceGarmentSubjectPrompt,
  buildGarbedBodySubjectPrompt,
  DEFAULT_STUDIO_CLOTHING_TEXT,
  equipAppearanceComponentTrait,
  equipSlotForAppearance,
  normalizeAppearanceSlot,
  parseClothingAccessoryLines,
  STACKABLE_EQUIP_SLOTS,
} from './appearanceClothing.js';
import {
  studioGarmentTextToImageOptionsForSlot,
} from './textToImagePromptOptions.js';

/**
 * @param {object[]} results
 * @param {{ label: string, appearance_slot: string }} acc
 * @param {string} objectName
 */
function findClothingResultEntry(results, acc, objectName) {
  if (!Array.isArray(results)) return null;
  return (
    results.find(
      (r) =>
        r?.objectName === objectName ||
        (r?.label === acc.label && r?.appearance_slot === acc.appearance_slot),
    ) || null
  );
}

/**
 * @param {object[]} results
 * @param {object} entry
 * @returns {object[]}
 */
function upsertClothingResultEntry(results, entry) {
  const next = Array.isArray(results) ? [...results] : [];
  const idx = next.findIndex(
    (r) =>
      r?.objectName === entry.objectName ||
      (r?.label === entry.label && r?.appearance_slot === entry.appearance_slot),
  );
  if (idx >= 0) {
    next[idx] = { ...next[idx], ...entry };
  } else {
    next.push(entry);
  }
  return next;
}

function resolveStudioMeshJobId(meshApi, meshUrl, existing) {
  return (
    meshApi?.job_id ||
    existing?.meshJobId ||
    jobIdFromArtifactUrl(typeof meshUrl === 'string' ? meshUrl : '') ||
    null
  );
}

/**
 * Recover a completed Krea image from Task Manager when Studio lost poll mid-job.
 * @param {{ listTasks?: Function }} deps
 * @param {string} objectName
 * @param {string} apiEndpoint
 */
async function hydrateClothingImageFromTasks(deps, objectName, apiEndpoint) {
  if (typeof deps?.listTasks !== 'function') return null;
  const imgObjectName = `${objectName}_img`;
  const tasks = deps.listTasks() || [];
  const match = tasks.find((t) => {
    if (t?.type !== 'text-to-image') return false;
    const oname = t?.options?.object_name || t?.result?.object_name || '';
    if (oname !== imgObjectName && oname !== objectName) return false;
    return t?.status === 'completed' || (t?.status === 'failed' && t?.job_id);
  });
  if (!match) return null;

  let jobId = match.job_id || match.result?.job_id || null;
  if (match.status === 'failed' && jobId) {
    try {
      const absolute = resolveTaskModelUrl(`/api/v1/system/jobs/${jobId}`, apiEndpoint);
      const resp = await fetch(absolute, { headers: get3daigcAuthHeaders() });
      if (resp.ok) {
        const body = await resp.json();
        if (body?.status !== 'completed') return null;
      } else {
        return null;
      }
    } catch {
      return null;
    }
  }

  const imageUrl =
    resolveTextToImageDownloadUrl(match, apiEndpoint) ||
    (jobId ? `/api/v1/system/jobs/${jobId}/download` : null);
  if (!imageUrl) return null;
  return { imageUrl, jobId };
}

/**
 * @param {string} relativeOrAbsoluteUrl
 * @param {string} apiEndpoint
 * @param {string} [filename]
 * @returns {Promise<File>}
 */
export async function fetchImageAsFile(relativeOrAbsoluteUrl, apiEndpoint, filename = 'studio.png') {
  const stored = await resolveStudioUploadUrl(relativeOrAbsoluteUrl);
  const absolute = resolveTaskModelUrl(stored || '', apiEndpoint);
  if (!absolute) {
    throw new Error(
      'Uploaded image is no longer on this browser. Upload it again.',
    );
  }
  const headers =
    absolute.startsWith('blob:') || absolute.startsWith('data:')
      ? {}
      : get3daigcAuthHeaders();
  const createdUploadUrl =
    typeof stored === 'string' &&
    stored.startsWith('blob:') &&
    stored !== relativeOrAbsoluteUrl;
  try {
    const response = await fetch(absolute, { headers });
    if (!response.ok) {
      throw new Error(`Failed to download image (${response.status})`);
    }
    const blob = await response.blob();
    const type = blob.type || 'image/png';
    return new File([blob], filename, { type });
  } finally {
    if (createdUploadUrl) URL.revokeObjectURL(stored);
  }
}

/**
 * @param {object} apiResult
 * @param {{ getTask?: Function, listTasks?: Function }} deps
 * @param {string|null} jobId
 */
function resolveImageTaskRow(apiResult, deps, jobId) {
  let taskRow = null;
  if (deps.listTasks && jobId) {
    const all = typeof deps.listTasks === 'function' ? deps.listTasks() : [];
    taskRow = all.find((t) => t.job_id === jobId || t.result?.job_id === jobId) || null;
  }
  if (!taskRow) {
    taskRow = {
      id: null,
      type: 'text-to-image',
      status: 'completed',
      result: apiResult,
      job_id: jobId,
    };
  }
  return taskRow;
}

function studioObjectNameFor(project, opts = {}) {
  return buildStudioObjectName({
    templateId: project?.templateId,
    projectName: opts.projectName || project?.name,
    role: opts.role,
    viewId: opts.viewId,
  });
}

/**
 * Generate one Krea view; returns download URL + metadata.
 */
async function runSingleTextToImageView(createAndStartTask, deps, {
  prompt,
  promptOptions,
  modelPreference,
  objectName,
  seed,
  viewId,
  studioScope = {},
  onJobQueued = null,
  clothingLabel = null,
  appearanceSlot = null,
}) {
  const negativePrompt = buildTextToImageNegativePrompt(promptOptions);
  const modelParameters = {};
  if (seed != null) modelParameters.seed = seed;
  if (negativePrompt) modelParameters.negative_prompt = negativePrompt;

  const apiResult = await createAndStartTask({
    type: 'text-to-image',
    prompt,
    imageFile: null,
    options: {
      model_preference: modelPreference || 'krea2_turbo_text_to_image',
      width: 1024,
      height: 1024,
      object_name: objectName,
      text_to_image_prompt_options: promptOptions,
      model_parameters: Object.keys(modelParameters).length ? modelParameters : undefined,
      ...(clothingLabel ? { clothing_label: clothingLabel } : {}),
      ...(appearanceSlot ? { appearance_slot: appearanceSlot } : {}),
      ...studioScope,
      ...(typeof onJobQueued === 'function' ? { onJobQueued } : {}),
    },
  });
  const jobId = apiResult?.job_id || null;
  const taskRow = resolveImageTaskRow(apiResult, deps, jobId);
  // Always prefer relative job download — never trust absolute mesh_url hosts from DGX.
  const imageUrl =
    (jobId ? `/api/v1/system/jobs/${jobId}/download` : null) ||
    resolveTextToImageDownloadUrl(taskRow);
  if (!imageUrl) {
    throw new Error(`Text-to-image (${viewId || 'view'}) completed but no downloadable image URL`);
  }
  return { viewId: viewId || 'front', imageUrl, jobId, prompt, taskId: taskRow?.id || null };
}

/**
 * @param {object} project
 * @param {{
 *   createAndStartTask: Function,
 *   getTask?: Function,
 *   listTasks?: Function,
 *   apiEndpoint: string,
 *   onProjectChange?: (project: object) => void,
 *   onStatus?: (message: string) => void,
 * }} deps
 * @param {{
 *   until?: 'text_to_image' | 'image_to_3d' | 'auto_rigging' | 'appearance_clothing',
 *   skipKinds?: string[],
 *   clothingIndexes?: number[],
 *   forceClothingIndexes?: number[],
 * }} [opts]
 */
/**
 * Queue Arc2Avatar from a Studio selfie without blocking Body+Cloth.
 * Polls in the background and dispatches `attachHeadSplatFromUrl` when the PLY is ready.
 */
async function queueStudioArc2AvatarHead(current, deps, faceSelfieFile) {
  const { apiEndpoint, onStatus, taskManager } = deps;
  if (!faceSelfieFile || !taskManager?.queueArc2AvatarHead) {
    return current;
  }
  const status = await fetchArc2AvatarStatus(apiEndpoint);
  if (!status?.integrated) {
    const reasons = (status?.blocking_reasons || []).join('; ') || 'not ready';
    onStatus?.(`Arc2Avatar skipped (not integrated): ${reasons}`);
    return current;
  }
  onStatus?.(
    'Queuing Arc2Avatar head from selfie (SDS — runs in parallel; body continues)…',
  );
  const queued = await taskManager.queueArc2AvatarHead(
    'Studio Arc2Avatar head',
    faceSelfieFile,
    {
      object_name: studioObjectNameFor(current, { role: 'arc2head' }),
      model_parameters: {},
    },
  );
  const jobId = queued?.job_id;
  if (!jobId) {
    onStatus?.('Arc2Avatar queue returned no job_id');
    return current;
  }
  current = setHeadJobId(current, jobId);
  deps.onProjectChange?.(current);
  onStatus?.(`Arc2Avatar head job ${jobId} queued — Body+Cloth continues`);

  // Background poll; attach when body is in the viewport (event handled in App).
  void taskManager
    .pollJobStatus(jobId, null, 5000, 3600)
    .then((result) => {
      const raw =
        getTaskResultModelUrl(result) ||
        getTaskResultModelUrl({ result }) ||
        (jobId ? `/api/v1/system/jobs/${jobId}/download` : null);
      const absolute = resolveTaskModelUrl(raw, apiEndpoint) || raw;
      if (!absolute) return;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('attachHeadSplatFromUrl', {
            detail: { url: absolute, jobId, source: 'studio-arc2avatar' },
          }),
        );
        window.dispatchEvent(
          new CustomEvent('studioHeadSplatReady', {
            detail: { url: absolute, jobId },
          }),
        );
      }
      onStatus?.('Arc2Avatar head ready — attaching splat to Head bone');
    })
    .catch((err) => {
      onStatus?.(`Arc2Avatar head failed: ${err?.message || err}`);
    });

  return current;
}

/**
 * Body+Cloth clothed Krea preview. Does not replace the nude imageUrl used for mesh.
 * Safe to call again when the nude stage is already complete and the preview is missing.
 */
async function ensureGarbedBodyPreview(project, node, ctx) {
  const { deps, emit, onStatus, template, modelPreference, studioScope } = ctx;
  let next = project;
  const publish = (updated) => {
    next = updated;
    emit(updated);
  };
  const promptOptions = getTextToImagePromptOptions(next);
  if (!template?.includeClothing || !promptOptions.headless_body) return next;
  if (node?.data?.garbedLocked) {
    onStatus?.('Fully clothed preview is locked, skipping');
    return next;
  }
  if (node?.data?.garbedImageUrl) return next;

  const { createAndStartTask } = deps;
  const prompt = getPromptText(next).trim();
  try {
    // Same list as the clothing cards / fan-out (stored accessories first), so the
    // clothed preview shows exactly the pieces that get rigged (pt191u 2026-10-24).
    const storedAccessories = next.nodes?.find((x) => x.kind === 'appearance_clothing')?.data
      ?.accessories;
    const accessories =
      Array.isArray(storedAccessories) && storedAccessories.length
        ? storedAccessories
        : parseClothingAccessoryLines(getClothingText(next));
    const bodyOpts = getTextToImagePromptOptions(next);
    const garbedSubject = buildGarbedBodySubjectPrompt({
      subjectPrompt: prompt,
      accessories,
    });
    const { prompt: garbedComposed, promptOptions: garbedOpts } = composeGarbedBodyPreviewPrompt(
      garbedSubject,
      bodyOpts,
    );
    onStatus?.('Generating fully clothed preview image…');
    const garbedStartedAt = new Date().toISOString();
    const garbed = await runSingleTextToImageView(createAndStartTask, deps, {
      prompt: garbedComposed,
      promptOptions: garbedOpts,
      modelPreference,
      objectName: studioObjectNameFor(next, { role: 'garbed' }),
      seed: null,
      viewId: 'front',
      studioScope: {
        ...studioScope,
        studio_preview_role: 'garbed',
      },
      onJobQueued: (jobId) => {
        if (!jobId) return;
        publish(
          updateNode(next, node.id, {
            data: {
              garbedJobId: jobId,
              garbedStartedAt,
              garbedCompletedAt: null,
              garbedStatusMessage: 'Generating clothed preview…',
            },
          }),
        );
      },
    });
    publish(
      updateNode(next, node.id, {
        data: {
          garbedImageUrl: garbed.imageUrl,
          garbedJobId: garbed.jobId,
          garbedTaskId: garbed.taskId,
          garbedStatusMessage: 'Fully clothed preview (not used for body mesh)',
          composedGarbedPrompt: garbedComposed,
          garbedStartedAt,
          garbedCompletedAt: new Date().toISOString(),
        },
      }),
    );
    onStatus?.('Clothed preview ready — nude body still used for mesh');
  } catch (garbedErr) {
    console.warn('Garbed body preview failed', garbedErr);
    publish(
      updateNode(next, node.id, {
        data: {
          garbedStatusMessage: garbedErr?.message || 'Clothed preview failed',
        },
      }),
    );
    onStatus?.(`Clothed preview skipped: ${garbedErr?.message || 'error'}`);
  }
  return next;
}

/**
 * Start the fully clothed preview when the body image is already saved
 * and the in-page pipeline that would have followed it is gone.
 * @param {object} project
 * @param {object} deps
 */
export async function resumeGarbedBodyPreview(project, deps) {
  const template = getStudioTemplate(project?.templateId);
  const image = project?.nodes?.find((n) => n.kind === 'text_to_image');
  if (!template || !image) return project;
  let current = project;
  const emit = (next) => {
    current = next;
    deps.onProjectChange?.(current);
  };
  const modelPreference =
    image.data?.modelPreference || template.imageModel || 'krea2_turbo_text_to_image';
  return ensureGarbedBodyPreview(current, image, {
    deps,
    emit,
    onStatus: deps.onStatus,
    template,
    modelPreference,
    studioScope: studioTaskScopeOptions(current),
  });
}

function upcomingMeshChargePlan(project, opts = {}) {
  const until = opts.until || 'appearance_clothing';
  const empty = { left: 0, selectedClothingLeft: 0 };
  if (until === 'text_to_image' || until === 'image_edit') return empty;
  const skipKinds = new Set(opts.skipKinds || []);
  const forceKinds = new Set(opts.forceKinds || []);
  let left = 0;
  let selectedClothingLeft = 0;
  if (!skipKinds.has('image_to_3d')) {
    const mesh = project.nodes?.find((n) => n.kind === 'image_to_3d');
    const skipped =
      mesh &&
      mesh.status === 'completed' &&
      nodeHasStudioArtifact(mesh) &&
      !forceKinds.has('image_to_3d');
    if (mesh && !skipped) left += 1;
  }
  if (until === 'image_to_3d' || until === 'auto_rigging' || skipKinds.has('appearance_clothing')) {
    return { left, selectedClothingLeft };
  }
  const template = getStudioTemplate(project.templateId);
  const clothing = project.nodes?.find((n) => n.kind === 'appearance_clothing');
  if (!clothing) return { left, selectedClothingLeft };
  let accessories =
    Array.isArray(clothing.data?.accessories) && clothing.data.accessories.length
      ? clothing.data.accessories
      : parseClothingAccessoryLines(getClothingText(project));
  if (!accessories.length && template?.includeClothing) {
    const fallback = getClothingText(project).trim() || DEFAULT_STUDIO_CLOTHING_TEXT;
    accessories = parseClothingAccessoryLines(fallback);
  }
  const filter = Array.isArray(opts.clothingIndexes)
    ? new Set(opts.clothingIndexes.map((n) => Number(n)).filter((n) => Number.isFinite(n)))
    : null;
  const forceIndexes = new Set(
    [...(opts.forceClothingIndexes || []), ...(opts.clothingIndexes || [])]
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n)),
  );
  const results = Array.isArray(clothing.data?.results) ? clothing.data.results : [];
  const garbedPreview = String(
    project.nodes?.find((n) => n.kind === 'text_to_image')?.data?.garbedImageUrl || '',
  ).trim();
  accessories.forEach((acc, i) => {
    if (filter && !filter.has(i)) return;
    const objectName = studioClothingObjectName(project, acc, i);
    const existing = findClothingResultEntry(results, acc, objectName);
    const force = forceIndexes.has(i);
    if (clothingLockedCardSkipsRun(acc, existing)) return;
    const lockedNeedsRig = clothingAccessoryIsLocked(acc);
    if (existing?.traitUrl && !force && !garbedPreview) return;
    const meshUrl = force || (garbedPreview && !lockedNeedsRig) ? null : existing?.meshUrl || null;
    if (!meshUrl) {
      left += 1;
      if (isClothingAccessoryChargeSelected(acc)) selectedClothingLeft += 1;
    }
  });
  return { left, selectedClothingLeft };
}

function throwIfStudioPipelineAborted(opts) {
  const aborted =
    typeof opts?.isAborted === 'function'
      ? Boolean(opts.isAborted())
      : Boolean(opts?.signal?.aborted);
  if (!aborted) return;
  const err = new Error('Stopped by user');
  err.code = 'JOB_CANCELLED';
  err.cancelled = true;
  throw err;
}

export async function runStudioPipeline(project, deps, opts = {}) {
  const { createAndStartTask, apiEndpoint, onProjectChange, onStatus, characterManager } = deps;
  const until = opts.until || 'appearance_clothing';
  const skipKinds = new Set(opts.skipKinds || []);
  const clothingIndexFilter = Array.isArray(opts.clothingIndexes)
    ? new Set(opts.clothingIndexes.map((n) => Number(n)).filter((n) => Number.isFinite(n)))
    : null;
  const forceClothingIndexes = new Set(
    [...(opts.forceClothingIndexes || []), ...(opts.clothingIndexes || [])]
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n)),
  );
  let current = project;
  const studioScope = studioTaskScopeOptions(current);
  const emit = (next) => {
    current = next;
    onProjectChange?.(current);
  };
  /** Persist API job id as soon as queued so hard refresh keeps the progress bar. */
  const stampNodeJobQueued = (nodeId) => (jobId) => {
    if (!jobId || !nodeId) return;
    emit(
      updateNode(current, nodeId, {
        status: 'running',
        data: {
          jobId,
          completedAt: null,
          statusMessage:
            current.nodes.find((n) => n.id === nodeId)?.data?.statusMessage ||
            `Job ${jobId} queued…`,
        },
      }),
    );
  };

  const prompt = getPromptText(current).trim();
  if (!prompt) {
    throw new Error('Enter a text prompt before running the pipeline');
  }

  const template = getStudioTemplate(current.templateId);
  const faceSelfieFile = opts.faceSelfieFile || deps.faceSelfieFile || null;
  const headTrack = normalizeHeadTrack(getTextToImagePromptOptions(current)?.head_track);
  if (
    template?.includeArc2AvatarHead &&
    headTrackUsesArc2Avatar(headTrack) &&
    faceSelfieFile &&
    !opts.skipArc2AvatarHead &&
    (until === 'appearance_clothing' || !opts.until)
  ) {
    current = await queueStudioArc2AvatarHead(current, deps, faceSelfieFile);
  } else if (
    template?.includeArc2AvatarHead &&
    headTrackUsesArc2Avatar(headTrack) &&
    !faceSelfieFile &&
    !opts.skipArc2AvatarHead
  ) {
    onStatus?.(
      'Head track includes Arc2Avatar — upload a face selfie (or switch to GNM + MeshMonk)',
    );
  }

  const runnable = getRunnablePipelineOrder(current).filter((n) => !skipKinds.has(n.kind));
  const forceKinds = new Set(opts.forceKinds || []);
  beginMeshChargeSession(
    upcomingMeshChargePlan(current, {
      until,
      skipKinds: opts.skipKinds,
      forceKinds: opts.forceKinds,
      clothingIndexes: opts.clothingIndexes,
      forceClothingIndexes: opts.forceClothingIndexes,
    }),
  );

  try {
  if (opts.ensureGarbedPreview) {
    const finishedImage = current.nodes.find((n) => n.kind === 'text_to_image');
    if (
      finishedImage?.status === 'completed' &&
      finishedImage.data?.imageUrl &&
      !finishedImage.data?.garbedImageUrl
    ) {
      const modelPreference =
        finishedImage.data?.modelPreference || 'krea2_turbo_text_to_image';
      current = await ensureGarbedBodyPreview(current, finishedImage, {
        deps,
        emit,
        onStatus,
        template,
        modelPreference,
        studioScope,
      });
    }
  }

  for (const node of runnable) {
    throwIfStudioPipelineAborted(opts);
    // Body+Cloth resume: skip finished image/mesh stages so wrap can start
    // without re-queueing. Do not skip clothing/edit/rig (force-rerun paths).
    if (
      (node.kind === 'text_to_image' || node.kind === 'image_to_3d') &&
      node.status === 'completed' &&
      nodeHasStudioArtifact(node) &&
      !forceKinds.has(node.kind)
    ) {
      if (node.kind === 'image_to_3d') {
        const jobId = node.data?.jobId || jobIdFromArtifactUrl(node.data?.meshUrl);
        const task = jobId
          ? deps.getTask?.(jobId) ||
            deps.listTasks?.()?.find?.((t) => (t.job_id || t.id) === jobId)
          : null;
        if (task && (task.status === 'failed' || task.result?.status === 'failed')) {
          // Do not skip a failed mesh stage
        } else {
          continue;
        }
      } else {
        const live = current.nodes.find((n) => n.id === node.id) || node;
        if (
          live.kind === 'text_to_image' &&
          template?.includeClothing &&
          !live.data?.garbedImageUrl
        ) {
          const modelPreference =
            live.data?.modelPreference || template.imageModel || 'krea2_turbo_text_to_image';
          current = await ensureGarbedBodyPreview(current, live, {
            deps,
            emit,
            onStatus,
            template,
            modelPreference,
            studioScope,
          });
        }
        continue;
      }
    }
    if (node.kind === 'image_edit' && until === 'text_to_image') {
      break;
    }
    if (
      node.kind === 'image_to_3d' &&
      (until === 'text_to_image' || until === 'image_edit')
    ) {
      break;
    }
    if (
      node.kind === 'auto_rigging' &&
      (until === 'text_to_image' || until === 'image_edit' || until === 'image_to_3d')
    ) {
      break;
    }
    if (
      node.kind === 'appearance_clothing' &&
      (until === 'text_to_image' ||
        until === 'image_edit' ||
        until === 'image_to_3d' ||
        until === 'auto_rigging')
    ) {
      break;
    }

    if (node.kind === 'text_to_image') {
      const imageLive = current.nodes.find((n) => n.id === node.id) || node;
      const keepUploaded =
        imageLive.data?.imageSource === 'upload' && Boolean(imageLive.data?.imageUrl);
      if (imageLive.data?.locked || keepUploaded) {
        onStatus?.(
          imageLive.data?.locked
            ? 'Text to image is locked, skipping'
            : 'Using the uploaded image',
        );
        if (imageLive.data?.imageUrl && imageLive.status !== 'completed') {
          emit(updateNode(current, node.id, { status: 'completed' }));
        }
        const fresh = current.nodes.find((n) => n.id === node.id) || imageLive;
        current = await ensureGarbedBodyPreview(current, fresh, {
          deps,
          emit,
          onStatus,
          template,
          modelPreference: fresh.data?.modelPreference || 'krea2_turbo_text_to_image',
          studioScope,
        });
        if (until === 'text_to_image') break;
        continue;
      }
    }

    emit(updateNode(current, node.id, { status: 'running' }));

    if (node.kind === 'text_to_image') {
      let promptOptions = getTextToImagePromptOptions(current);
      const modelPreference = node.data?.modelPreference || 'krea2_turbo_text_to_image';
      const objectName = studioObjectNameFor(current, { role: 'img' });

      // Body+Cloth: the selfie upload samples the complexion. A new photo replaces the last swatch.
      if (promptOptions.headless_body && (faceSelfieFile || opts.skinToneSwatch?.phrase)) {
        let swatch = opts.skinToneSwatch?.phrase ? opts.skinToneSwatch : null;
        if (!swatch && faceSelfieFile) {
          try {
            swatch = await sampleFaceSkinSwatch(faceSelfieFile);
          } catch (swatchErr) {
            console.warn('Face skin swatch skipped', swatchErr);
          }
        }
        if (
          swatch?.phrase &&
          (promptOptions.skin_tone_phrase !== swatch.phrase ||
            (promptOptions.skin_tone_hex || '') !== (swatch.hex || ''))
        ) {
          promptOptions = normalizeTextToImagePromptOptions({
            ...promptOptions,
            skin_tone_phrase: swatch.phrase,
            skin_tone_hex: swatch.hex || '',
          });
          current = setTextToImagePromptOptions(current, promptOptions);
          emit(current);
          onStatus?.(`Body skin tone from selfie ${swatch.hex || ''}`.trim());
        }
      }

      try {
        if (promptOptions.all_orthographic_views) {
          const seed = createMultiviewSeed();
          const viewSpecs = buildOrthographicMultiviewPrompts(prompt, promptOptions);
          onStatus?.(
            `Queuing ${viewSpecs.length} orthographic views (shared seed ${seed})…`,
          );

          // Submit all views together so the API queue holds a consistent turnaround batch.
          const settled = await Promise.all(
            viewSpecs.map(async (spec, index) => {
              onStatus?.(
                `Generating ${spec.label} (${index + 1}/${viewSpecs.length}), seed ${seed}…`,
              );
              return runSingleTextToImageView(createAndStartTask, deps, {
                prompt: spec.prompt,
                promptOptions: normalizeTextToImagePromptOptions({
                  ...promptOptions,
                  camera_view: spec.viewId,
                }),
                modelPreference,
                objectName: studioObjectNameFor(current, {
                  projectName: current.name || 'studio',
                  role: 'img',
                  viewId: spec.viewId,
                }),
                seed,
                viewId: spec.viewId,
                studioScope,
              });
            }),
          );

          const primaryId = promptOptions.camera_view || 'front';
          const primary =
            settled.find((v) => v.viewId === primaryId) || settled[0];
          if (!primary?.imageUrl) {
            throw new Error('Multiview batch finished without a primary image');
          }

          emit(
            updateNode(current, node.id, {
              status: 'completed',
              data: {
                taskId: primary.taskId,
                imageUrl: primary.imageUrl,
                jobId: primary.jobId,
                composedPrompt: primary.prompt,
                multiviewSeed: seed,
                views: settled,
              },
            }),
          );
          onStatus?.(`Turnaround ready (${settled.length} views)`);
        } else {
          const composedPrompt = buildTextToImagePrompt(prompt, promptOptions);
          const single = await runSingleTextToImageView(createAndStartTask, deps, {
            prompt: composedPrompt,
            promptOptions,
            modelPreference,
            objectName,
            seed: null,
            viewId: promptOptions.camera_view || 'front',
            studioScope,
            onJobQueued: stampNodeJobQueued(node.id),
          });
          emit(
            updateNode(current, node.id, {
              status: 'completed',
              data: {
                taskId: single.taskId,
                imageUrl: single.imageUrl,
                jobId: single.jobId,
                composedPrompt,
                views: [single],
              },
            }),
          );
          onStatus?.('Image ready');
        }

        current = await ensureGarbedBodyPreview(current, node, {
          deps,
          emit,
          onStatus,
          template,
          modelPreference,
          studioScope,
        });
      } catch (err) {
        emit(updateNode(current, node.id, { status: 'failed' }));
        throw err;
      }

      if (until === 'text_to_image') {
        break;
      }
      continue;
    }

    if (node.kind === 'image_edit') {
      const imageNode = current.nodes.find((n) => n.kind === 'text_to_image');
      const sourceUrl = imageNode?.data?.imageUrl;
      const editPrompt = (node.data?.editPrompt || '').trim();
      if (!sourceUrl) {
        emit(updateNode(current, node.id, { status: 'failed' }));
        throw new Error(
          'Edit Image needs a completed Text to Image result before editing.',
        );
      }
      if (!editPrompt) {
        // Passthrough — keep graph runnable without forcing an edit instruction.
        emit(
          updateNode(current, node.id, {
            status: 'completed',
            data: {
              imageUrl: sourceUrl,
              taskId: imageNode?.data?.taskId || null,
              jobId: imageNode?.data?.jobId || null,
              skipped: true,
              statusMessage: 'skipped (empty edit prompt)',
            },
          }),
        );
        onStatus?.('Image edit skipped (no instruction) — using Krea image');
        if (until === 'image_edit') break;
        continue;
      }

      onStatus?.(`Editing image with Mage-Flow-Edit: ${editPrompt.slice(0, 60)}…`);
      try {
        const baseName = studioObjectNameFor(current, { role: 'edit' });
        const imageFile = await fetchImageAsFile(
          sourceUrl,
          apiEndpoint,
          `${baseName}_source.png`,
        );
        const apiResult = await createAndStartTask({
          type: 'image-edit',
          prompt: editPrompt,
          imageFile,
          options: {
            model_preference: node.data?.modelPreference || 'mage_flow_edit_turbo',
            object_name: baseName,
            model_parameters: {
              num_inference_steps: 4,
              guidance_scale: 1.0,
              max_size: 1024,
            },
            ...studioScope,
            onJobQueued: stampNodeJobQueued(node.id),
          },
        });
        const jobId = apiResult?.job_id || null;
        const taskRow = resolveImageTaskRow(
          { ...apiResult, feature: 'image_edit', type: 'image-edit' },
          deps,
          jobId,
        );
        taskRow.type = 'image-edit';
        const imageUrl =
          (jobId ? `/api/v1/system/jobs/${jobId}/download` : null) ||
          resolveTextToImageDownloadUrl(taskRow);
        if (!imageUrl) {
          throw new Error('Image edit completed but no downloadable image URL');
        }
        emit(
          updateNode(current, node.id, {
            status: 'completed',
            data: {
              taskId: taskRow?.id || null,
              imageUrl,
              jobId,
              editPrompt,
              skipped: false,
            },
          }),
        );
        onStatus?.('Edited image ready');
      } catch (err) {
        emit(updateNode(current, node.id, { status: 'failed' }));
        throw err;
      }
      if (until === 'image_edit') break;
      continue;
    }

    if (node.kind === 'image_to_3d') {
      if (node.data?.locked && node.data?.meshUrl) {
        onStatus?.('Image to 3D Mesh is locked, skipping');
        continue;
      }
      // Prefer Mage-edited image when present; else Krea (and its multiview set).
      const editNode = current.nodes.find((n) => n.kind === 'image_edit');
      const imageNode = current.nodes.find((n) => n.kind === 'text_to_image');
      const editedUrl =
        editNode?.data?.imageUrl && !editNode?.data?.skipped
          ? editNode.data.imageUrl
          : editNode?.data?.imageUrl || null;
      const imageUrl = editedUrl || imageNode?.data?.imageUrl;
      if (!imageUrl) {
        emit(updateNode(current, node.id, { status: 'failed' }));
        throw new Error(
          'Image to 3D Mesh needs a completed Text to Image result. Run Generate image first, then Generate mesh.',
        );
      }

      const useEditedPrimary = Boolean(editedUrl && editNode && !editNode.data?.skipped);
      const views = useEditedPrimary
        ? []
        : Array.isArray(imageNode?.data?.views)
          ? imageNode.data.views
          : [];
      const primaryViewId =
        getTextToImagePromptOptions(current).camera_view || views[0]?.viewId || 'front';
      const primaryMeta =
        views.find((v) => v.viewId === primaryViewId) ||
        views[0] || { imageUrl, viewId: 'front' };
      const referenceMetas = views.filter((v) => v.viewId !== primaryMeta.viewId && v.imageUrl);

      const meshTemplate = getStudioTemplate(current.templateId);
      const meshModelId =
        node.data?.modelPreference ||
        meshTemplate?.meshModel ||
        'pixal3d_image_to_textured_mesh';
      const meshStatusName = meshModelId.startsWith('pixal3d')
        ? 'Multiview Image to 3D Mesh'
        : meshModelId.startsWith('trellis2')
          ? 'Standard Image to Textured 3D Mesh'
          : meshModelId === 'trellis_image_to_textured_mesh'
            ? 'Fast Image to Textured 3D Mesh'
            : meshModelId.startsWith('trellis_')
              ? 'Text to Textured 3D Mesh'
              : 'mesh';
      onStatus?.(
        referenceMetas.length
          ? `Building ${meshStatusName} multiview mesh (${1 + referenceMetas.length} views)…`
          : useEditedPrimary
            ? `Building ${meshStatusName} mesh from edited image…`
            : `Building ${meshStatusName} mesh…`,
      );

      try {
        const baseName = studioObjectNameFor(current, {
          projectName: node.data?.objectName || current.name || 'studio',
          role: 'body',
        });
        let imageFile = await fetchImageAsFile(
          primaryMeta.imageUrl || imageUrl,
          apiEndpoint,
          `${baseName}_${primaryMeta.viewId || 'front'}.png`,
        );

        const promptOptsForMesh = getTextToImagePromptOptions(current);
        const composableBodyMesh =
          current.templateId === 'krea_composable_avatar_body' ||
          meshTemplate?.id === 'krea_composable_avatar_body';
        const headlessForMesh =
          composableBodyMesh || Boolean(promptOptsForMesh?.headless_body);
        if (headlessForMesh) {
          onStatus?.('Cropping head band from body reference before mesh…');
          imageFile = await cropHeadlessBodyReferenceImage(imageFile);
        }

        const referenceFiles = [];
        for (const ref of referenceMetas) {
          let refFile = await fetchImageAsFile(
            ref.imageUrl,
            apiEndpoint,
            `${baseName}_${ref.viewId}.png`,
          );
          if (headlessForMesh) {
            refFile = await cropHeadlessBodyReferenceImage(refFile);
          }
          referenceFiles.push(refFile);
        }

        const objectName = studioObjectNameFor(current, {
          projectName: node.data?.objectName || current.name || 'studio_asset',
          role: 'body',
        });
        onStatus?.(`Submitting ${objectName} to mesh API…`);
        setPendingMeshCharge({ kind: 'body', selected: false });
        const apiResult = await createAndStartTask(
          {
            type: 'image-to-3d',
            prompt: getPromptText(current) || 'Studio image to 3D',
            imageFile,
            options: {
              model_preference: meshModelId,
              object_name: objectName,
              reference_image_files: referenceFiles,
              use_multiview_mesh: referenceFiles.length > 0,
              ...studioScope,
              onJobQueued: stampNodeJobQueued(node.id),
            },
          },
          null,
        );

        if (!apiResult?.job_id && !getTaskResultModelUrl(apiResult)) {
          emit(updateNode(current, node.id, { status: 'failed' }));
          throw new Error(
            'Image to 3D Mesh did not return a job id — check API connection and Task Manager.',
          );
        }

        const meshUrl =
          getTaskResultModelUrl(apiResult) ||
          getTaskResultModelUrl({ result: apiResult }) ||
          (apiResult?.job_id
            ? `/api/v1/system/jobs/${apiResult.job_id}/download`
            : null);

        emit(
          updateNode(current, node.id, {
            status: 'completed',
            data: {
              jobId: apiResult?.job_id || null,
              meshUrl,
              objectName,
              viewCount: 1 + referenceFiles.length,
            },
          }),
        );

        // Export stays pending until auto-rig finishes (or if rig is skipped).
        const exportNode = current.nodes.find((n) => n.kind === 'export_asset');
        const hasRig = current.nodes.some((n) => n.kind === 'auto_rigging');
        if (exportNode && !hasRig) {
          emit(
            updateNode(current, exportNode.id, {
              status: meshUrl ? 'completed' : 'ready',
              data: { meshUrl },
            }),
          );
        }
      } catch (err) {
        emit(updateNode(current, node.id, { status: 'failed' }));
        throw err;
      }
      continue;
    }

    if (node.kind === 'auto_rigging') {
      if (node.data?.locked && node.data?.meshUrl) {
        onStatus?.('Auto-rig is locked, skipping');
        continue;
      }
      const meshNode = current.nodes.find((n) => n.kind === 'image_to_3d');
      const meshUrl = meshNode?.data?.meshUrl;
      if (!meshUrl) {
        emit(updateNode(current, node.id, { status: 'failed' }));
        throw new Error(
          'Auto Rigging needs a completed Image to 3D Mesh. Run Generate mesh first.',
        );
      }

      const objectName = studioObjectNameFor(current, {
        projectName:
          node.data?.objectName || meshNode?.data?.objectName || current.name || 'studio_asset',
        role: 'body',
      });
      // Prefer catalog template (Body+Cloth → template_wrap) over stale node prefs
      // that heal may have overwritten with a SkinTokens Task Manager job.
      const template = getStudioTemplate(current.templateId);
      const rigMode =
        template?.bodyRigMode || node.data?.rigMode || AUTO_RIG_MODES.FULL;
      const modelPreference = resolveAutoRigModelForTask(
        rigMode,
        template?.bodyRigModel || node.data?.modelPreference || 'skintokens_auto_rig',
      );

      onStatus?.(`Auto-rigging ${objectName} with ${modelPreference} (${rigMode})…`);

      try {
        const rawMeshJobId =
          meshNode?.data?.jobId || jobIdFromArtifactUrl(meshUrl) || null;
        const meshTask = rawMeshJobId
          ? deps.getTask?.(rawMeshJobId) ||
            deps.listTasks?.()?.find?.((t) => (t.job_id || t.id) === rawMeshJobId)
          : null;
        const meshJobFailed =
          meshTask && (meshTask.status === 'failed' || meshTask.result?.status === 'failed');
        const inputMeshJobId = meshJobFailed ? null : rawMeshJobId;
        let meshFile = null;
        if (!inputMeshJobId) {
          meshFile = await fetchImageAsFile(
            meshUrl,
            apiEndpoint,
            `${objectName}.glb`,
          );
        }
        const options = {
          object_name: objectName,
          model_preference: modelPreference,
          rig_mode: rigMode,
          output_format: getDefaultAutoRigOutputFormat(modelPreference, rigMode),
          ...studioScope,
          studio_input_mesh_job_id: inputMeshJobId,
        };
        if (
          rigMode === AUTO_RIG_MODES.TEMPLATE ||
          rigMode === AUTO_RIG_MODES.TEMPLATE_WRAP
        ) {
          options.humanoid_template_id =
            node.data?.humanoidTemplateId || DEFAULT_HUMANOID_TEMPLATE_ID;
          options.model_preference = TEMPLATE_RIG_MODEL_ID;
        }
        if (rigMode === AUTO_RIG_MODES.TEMPLATE_WRAP) {
          const promptOpts = getTextToImagePromptOptions(current);
          const gender = promptOpts?.character_gender || '';
          const ethnicity = promptOpts?.character_ethnicity || '';
          const wrapHeadTrack = normalizeHeadTrack(promptOpts?.head_track);
          // Voxel / non-humanoid heads: skip face wrap engines; keep generated mesh head.
          if (headTrackIsNone(wrapHeadTrack)) {
            options.rig_mode = AUTO_RIG_MODES.TEMPLATE;
            options.model_parameters = {
              ...(options.model_parameters || {}),
              head_track: HEAD_TRACK.NONE,
              gnm_identity: false,
              gnm_bake_expressions: false,
              face_likeness: false,
              likeness_alpha: 0,
            };
            onStatus?.(
              `Auto-rigging ${objectName} with ${TEMPLATE_RIG_MODEL_ID} (template bones-only — head track none)…`,
            );
          } else {
            const useMeshMonk = headTrackUsesMeshMonk(wrapHeadTrack);
            const likenessSource = String(promptOpts?.likeness_source || 'auto').toLowerCase();
            const resolvedLikeness =
              likenessSource === 'selfie' && !faceSelfieFile ? 'auto' : likenessSource;
            const composableBody =
              current.templateId === 'krea_composable_avatar_body' ||
              template?.id === 'krea_composable_avatar_body';
            const expectHeadless = composableBody || Boolean(promptOpts?.headless_body);
            options.model_parameters = {
              ...(options.model_parameters || {}),
              // Same humanoid wrap track — engine chosen via head_track chips.
              head_track: wrapHeadTrack,
              // Body+Cloth → neck-open scale hint (Blender overrides if mesh still has a head).
              expect_headless_body: expectHeadless ? true : undefined,
              gnm_identity: useMeshMonk && (Boolean(ethnicity) || Boolean(gender)),
              gnm_bake_expressions: useMeshMonk,
              face_likeness: useMeshMonk,
              likeness_alpha: useMeshMonk ? 0.65 : 0,
              likeness_source: useMeshMonk ? resolvedLikeness : 'body_roi',
              ...(gender ? { character_gender: gender } : {}),
              ...(ethnicity ? { character_ethnicity: ethnicity } : {}),
            };
            // Same Face selfie upload as Arc2Avatar — MeshMonk can use it as likeness source.
            if (useMeshMonk && faceSelfieFile) {
              options.likeness_image_file = faceSelfieFile;
              if (resolvedLikeness === 'auto' || resolvedLikeness === 'selfie') {
                options.model_parameters.likeness_source = resolvedLikeness;
              }
            }
          }
        }
        if (rigMode === AUTO_RIG_MODES.APPEARANCE_COMPONENT) {
          Object.assign(
            options,
            buildAppearanceComponentAutoRigOptions({
              appearance_slot: node.data?.appearanceSlot,
              objectName,
            }),
          );
        }

        const apiResult = await createAndStartTask(
          {
            type: 'auto-rigging',
            prompt: `Studio auto-rig ${objectName}`,
            imageFile: null,
            options: {
              ...options,
              onJobQueued: stampNodeJobQueued(node.id),
            },
          },
          meshFile,
        );

        const riggedUrl =
          getTaskResultMeshUrl(apiResult) ||
          getTaskResultModelUrl(apiResult) ||
          getTaskResultMeshUrl({ result: apiResult }) ||
          getTaskResultModelUrl({ result: apiResult }) ||
          (apiResult?.job_id
            ? `/api/v1/system/jobs/${apiResult.job_id}/download`
            : null);

        const rigJobId = apiResult?.job_id || null;
        emit(
          updateNode(current, node.id, {
            status: 'completed',
            data: {
              jobId: rigJobId,
              meshUrl: riggedUrl || meshUrl,
              objectName,
              modelPreference: options.model_preference,
              statusMessage: null,
              rigMode,
              format:
                apiResult?.format ||
                apiResult?.result?.format ||
                (rigMode === AUTO_RIG_MODES.TEMPLATE ||
                rigMode === AUTO_RIG_MODES.TEMPLATE_WRAP ||
                rigMode === AUTO_RIG_MODES.APPEARANCE_COMPONENT
                  ? 'vrm'
                  : null),
              inputMeshUrl: meshUrl,
              inputMeshJobId,
            },
          }),
        );

        // Do not auto-load the wrapped VRM here. Template wrap outputs are
        // hundreds of MB and freeze the page on "Loading 3D…" before clothing
        // can start. The Auto Rig card has Open in viewport for that file.

        const clothingNode = current.nodes.find((n) => n.kind === 'appearance_clothing');
        const exportNode = current.nodes.find((n) => n.kind === 'export_asset');
        if (exportNode && !clothingNode) {
          emit(
            updateNode(current, exportNode.id, {
              status: riggedUrl || meshUrl ? 'completed' : 'ready',
              data: { meshUrl: riggedUrl || meshUrl },
            }),
          );
        } else if (exportNode && clothingNode) {
          emit(
            updateNode(current, exportNode.id, {
              data: { meshUrl: riggedUrl || meshUrl },
            }),
          );
        }
      } catch (err) {
        emit(updateNode(current, node.id, { status: 'failed' }));
        throw err;
      }
      continue;
    }

    if (node.kind === 'appearance_clothing') {
      const bodyStyle = getPromptText(current).trim();
      const clothingText = getClothingText(current);
      let accessories =
        Array.isArray(node.data?.accessories) && node.data.accessories.length
          ? node.data.accessories
          : parseClothingAccessoryLines(clothingText);

      if (!accessories.length && template?.includeClothing) {
        const fallbackText = getClothingText(current).trim() || DEFAULT_STUDIO_CLOTHING_TEXT;
        accessories = parseClothingAccessoryLines(fallbackText);
        if (accessories.length) {
          onStatus?.('Using default clothing lines — fan-out will generate Appearance slots');
          emit(
            updateNode(current, node.id, {
              data: { accessories, results: node.data?.results || [] },
            }),
          );
          current = {
            ...current,
            data: { ...(current.data || {}), clothingText: fallbackText },
          };
          emit(current);
        }
      }

      // Body+Cloth must never silently skip clothing when the template includes it.
      if (!accessories.length && template?.includeClothing) {
        accessories = parseClothingAccessoryLines(DEFAULT_STUDIO_CLOTHING_TEXT);
        onStatus?.(
          `Clothing accessories empty — forcing ${accessories.length} default garment slots`,
        );
        emit(
          updateNode(current, node.id, {
            data: {
              accessories,
              results: node.data?.results || [],
              clothingText: DEFAULT_STUDIO_CLOTHING_TEXT,
            },
          }),
        );
        current = {
          ...current,
          data: {
            ...(current.data || {}),
            clothingText: DEFAULT_STUDIO_CLOTHING_TEXT,
          },
        };
        emit(current);
      }

      if (!accessories.length) {
        onStatus?.('No clothing lines — skipping Appearance clothing fan-out');
        emit(
          updateNode(current, node.id, {
            status: 'completed',
            data: { accessories: [], results: [] },
          }),
        );
        const exportNode = current.nodes.find((n) => n.kind === 'export_asset');
        const rigNode = current.nodes.find((n) => n.kind === 'auto_rigging');
        if (exportNode) {
          emit(
            updateNode(current, exportNode.id, {
              status: 'completed',
              data: { meshUrl: rigNode?.data?.meshUrl || exportNode.data?.meshUrl },
            }),
          );
        }
        continue;
      }

      let results = Array.isArray(node.data?.results) ? [...node.data.results] : [];
      try {
        for (let i = 0; i < accessories.length; i += 1) {
          if (clothingIndexFilter && !clothingIndexFilter.has(i)) {
            continue;
          }
          const acc = accessories[i];
          throwIfStudioPipelineAborted(opts);
          const objectName = studioClothingObjectName(current, acc, i);
          let existing = findClothingResultEntry(results, acc, objectName);
          const priorGarment = existing;
          const force = forceClothingIndexes.has(i);
          const editPrompt = String(acc?.editPrompt || '').trim();
          const garbedImageUrl = String(
            current.nodes.find((n) => n.kind === 'text_to_image')?.data?.garbedImageUrl || '',
          ).trim();
          const replaceFromPreview = Boolean(garbedImageUrl);
          const keepUploaded = Boolean(
            existing?.imageSource === 'upload' && existing?.imageUrl,
          );
          const lockedNeedsRig =
            clothingAccessoryIsLocked(acc) &&
            Boolean(String(existing?.imageUrl || '').trim()) &&
            !String(existing?.traitUrl || '').trim();
          if (clothingLockedCardSkipsRun(acc, existing)) {
            onStatus?.(
              `Clothing ${i + 1}/${accessories.length}: ${acc.label} — locked, skipping`,
            );
            continue;
          }
          const keepImageForMage = Boolean(
            force && editPrompt && existing?.imageUrl && !replaceFromPreview && !keepUploaded && !lockedNeedsRig,
          );
          if (force && existing) {
            // Drop prior mesh/trait. Keep an uploaded picture, or a Mage Edit source.
            const keepThisImage = keepImageForMage || keepUploaded || lockedNeedsRig;
            results = upsertClothingResultEntry(results, {
              ...existing,
              imageUrl: keepThisImage ? existing.imageUrl : null,
              imageJobId: keepThisImage ? existing.imageJobId : null,
              imageSource: keepUploaded ? 'upload' : keepThisImage ? existing.imageSource : null,
              meshUrl: null,
              meshJobId: null,
              traitUrl: null,
              jobId: null,
              equipped: false,
            });
            existing = findClothingResultEntry(results, acc, objectName);
          }
          if (existing?.traitUrl && !force && !replaceFromPreview) {
            onStatus?.(
              `Clothing ${i + 1}/${accessories.length}: ${acc.label} — already rigged, skipping`,
            );
            continue;
          }
          if (replaceFromPreview && existing && !lockedNeedsRig) {
            existing = {
              ...existing,
              meshUrl: null,
              meshJobId: null,
              traitUrl: null,
              jobId: null,
              equipped: false,
            };
          }

          try {
          const bodyPromptOpts = getTextToImagePromptOptions(current);
          const garmentSubject = buildAppearanceGarmentSubjectPrompt({
            style: bodyStyle,
            slot: acc.appearance_slot,
            label: acc.label,
            cut: acc.cut,
            body_composition: bodyPromptOpts.body_composition,
          });
          const garmentOpts = studioGarmentTextToImageOptionsForSlot(acc.appearance_slot, {
            body_composition: bodyPromptOpts.body_composition,
            character_gender: bodyPromptOpts.character_gender,
          });
          const garmentPrompt = buildTextToImagePrompt(
            garmentSubject,
            garmentOpts,
          );

          let imageResult = null;
          if ((lockedNeedsRig || existing?.imageSource === 'upload') && existing?.imageUrl) {
            onStatus?.(
              lockedNeedsRig
                ? `Clothing ${i + 1}/${accessories.length}: locked image, generating its rig — ${acc.label}…`
                : `Clothing ${i + 1}/${accessories.length}: uploaded image — ${acc.label}…`,
            );
            imageResult = {
              imageUrl: existing.imageUrl,
              jobId: existing.imageJobId || null,
              imageSource: existing.imageSource || null,
            };
          } else if (garbedImageUrl && clothingPieceUsesMageSplit(acc.appearance_slot) && !lockedNeedsRig) {
            onStatus?.(
              `Clothing ${i + 1}/${accessories.length}: splitting ${acc.label} from the fully clothed preview…`,
            );
            const sourceFile = await fetchImageAsFile(
              garbedImageUrl,
              apiEndpoint,
              `${objectName}_preview.png`,
            );
            const slotViewFile = await maskClothingSlotView(
              sourceFile,
              acc.appearance_slot,
              acc.label,
            );
            const usedSlotView = slotViewFile !== sourceFile;
            const siblingLabels = accessories
              .filter((other) => other !== acc)
              .map((other) => other?.label);
            const mageApi = await createAndStartTask({
              type: 'image-edit',
              prompt: clothedPreviewGarmentIsolationPrompt(
                acc.label,
                acc.appearance_slot,
                editPrompt,
                siblingLabels,
                { slotView: usedSlotView },
              ),
              imageFile: slotViewFile,
              options: {
                model_preference: 'mage_flow_edit_turbo',
                object_name: `${objectName}_edit`,
                clothing_label: acc.label,
                appearance_slot: acc.appearance_slot,
                model_parameters: {
                  num_inference_steps: 4,
                  guidance_scale: 1.0,
                  max_size: 1024,
                },
                ...studioScope,
              },
            });
            const mageJobId = mageApi?.job_id || null;
            const mageRow = resolveImageTaskRow(
              { ...mageApi, feature: 'image_edit', type: 'image-edit' },
              deps,
              mageJobId,
            );
            mageRow.type = 'image-edit';
            const mageUrl =
              (mageJobId ? `/api/v1/system/jobs/${mageJobId}/download` : null) ||
              resolveTextToImageDownloadUrl(mageRow);
            if (!mageUrl) {
              throw new Error(`Clothed preview split completed but no image URL for ${acc.label}`);
            }
            imageResult = {
              imageUrl: mageUrl,
              jobId: mageJobId,
              taskId: mageRow?.id || null,
              imageSource: 'clothed-preview',
            };
            if (usedSlotView) {
              const editedFile = await fetchImageAsFile(
                mageUrl,
                apiEndpoint,
                `${objectName}_edit.png`,
              );
              const editBounds = await clothingImageContentArea(editedFile);
              const cutBounds = await clothingImageContentArea(slotViewFile);
              // Cut and edit both stay. Mesh receives the file just chosen, not a later card reload.
              imageResult = {
                ...imageResult,
                ...forwardClothingPieceImage({
                  slotViewFile,
                  editFile: editedFile,
                  editBounds,
                  cutBounds,
                  editUrl: mageUrl,
                  editJobId: mageJobId,
                }),
              };
            }
          } else if (existing?.imageUrl && !force) {
            onStatus?.(
              `Clothing ${i + 1}/${accessories.length}: reusing Krea image — ${acc.label}…`,
            );
            imageResult = {
              imageUrl: existing.imageUrl,
              jobId: existing.imageJobId || null,
            };
          } else if (keepImageForMage && existing?.imageUrl && editPrompt) {
            onStatus?.(
              `Clothing ${i + 1}/${accessories.length}: Mage Edit — ${acc.label}…`,
            );
            const sourceFile = await fetchImageAsFile(
              existing.imageUrl,
              apiEndpoint,
              `${objectName}_mage_src.png`,
            );
            const mageApi = await createAndStartTask({
              type: 'image-edit',
              prompt: editPrompt,
              imageFile: sourceFile,
              options: {
                model_preference: 'mage_flow_edit_turbo',
                object_name: `${objectName}_edit`,
                clothing_label: acc.label,
                appearance_slot: acc.appearance_slot,
                model_parameters: {
                  num_inference_steps: 4,
                  guidance_scale: 1.0,
                  max_size: 1024,
                },
                ...studioScope,
              },
            });
            const mageJobId = mageApi?.job_id || null;
            const mageRow = resolveImageTaskRow(
              { ...mageApi, feature: 'image_edit', type: 'image-edit' },
              deps,
              mageJobId,
            );
            mageRow.type = 'image-edit';
            const mageUrl =
              (mageJobId ? `/api/v1/system/jobs/${mageJobId}/download` : null) ||
              resolveTextToImageDownloadUrl(mageRow);
            if (!mageUrl) {
              throw new Error(`Mage Edit completed but no image URL for ${acc.label}`);
            }
            imageResult = {
              imageUrl: mageUrl,
              jobId: mageJobId,
              taskId: mageRow?.id || null,
            };
          } else {
            const hydrated =
              force
                ? null
                : await hydrateClothingImageFromTasks(deps, objectName, apiEndpoint);
            if (hydrated) {
              onStatus?.(
                `Clothing ${i + 1}/${accessories.length}: recovered Krea image from Task Manager — ${acc.label}…`,
              );
              imageResult = hydrated;
            } else {
              onStatus?.(
                `Clothing ${i + 1}/${accessories.length}: Krea (${acc.appearance_slot}) — ${acc.label}…`,
              );
              imageResult = await runSingleTextToImageView(createAndStartTask, deps, {
                prompt: garmentPrompt,
                promptOptions: garmentOpts,
                modelPreference: 'krea2_turbo_text_to_image',
                objectName: `${objectName}_img`,
                seed: null,
                viewId: 'front',
                studioScope,
                clothingLabel: acc.label,
                appearanceSlot: acc.appearance_slot,
              });
            }
          }

          // Emit image ASAP so Clothing cards show a 2D thumb while mesh/rig run.
          results = upsertClothingResultEntry(results, {
            label: acc.label,
            appearance_slot: acc.appearance_slot,
            objectName,
            imageUrl: imageResult.imageUrl,
            imageJobId: imageResult.jobId || existing?.imageJobId || null,
            imageSource: imageResult.imageSource || null,
            rejectedEditJobId: imageResult.rejectedEditJobId || null,
            imageVersions: imageResult.imageVersions || null,
            meshUrl: force ? null : existing?.meshUrl || null,
            meshJobId: force ? null : existing?.meshJobId || null,
            traitUrl: force ? null : existing?.traitUrl || null,
            jobId: force ? null : existing?.jobId || null,
            equipped: Boolean(existing?.equipped),
            equipSlot: existing?.equipSlot || null,
            error: null,
            startedAt: existing?.startedAt || new Date().toISOString(),
            completedAt: null,
          });
          emit(
            updateNode(current, node.id, {
              status: 'running',
              data: { accessories, results },
            }),
          );

          let meshUrl = force ? null : existing?.meshUrl || null;
          let meshApi = !force && existing?.meshJobId ? { job_id: existing.meshJobId } : null;
          if (!meshUrl) {
            const clothingMeshModel =
              getStudioTemplate(current.templateId)?.meshModel ||
              'pixal3d_image_to_textured_mesh';
            const clothingMeshLabel = clothingMeshModel.startsWith('pixal3d')
              ? 'Multiview Image to 3D Mesh'
              : clothingMeshModel.startsWith('trellis2')
                ? 'Standard Image to Textured 3D Mesh'
                : clothingMeshModel === 'trellis_image_to_textured_mesh'
                  ? 'Fast Image to Textured 3D Mesh'
                  : 'mesh';
            onStatus?.(
              `Clothing ${i + 1}/${accessories.length}: ${clothingMeshLabel} mesh…`,
            );
            const imageFile = imageResult.imageFile || await fetchImageAsFile(
              imageResult.imageUrl,
              apiEndpoint,
              `${objectName}.png`,
            );
            setPendingMeshCharge({
              kind: 'clothing',
              selected: isClothingAccessoryChargeSelected(acc),
            });
            meshApi = await createAndStartTask(
              {
                type: 'image-to-3d',
                prompt: garmentSubject,
                imageFile,
                options: {
                  model_preference: clothingMeshModel,
                  object_name: objectName,
                  clothing_label: acc.label,
                  appearance_slot: acc.appearance_slot,
                  ...studioScope,
                },
              },
              null,
            );
            meshUrl =
              getTaskResultModelUrl(meshApi) ||
              getTaskResultModelUrl({ result: meshApi }) ||
              (meshApi?.job_id
                ? `/api/v1/system/jobs/${meshApi.job_id}/download`
                : null);
            if (!meshUrl) {
              throw new Error(`Clothing mesh failed for ${acc.label}`);
            }
          }

          // Emit mesh preview as soon as Pixel3D finishes (before appearance_component).
          results = upsertClothingResultEntry(results, {
            label: acc.label,
            appearance_slot: acc.appearance_slot,
            objectName,
            imageUrl: imageResult.imageUrl,
            imageJobId: imageResult.jobId || existing?.imageJobId || null,
            meshUrl,
            meshJobId:
              meshApi?.job_id || existing?.meshJobId || resolveStudioMeshJobId(meshApi, meshUrl, existing),
            traitUrl: force ? null : existing?.traitUrl || null,
            jobId: force ? null : existing?.jobId || null,
            equipped: Boolean(existing?.equipped),
            equipSlot: existing?.equipSlot || null,
            error: null,
            startedAt: existing?.startedAt || new Date().toISOString(),
            completedAt: null,
          });
          emit(
            updateNode(current, node.id, {
              status: 'running',
              data: { accessories, results },
            }),
          );

          const meshJobId = resolveStudioMeshJobId(meshApi, meshUrl, existing);
          const bodyRigNode = current.nodes.find((n) => n.kind === 'auto_rigging');
          const fitBodyJobId =
            bodyRigNode?.data?.jobId ||
            jobIdFromArtifactUrl(bodyRigNode?.data?.meshUrl || '') ||
            null;
          const rigOpts = buildAppearanceComponentAutoRigOptions({
            appearance_slot: acc.appearance_slot,
            objectName: acc.label,
            fit_body_job_id: fitBodyJobId,
          });
          if (fitBodyJobId) {
            onStatus?.(
              `Clothing ${i + 1}/${accessories.length}: fit_body ← body auto-rig ${fitBodyJobId}`,
            );
          } else {
            // Lite template is the only fit body: no appearance_base fallback.
            throw new Error(
              'No fitted body: run Auto Rig (body) first — garments are fitted to the body auto-rig job',
            );
          }

          let traitUrl = force ? null : existing?.traitUrl || null;
          let rigApi = !force && existing?.jobId ? { job_id: existing.jobId } : null;
          if (!traitUrl) {
            onStatus?.(
              `Clothing ${i + 1}/${accessories.length}: appearance_component → ${rigOpts.appearance_slot}…`,
            );
            let meshFile = null;
            if (!meshJobId) {
              meshFile = await fetchImageAsFile(meshUrl, apiEndpoint, `${objectName}.glb`);
            }
            rigApi = await createAndStartTask(
              {
                type: 'auto-rigging',
                prompt: `Appearance clothing ${acc.label}`,
                imageFile: null,
                options: {
                  object_name: objectName,
                  clothing_label: acc.label,
                  ...rigOpts,
                  ...studioScope,
                  studio_input_mesh_job_id: meshJobId,
                },
              },
              meshFile,
            );
            traitUrl =
              getTaskResultMeshUrl(rigApi) ||
              getTaskResultModelUrl(rigApi) ||
              getTaskResultMeshUrl({ result: rigApi }) ||
              getTaskResultModelUrl({ result: rigApi }) ||
              (rigApi?.job_id
                ? `/api/v1/system/jobs/${rigApi.job_id}/download`
                : null);
          }

          const fullBody =
            rigApi?.result?.rig_info?.full_body_garment ||
            rigApi?.rig_info?.full_body_garment ||
            existing?.fullBody ||
            null;
          if (fullBody?.full_body) {
            // Server flagged a whole garbed body (not a slot garment): never equip
            // or combine it; surface it on the card instead.
            onStatus?.(`Clothing ${i + 1}/${accessories.length}: ${acc.label} is a whole garbed body — not saved as a piece`);
            results = upsertClothingResultEntry(results, {
              label: acc.label,
              appearance_slot: rigOpts.appearance_slot,
              objectName,
              imageUrl: imageResult.imageUrl,
              imageJobId: imageResult.jobId || existing?.imageJobId || null,
              meshUrl,
              meshJobId: meshApi?.job_id || existing?.meshJobId || meshJobId,
              traitUrl,
              jobId: rigApi?.job_id || existing?.jobId || null,
              equipped: false,
              fullBody,
              error: `Whole garbed body, not a ${rigOpts.appearance_slot} garment — regenerate a garment-only mesh`,
              startedAt: existing?.startedAt || new Date().toISOString(),
              completedAt: new Date().toISOString(),
            });
            emit(updateNode(current, node.id, { status: 'running', data: { accessories, results } }));
            continue;
          }

          let equip = { equipped: false };
          if (characterManager && traitUrl) {
            const absolute =
              resolveTaskModelUrl(traitUrl, apiEndpoint) || traitUrl;
            // Waist stacks (pants + shin guards): 2nd piece -> Waist_2 overlay group.
            const equipBase = equipSlotForAppearance(
              normalizeAppearanceSlot(rigOpts.appearance_slot) || rigOpts.appearance_slot,
            );
            const stackIndex = STACKABLE_EQUIP_SLOTS.has(equipBase)
              ? 1 +
                (results || []).filter(
                  (r) =>
                    r?.equipped &&
                    r.objectName !== objectName &&
                    String(r.equipSlot || '').replace(/_\d+$/, '') === equipBase,
                ).length
              : 1;
            equip = await equipAppearanceComponentTrait(
              characterManager,
              absolute,
              rigOpts.appearance_slot,
              { accessorySegment: acc.accessory_segment || null, stackIndex },
            );
          }

          results = upsertClothingResultEntry(results, {
            label: acc.label,
            appearance_slot: rigOpts.appearance_slot,
            objectName,
            imageUrl: imageResult.imageUrl,
            imageJobId: imageResult.jobId || existing?.imageJobId || null,
            meshUrl,
            meshJobId: meshApi?.job_id || existing?.meshJobId || meshJobId,
            traitUrl,
            jobId: rigApi?.job_id || existing?.jobId || null,
            equipped: Boolean(equip.equipped),
            equipSlot: equip.slot || null,
            avatarSessionId: current.data?.avatarSessionId || null,
            error: null,
            startedAt: existing?.startedAt || new Date().toISOString(),
            completedAt: new Date().toISOString(),
          });

          emit(
            updateNode(current, node.id, {
              status: 'running',
              data: { accessories, results },
            }),
          );
          } catch (itemErr) {
            if (itemErr?.code === 'charge_declined') throw itemErr
            const message = itemErr?.message || String(itemErr);
            onStatus?.(
              `Clothing ${i + 1}/${accessories.length} failed — ${acc.label}: ${message}`,
            );
            results = upsertClothingResultEntry(results, {
              label: acc.label,
              appearance_slot: acc.appearance_slot,
              objectName,
              imageUrl: priorGarment?.imageUrl || null,
              imageJobId: priorGarment?.imageJobId || null,
              imageSource: priorGarment?.imageSource || null,
              meshUrl: priorGarment?.meshUrl || null,
              meshJobId: priorGarment?.meshJobId || null,
              traitUrl: priorGarment?.traitUrl || null,
              jobId: priorGarment?.jobId || null,
              equipped: false,
              error: message,
              avatarSessionId: current.data?.avatarSessionId || null,
            });
            emit(
              updateNode(current, node.id, {
                status: 'running',
                data: { accessories, results },
              }),
            );
          }
        }

        emit(
          updateNode(current, node.id, {
            status: 'completed',
            data: { accessories, results },
          }),
        );

        const exportNode = current.nodes.find((n) => n.kind === 'export_asset');
        const rigNode = current.nodes.find((n) => n.kind === 'auto_rigging');
        // End of run: one combined VRM (body + head + every rigged piece) for the main app.
        const bodyJobIdForOutfit =
          rigNode?.data?.jobId || jobIdFromArtifactUrl(rigNode?.data?.meshUrl || '') || null;
        const outfitPieces = collectCombinedOutfitPieces(results);
        let combinedOutfit = exportNode?.data?.combinedOutfit || node.data?.combinedOutfit || null;
        let combinedOutfitError = null;
        if (bodyJobIdForOutfit && outfitPieces.length && !opts.skipCombinedOutfit) {
          const signature = combinedOutfitSignature(bodyJobIdForOutfit, outfitPieces);
          if (combinedOutfit?.signature === signature && combinedOutfit?.url) {
            onStatus?.(`Combined outfit unchanged — reusing ${combinedOutfit.jobId}`);
          } else {
            try {
              combinedOutfit = await requestCombinedOutfit({
                apiEndpoint,
                bodyJobId: bodyJobIdForOutfit,
                pieces: outfitPieces,
                objectName: studioObjectNameFor(current, { role: 'outfit' }),
                onStatus,
                fetchImpl: deps.fetchImpl,
                pollMs: opts.combinePollMs,
              });
              onStatus?.(
                `Combined outfit ready (${combinedOutfit.jobId}) — Open outfit in viewport`,
              );
            } catch (combineErr) {
              combinedOutfitError = combineErr?.message || String(combineErr);
              combinedOutfit = null;
              onStatus?.(`Combined outfit failed: ${combinedOutfitError}`);
            }
          }
        }
        if (combinedOutfit) {
          emit(updateNode(current, node.id, { data: { combinedOutfit } }));
        }
        if (exportNode) {
          emit(
            updateNode(current, exportNode.id, {
              status: combinedOutfitError ? 'failed' : 'completed',
              data: {
                meshUrl: rigNode?.data?.meshUrl || exportNode.data?.meshUrl,
                combinedOutfit,
                combinedOutfitUrl: combinedOutfit?.url || null,
                combinedOutfitError,
                clothingResults: results,
                avatarSessionId: current.data?.avatarSessionId || null,
                ...(combinedOutfitError ? { statusMessage: combinedOutfitError } : {}),
              },
            }),
          );
        }
      } catch (err) {
        emit(
          updateNode(current, node.id, {
            status: 'failed',
            data: { accessories, results },
          }),
        );
        throw err;
      }
    }
  }
  } finally {
    endMeshChargeSession();
  }

  return current;
}
