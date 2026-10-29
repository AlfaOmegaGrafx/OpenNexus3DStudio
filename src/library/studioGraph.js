/**
 * Studio pipeline graph — Lychee/3DGenStudio-style node model.
 * Execution stays in TaskManager / 3DAIGC-API; this module is pure data.
 */

import {
  normalizeTextToImagePromptOptions,
  STUDIO_MESH_READY_TEXT_TO_IMAGE_OPTIONS,
  STUDIO_MULTIVIEW_TEXT_TO_IMAGE_OPTIONS,
  STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
} from './textToImagePromptOptions.js';
import {
  AUTO_RIG_MODES,
  DEFAULT_HUMANOID_TEMPLATE_ID,
  TEMPLATE_RIG_MODEL_ID,
} from './avatarPipelineCatalog.js';
import {
  DEFAULT_STUDIO_CLOTHING_TEXT,
  parseClothingAccessoryLines,
  normalizeGarmentCutToken,
  resolveGarmentCut,
} from './appearanceClothing.js';
import { slugifyObjectName } from './objectNameUtils.js';
import { buildStudioObjectName } from './studioOutputId.js';
import { resolveStudioCombinedOutfit } from './studioCardPreview.js';
import {
  formatTaskDurationMs,
  formatTaskTimestamp,
  formatStudioPreviewLabel,
  getTaskElapsedMs,
} from './taskPersistence.js';

export const STUDIO_STAGES = Object.freeze([
  { id: 'prompt', label: 'Prompt' },
  { id: 'image', label: 'Image' },
  { id: 'edit', label: 'Edit' },
  { id: 'mesh', label: '3D Mesh' },
  { id: 'rig', label: 'Rig' },
  { id: 'export', label: 'Export' },
]);

export const STUDIO_NODE_KINDS = Object.freeze({
  text_prompt: {
    id: 'text_prompt',
    label: 'Text Prompt',
    stage: 'prompt',
    runnable: false,
  },
  text_to_image: {
    id: 'text_to_image',
    label: 'Text to Image',
    stage: 'image',
    runnable: true,
    taskType: 'text-to-image',
    defaultModel: 'krea2_turbo_text_to_image',
  },
  image_edit: {
    id: 'image_edit',
    label: 'Edit Image',
    stage: 'edit',
    runnable: true,
    taskType: 'image-edit',
    defaultModel: 'mage_flow_edit_turbo',
  },
  image_to_3d: {
    id: 'image_to_3d',
    label: 'Image to 3D Mesh',
    stage: 'mesh',
    runnable: true,
    taskType: 'image-to-3d',
    defaultModel: 'pixal3d_image_to_textured_mesh',
  },
  auto_rigging: {
    id: 'auto_rigging',
    label: 'Auto Rigging',
    stage: 'rig',
    runnable: true,
    taskType: 'auto-rigging',
    defaultModel: 'skintokens_auto_rig',
  },
  appearance_clothing: {
    id: 'appearance_clothing',
    label: 'Clothing Slot Fit',
    stage: 'rig',
    runnable: true,
    taskType: 'auto-rigging',
    defaultModel: 'appearance_component_auto_rig',
  },
  export_asset: {
    id: 'export_asset',
    label: 'Open in Viewport',
    stage: 'export',
    runnable: false,
  },
});

/** Selectable Studio pipeline templates (separate product paths). */
export const STUDIO_TEMPLATES = Object.freeze([
  {
    id: 'krea_trellis2',
    label: 'Textured 3D Mesh',
    shortLabel: 'Mesh',
    description: 'Text to image, then textured mesh',
    defaultName: 'Textured 3D Mesh',
    imageModel: 'krea2_turbo_text_to_image',
    meshModel: 'pixal3d_image_to_textured_mesh',
    promptOptions: STUDIO_MESH_READY_TEXT_TO_IMAGE_OPTIONS,
    bodyRigMode: AUTO_RIG_MODES.FULL,
    bodyRigModel: 'skintokens_auto_rig',
    includeClothing: false,
  },
  {
    id: 'krea_mage_pixel3dm',
    label: 'Edit then 3D Mesh',
    shortLabel: 'Edit+Mesh',
    description: 'Text to image, instruction edit, then textured mesh',
    defaultName: 'Edit then 3D Mesh',
    imageModel: 'krea2_turbo_text_to_image',
    editModel: 'mage_flow_edit_turbo',
    meshModel: 'pixal3d_image_to_textured_mesh',
    promptOptions: STUDIO_MESH_READY_TEXT_TO_IMAGE_OPTIONS,
    bodyRigMode: AUTO_RIG_MODES.FULL,
    bodyRigModel: 'skintokens_auto_rig',
    includeClothing: false,
    includeImageEdit: true,
  },
  {
    id: 'krea_trellis_multiview',
    label: 'Six Image View to 3D Mesh',
    shortLabel: '6-View',
    description: 'Six orthographic views, then Multiview Image to 3D Mesh',
    defaultName: 'Six Image View to 3D Mesh',
    imageModel: 'krea2_turbo_text_to_image',
    meshModel: 'pixal3d_image_to_textured_mesh',
    promptOptions: STUDIO_MULTIVIEW_TEXT_TO_IMAGE_OPTIONS,
    bodyRigMode: AUTO_RIG_MODES.FULL,
    bodyRigModel: 'skintokens_auto_rig',
    includeClothing: false,
  },
  {
    id: 'krea_composable_avatar_body',
    label: 'Body and Clothing',
    shortLabel: 'Body+Cloth',
    description: 'Body plus clothing slots, optional 3DGSavatar',
    defaultName: 'Body and Clothing',
    imageModel: 'krea2_turbo_text_to_image',
    meshModel: 'pixal3d_image_to_textured_mesh',
    promptOptions: STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
    bodyRigMode: AUTO_RIG_MODES.TEMPLATE_WRAP,
    bodyRigModel: TEMPLATE_RIG_MODEL_ID,
    includeClothing: true,
    includeArc2AvatarHead: true,
  },
]);

/** Legacy Studio template ids → current catalog ids. */
export const STUDIO_TEMPLATE_ID_ALIASES = Object.freeze({
  krea_mage_trellis2: 'krea_mage_pixel3dm',
});

export const DEFAULT_STUDIO_TEMPLATE_ID = 'krea_trellis2';
/** Default Studio mesh is Pixel3D (`pixal3d_image_to_textured_mesh`); id `krea_trellis2` is legacy-compatible only — not TRELLIS.2. */

/**
 * Default canvas positions — Body+Cloth reference:
 * top row Prompt → Image→3D → Auto Rig → Viewport; Text-to-Image dipped;
 * Appearance Clothing on a lower row under Auto Rig (no overlap / spaghetti).
 */
export const STUDIO_GRAPH_LAYOUT_VERSION = 5;

/**
 * Heal mistaken one-word defaults back to descriptive ≤4-word names (no vendors).
 * Also map vendor-revealing legacy titles → generic descriptive names.
 */
const LEGACY_STUDIO_PROJECT_NAMES = Object.freeze({
  Mesh: 'Textured 3D Mesh',
  Edit: 'Edit then 3D Mesh',
  Turnaround: 'Six Image View to 3D Mesh',
  'Textured Mesh': 'Textured 3D Mesh',
  'Edit then Mesh': 'Edit then 3D Mesh',
  'Six View Mesh': 'Six Image View to 3D Mesh',
  'Six Image View 3D Mesh': 'Six Image View to 3D Mesh',
  Clothing: 'Body and Clothing',
  'Body+Cloth': 'Body and Clothing',
  'Studio Body Clothing': 'Body and Clothing',
  'Krea composable body': 'Body and Clothing',
  'Krea → TRELLIS.2': 'Textured 3D Mesh',
  'Krea → Pixel3D': 'Textured 3D Mesh',
});

/** Mistaken one-word / vendor card titles → descriptive ≤4-word labels. */
const LEGACY_STUDIO_NODE_LABELS = Object.freeze({
  Prompt: 'Text Prompt',
  Image: 'Text to Image',
  Edit: 'Edit Image',
  'Instruction Edit': 'Edit Image',
  'Image Edit': 'Edit Image',
  Mesh: 'Image to 3D Mesh',
  'Image to 3D': 'Image to 3D Mesh',
  Rig: 'Auto Rigging',
  Wrap: 'Wrap Auto Rig',
  Clothing: 'Clothing Slot Fit',
  'Clothing Fit': 'Clothing Slot Fit',
  Viewport: 'Open in Viewport',
  'Appearance Clothing': 'Clothing Slot Fit',
});

export const STUDIO_GRAPH_LAYOUT = Object.freeze({
  colStep: 300,
  originX: 40,
  rowY: 40,
  imageY: 220,
  clothingY: 460,
});

/**
 * @param {'text_prompt'|'text_to_image'|'image_edit'|'image_to_3d'|'auto_rigging'|'appearance_clothing'|'export_asset'} kind
 * @param {{ includeImageEdit?: boolean, includeClothing?: boolean }} layout
 * @returns {{ x: number, y: number }}
 */
export function getStudioGraphNodePosition(kind, layout = {}) {
  const { colStep, originX, rowY, imageY, clothingY } = STUDIO_GRAPH_LAYOUT;
  const includeImageEdit = Boolean(layout.includeImageEdit);
  const includeClothing = Boolean(layout.includeClothing);
  const col = (index) => originX + index * colStep;

  const kindCol = {
    text_prompt: 0,
    text_to_image: 1,
    image_edit: includeImageEdit ? 2 : -1,
    image_to_3d: includeImageEdit ? 3 : 2,
    auto_rigging: includeImageEdit ? 4 : 3,
    appearance_clothing: includeImageEdit ? 4 : 3,
    export_asset: includeImageEdit ? 5 : includeClothing ? 4 : 4,
  };
  const x = col(kindCol[kind] ?? 0);
  if (kind === 'text_to_image') return { x, y: imageY };
  if (kind === 'appearance_clothing') return { x, y: clothingY };
  return { x, y: rowY };
}

/** @deprecated Legacy flat row — used to heal stored projects on migrate. */
const LEGACY_STUDIO_GRAPH_FLAT_Y = 120;
const LEGACY_STUDIO_GRAPH_CLOTHING_Y = 280;
const LEGACY_STUDIO_GRAPH_CLOTHING_Y_V1 = 312;

export function getStudioTemplate(templateId) {
  const resolved =
    STUDIO_TEMPLATE_ID_ALIASES[templateId] || templateId;
  return (
    STUDIO_TEMPLATES.find((t) => t.id === resolved) ||
    STUDIO_TEMPLATES.find((t) => t.id === DEFAULT_STUDIO_TEMPLATE_ID)
  );
}

function newId(prefix) {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}`;
}

/**
 * @param {string} templateId
 * @param {{
 *   prompt?: string,
 *   projectName?: string,
 *   clothingText?: string,
 *   headJobId?: string,
 *   avatarSessionId?: string,
 * }} [opts]
 */
export function createStudioProject(templateId = DEFAULT_STUDIO_TEMPLATE_ID, opts = {}) {
  const template = getStudioTemplate(templateId);
  const prompt = typeof opts.prompt === 'string' ? opts.prompt : '';
  const projectName =
    typeof opts.projectName === 'string' && opts.projectName.trim()
      ? opts.projectName.trim()
      : template.defaultName;
  const clothingTextExplicit = Object.prototype.hasOwnProperty.call(opts, 'clothingText');
  let clothingText = clothingTextExplicit ? String(opts.clothingText ?? '') : '';
  if (!clothingTextExplicit && template.includeClothing) {
    clothingText = DEFAULT_STUDIO_CLOTHING_TEXT;
  }
  const headJobId = typeof opts.headJobId === 'string' ? opts.headJobId.trim() : '';
  const avatarSessionId =
    (typeof opts.avatarSessionId === 'string' && opts.avatarSessionId.trim()) ||
    (headJobId ? `avatar_${headJobId}` : newId('avatar'));

  const includeImageEdit = Boolean(template.includeImageEdit);
  const includeClothing = Boolean(template.includeClothing);
  const graphLayout = { includeImageEdit, includeClothing };
  const nodePos = (kind) => getStudioGraphNodePosition(kind, graphLayout);

  const promptNode = {
    id: newId('n'),
    kind: 'text_prompt',
    label: STUDIO_NODE_KINDS.text_prompt.label,
    stage: 'prompt',
    status: 'ready',
    data: { prompt, clothingText },
    position: nodePos('text_prompt'),
  };
  const imageNode = {
    id: newId('n'),
    kind: 'text_to_image',
    label: STUDIO_NODE_KINDS.text_to_image.label,
    stage: 'image',
    status: 'idle',
    data: {
      modelPreference: template.imageModel,
      promptOptions: {
        ...template.promptOptions,
        ...(opts.promptOptions && typeof opts.promptOptions === 'object'
          ? opts.promptOptions
          : {}),
      },
      taskId: null,
      imageUrl: null,
      garbedImageUrl: null,
      garbedJobId: null,
      garbedTaskId: null,
      garbedStatusMessage: null,
    },
    position: nodePos('text_to_image'),
  };

  const editPrompt =
    typeof opts.editPrompt === 'string' ? opts.editPrompt : '';
  let editNode = null;
  if (includeImageEdit) {
    editNode = {
      id: newId('n'),
      kind: 'image_edit',
      label: STUDIO_NODE_KINDS.image_edit.label,
      stage: 'edit',
      status: 'idle',
      data: {
        modelPreference: template.editModel || 'mage_flow_edit_turbo',
        editPrompt,
        taskId: null,
        imageUrl: null,
      },
      position: nodePos('image_edit'),
    };
  }

  const meshNode = {
    id: newId('n'),
    kind: 'image_to_3d',
    label: STUDIO_NODE_KINDS.image_to_3d.label,
    stage: 'mesh',
    status: 'idle',
    data: {
      modelPreference: template.meshModel,
      taskId: null,
      meshUrl: null,
      objectName: projectName,
    },
    position: nodePos('image_to_3d'),
  };
  const bodyRigMode = template.bodyRigMode || AUTO_RIG_MODES.FULL;
  const bodyRigModel =
    template.bodyRigModel || STUDIO_NODE_KINDS.auto_rigging.defaultModel;
  const rigNode = {
    id: newId('n'),
    kind: 'auto_rigging',
    label:
      bodyRigMode === AUTO_RIG_MODES.TEMPLATE_WRAP
        ? 'Wrap Auto Rig'
        : STUDIO_NODE_KINDS.auto_rigging.label,
    stage: 'rig',
    status: 'idle',
    data: {
      modelPreference: bodyRigModel,
      rigMode: bodyRigMode,
      humanoidTemplateId:
        bodyRigMode === AUTO_RIG_MODES.TEMPLATE ||
        bodyRigMode === AUTO_RIG_MODES.TEMPLATE_WRAP
          ? DEFAULT_HUMANOID_TEMPLATE_ID
          : undefined,
      taskId: null,
      meshUrl: null,
      objectName: projectName,
    },
    position: nodePos('auto_rigging'),
  };

  const nodes = [promptNode, imageNode];
  if (editNode) nodes.push(editNode);
  nodes.push(meshNode, rigNode);

  const edges = [
    { id: newId('e'), source: promptNode.id, target: imageNode.id },
  ];
  if (editNode) {
    edges.push(
      { id: newId('e'), source: imageNode.id, target: editNode.id },
      { id: newId('e'), source: editNode.id, target: meshNode.id },
    );
  } else {
    edges.push({ id: newId('e'), source: imageNode.id, target: meshNode.id });
  }
  edges.push({ id: newId('e'), source: meshNode.id, target: rigNode.id });

  let clothingNode = null;
  if (template.includeClothing) {
    clothingNode = {
      id: newId('n'),
      kind: 'appearance_clothing',
      label: STUDIO_NODE_KINDS.appearance_clothing.label,
      stage: 'rig',
      status: 'idle',
      data: {
        accessories: parseClothingAccessoryLines(clothingText),
        results: [],
      },
      position: nodePos('appearance_clothing'),
    };
    nodes.push(clothingNode);
    edges.push({
      id: newId('e'),
      source: rigNode.id,
      target: clothingNode.id,
      sourceHandle: 'bottom',
      targetHandle: 'left',
    });
  }

  const exportNode = {
    id: newId('n'),
    kind: 'export_asset',
    label: STUDIO_NODE_KINDS.export_asset.label,
    stage: 'export',
    status: 'idle',
    data: { meshUrl: null },
    position: nodePos('export_asset'),
  };
  nodes.push(exportNode);
  const exportSource = clothingNode || rigNode;
  edges.push(
    clothingNode
      ? {
          id: newId('e'),
          source: exportSource.id,
          target: exportNode.id,
          sourceHandle: 'right',
          targetHandle: 'left',
        }
      : { id: newId('e'), source: exportSource.id, target: exportNode.id },
  );

  return {
    id: newId('proj'),
    name: projectName,
    templateId: template.id,
    createdAt: new Date().toISOString(),
    data: {
      clothingText,
      headJobId,
      avatarSessionId,
      graphLayoutVersion: STUDIO_GRAPH_LAYOUT_VERSION,
    },
    nodes,
    edges,
  };
}

/**
 * Locked single-image pipeline: Krea 2 Turbo → Pixel3D (Multiview Image to 3D Mesh).
 * Template id stays `krea_trellis2` for saved-project compatibility.
 * @param {{ prompt?: string, projectName?: string }} [opts]
 */
export function createKreaTrellisTemplate(opts = {}) {
  return createStudioProject('krea_trellis2', opts);
}

/**
 * Krea → Mage-Flow-Edit → TRELLIS.2 (optional instruction edit before mesh).
 * @param {{ prompt?: string, editPrompt?: string, projectName?: string }} [opts]
 */
export function createKreaMageTrellisTemplate(opts = {}) {
  return createStudioProject('krea_mage_pixel3dm', opts);
}

/** @deprecated Use {@link createKreaMageTrellisTemplate} (now TRELLIS.2 image mesh). */
export const createKreaMagePixel3dTemplate = createKreaMageTrellisTemplate;

/**
 * Orthographic turnaround pipeline: Krea ×6 → Pixel3D multi-view.
 * Template id stays `krea_trellis_multiview` for saved-project compatibility.
 * @param {{ prompt?: string, projectName?: string }} [opts]
 */
export function createKreaTrellisMultiviewTemplate(opts = {}) {
  return createStudioProject('krea_trellis_multiview', opts);
}

/**
 * Neck-open body + clothing → Appearance slots (composable VRM).
 * @param {{ prompt?: string, projectName?: string, clothingText?: string, headJobId?: string }} [opts]
 */
export function createKreaComposableAvatarBodyTemplate(opts = {}) {
  return createStudioProject('krea_composable_avatar_body', opts);
}

const STUDIO_ARTIFACT_DATA_KEYS = [
  'imageUrl',
  'views',
  'meshUrl',
  'jobId',
  'taskId',
  'inputMeshUrl',
  'inputMeshJobId',
  'results',
  'objectName',
  'promptOptions',
  'startedAt',
  'completedAt',
];

function remapStudioNodeId(project, fromId, toId) {
  if (!project?.nodes || !fromId || !toId || fromId === toId) return project;
  if (project.nodes.some((n) => n.id === toId)) return project;
  return {
    ...project,
    nodes: project.nodes.map((n) => (n.id === fromId ? { ...n, id: toId } : n)),
    edges: project.edges.map((e) => ({
      ...e,
      source: e.source === fromId ? toId : e.source,
      target: e.target === fromId ? toId : e.target,
    })),
  };
}

function mergeStudioArtifactData(templateData, oldData) {
  const merged = { ...(templateData || {}) };
  if (!oldData) return merged;
  for (const key of STUDIO_ARTIFACT_DATA_KEYS) {
    if (oldData[key] != null) merged[key] = oldData[key];
  }
  return merged;
}

function studioKindsForTemplate(template) {
  const kinds = new Set([
    'text_prompt',
    'text_to_image',
    'image_to_3d',
    'auto_rigging',
    'export_asset',
  ]);
  if (template?.includeImageEdit) kinds.add('image_edit');
  if (template?.includeClothing) kinds.add('appearance_clothing');
  return kinds;
}

/**
 * Switch pipeline template without dropping produced stage cards.
 * Re-run updates a stage in place; Reset is the explicit wipe.
 * Nodes that the new template does not include are stashed on
 * `data.preservedByKind` and restored if you switch back.
 *
 * @param {object} project
 * @param {string} templateId
 * @param {{
 *   prompt?: string,
 *   editPrompt?: string,
 *   clothingText?: string,
 *   headJobId?: string,
 *   promptOptions?: object,
 *   projectName?: string,
 * }} [opts]
 */
export function applyStudioTemplate(project, templateId, opts = {}) {
  const template = getStudioTemplate(templateId);
  if (!project?.nodes) {
    return createStudioProject(template.id, opts);
  }

  const preserved = { ...(project.data?.preservedByKind || {}) };
  const nextKinds = studioKindsForTemplate(template);
  for (const node of project.nodes) {
    if (!nextKinds.has(node.kind) && (nodeHasStudioArtifact(node) || node.kind === 'image_edit')) {
      preserved[node.kind] = {
        status: node.status,
        data: { ...(node.data || {}) },
        position: node.position || null,
      };
    }
  }

  const existingClothing = Object.prototype.hasOwnProperty.call(opts, 'clothingText')
    ? String(opts.clothingText ?? '')
    : getClothingText(project);
  let clothingText = existingClothing;
  if (template.includeClothing && !String(clothingText || '').trim()) {
    clothingText = DEFAULT_STUDIO_CLOTHING_TEXT;
  }

  const stashedEdit = preserved.image_edit?.data || {};
  let next = createStudioProject(template.id, {
    prompt: Object.prototype.hasOwnProperty.call(opts, 'prompt')
      ? opts.prompt
      : getPromptText(project),
    editPrompt: Object.prototype.hasOwnProperty.call(opts, 'editPrompt')
      ? opts.editPrompt
      : getEditPrompt(project) || stashedEdit.editPrompt || '',
    clothingText,
    headJobId: Object.prototype.hasOwnProperty.call(opts, 'headJobId')
      ? opts.headJobId
      : getHeadJobId(project),
    avatarSessionId: project.data?.avatarSessionId,
    projectName:
      (typeof opts.projectName === 'string' && opts.projectName.trim()) ||
      project.name ||
      template.defaultName,
    promptOptions: opts.promptOptions,
  });

  next = {
    ...next,
    id: project.id,
    createdAt: project.createdAt || next.createdAt,
    data: {
      ...(project.data || {}),
      ...next.data,
      studioWorkspaceId: project.data?.studioWorkspaceId,
      preservedByKind: preserved,
    },
  };

  const snapshotForKind = (kind) => {
    const live = project.nodes.find((n) => n.kind === kind);
    if (live) return live;
    const stash = preserved[kind];
    if (!stash) return null;
    return {
      id: null,
      kind,
      status: stash.status,
      data: stash.data,
      position: stash.position,
    };
  };

  for (const kind of nextKinds) {
    const newNode = next.nodes.find((n) => n.kind === kind);
    const old = snapshotForKind(kind);
    if (!newNode || !old) continue;
    if (old.id) {
      next = remapStudioNodeId(next, newNode.id, old.id);
    }
    const nodeId = old.id || newNode.id;
    const current = next.nodes.find((n) => n.id === nodeId) || newNode;
    const mergedData = mergeStudioArtifactData(current.data, old.data);
    if (kind === 'appearance_clothing') {
      mergedData.results = Array.isArray(old.data?.results) ? old.data.results : [];
      if (Array.isArray(old.data?.accessories) && old.data.accessories.length) {
        mergedData.accessories = old.data.accessories;
      }
    }
    const mergedNode = { ...current, data: mergedData };
    const keepStatus = nodeHasStudioArtifact(mergedNode)
      ? old.status === 'running'
        ? 'completed'
        : old.status || 'completed'
      : current.status;
    next = updateNode(next, nodeId, {
      status: keepStatus,
      data: mergedData,
      position: old.position || current.position,
    });
  }

  const stillPreserved = { ...preserved };
  for (const node of next.nodes) {
    delete stillPreserved[node.kind];
  }
  next = {
    ...next,
    data: {
      ...(next.data || {}),
      preservedByKind: stillPreserved,
    },
  };

  return migrateStudioProject(next);
}

/**
 * Snap nodes to the current reference layout when the project still uses a
 * legacy flat row or an older layout version (avoids overlapping clothing).
 * @param {object} project
 * @returns {object}
 */
export function healStudioGraphLayout(project) {
  if (!project?.nodes?.length) return project;
  const template = getStudioTemplate(project.templateId);
  const includeImageEdit = Boolean(template?.includeImageEdit);
  const includeClothing = project.nodes.some((n) => n.kind === 'appearance_clothing');
  const layout = { includeImageEdit, includeClothing };

  const layoutVersion = Number(project.data?.graphLayoutVersion) || 0;
  const needsVersionHeal = layoutVersion < STUDIO_GRAPH_LAYOUT_VERSION;

  const usesLegacyFlatRow = project.nodes.some((n) => {
    if (n.kind === 'text_to_image') {
      return n.position?.y === LEGACY_STUDIO_GRAPH_FLAT_Y;
    }
    if (n.kind === 'appearance_clothing') {
      return (
        n.position?.y === LEGACY_STUDIO_GRAPH_CLOTHING_Y ||
        n.position?.y === LEGACY_STUDIO_GRAPH_CLOTHING_Y_V1
      );
    }
    if (
      n.kind === 'text_prompt' ||
      n.kind === 'image_to_3d' ||
      n.kind === 'auto_rigging' ||
      n.kind === 'export_asset' ||
      n.kind === 'image_edit'
    ) {
      return n.position?.y === LEGACY_STUDIO_GRAPH_FLAT_Y;
    }
    return false;
  });

  let next = project;
  let changed = false;

  if (usesLegacyFlatRow || needsVersionHeal) {
    for (const node of next.nodes) {
      const target = getStudioGraphNodePosition(node.kind, layout);
      if (
        node.position?.x === target.x &&
        node.position?.y === target.y
      ) {
        continue;
      }
      next = updateNode(next, node.id, { position: target });
      changed = true;
    }
  }

  // Always ensure Clothing → Viewport wire (right→left). Missing handle ids used to drop it.
  if (includeClothing && Array.isArray(next.edges)) {
    const byKind = Object.fromEntries(next.nodes.map((n) => [n.kind, n]));
    const clothing = byKind.appearance_clothing;
    const rig = byKind.auto_rigging;
    const exp = byKind.export_asset;
    let edges = next.edges.map((e) => {
      if (rig && clothing && e.source === rig.id && e.target === clothing.id) {
        if (e.sourceHandle === 'bottom' && e.targetHandle === 'left') return e;
        changed = true;
        return { ...e, sourceHandle: 'bottom', targetHandle: 'left' };
      }
      if (clothing && exp && e.source === clothing.id && e.target === exp.id) {
        if (e.sourceHandle === 'right' && e.targetHandle === 'left') return e;
        changed = true;
        return { ...e, sourceHandle: 'right', targetHandle: 'left' };
      }
      return e;
    });
    if (clothing && exp) {
      if (rig) {
        const before = edges.length;
        edges = edges.filter(
          (e) => !(e.source === rig.id && e.target === exp.id),
        );
        if (edges.length !== before) changed = true;
      }
      if (!edges.some((e) => e.source === clothing.id && e.target === exp.id)) {
        edges.push({
          id: `e_cloth_export_${String(clothing.id).slice(-8)}`,
          source: clothing.id,
          target: exp.id,
          sourceHandle: 'right',
          targetHandle: 'left',
        });
        changed = true;
      }
    }
    if (changed) next = { ...next, edges };
  }

  // Migrate legacy default project names (exact match only — never rename custom titles).
  const mappedName = LEGACY_STUDIO_PROJECT_NAMES[String(next.name || '').trim()];
  if (mappedName && mappedName !== next.name) {
    next = { ...next, name: mappedName };
    changed = true;
  }

  // Migrate legacy node card titles to current short labels.
  for (const node of next.nodes) {
    const mappedLabel = LEGACY_STUDIO_NODE_LABELS[String(node.label || '').trim()];
    const wrapLabel =
      node.kind === 'auto_rigging' &&
      node.data?.rigMode === AUTO_RIG_MODES.TEMPLATE_WRAP
        ? 'Wrap Auto Rig'
        : null;
    const targetLabel = wrapLabel || mappedLabel || null;
    if (targetLabel && targetLabel !== node.label) {
      next = updateNode(next, node.id, { label: targetLabel });
      changed = true;
    }
  }

  if (!changed && !needsVersionHeal) return project;

  return {
    ...next,
    data: {
      ...(next.data || {}),
      graphLayoutVersion: STUDIO_GRAPH_LAYOUT_VERSION,
    },
  };
}

export function getNodeKind(kind) {
  return STUDIO_NODE_KINDS[kind] || null;
}

export function getUpstreamNode(project, nodeId) {
  const edge = project.edges.find((e) => e.target === nodeId);
  if (!edge) return null;
  return project.nodes.find((n) => n.id === edge.source) || null;
}

export function getDownstreamNodes(project, nodeId) {
  const targets = project.edges.filter((e) => e.source === nodeId).map((e) => e.target);
  return project.nodes.filter((n) => targets.includes(n.id));
}

/**
 * Stamp Started/Completed ISO times onto a node. Re-run resets the clock.
 * Explicit timestamps in `existingData` (hydrate / Task Manager) win over `now`.
 * @param {object} [existingData]
 * @param {'running'|'completed'|'failed'} phase
 */
export function applyStudioRunTiming(existingData, phase) {
  const now = new Date().toISOString();
  const data = existingData && typeof existingData === 'object' ? existingData : {};
  if (phase === 'running') {
    return { startedAt: now, completedAt: null };
  }
  if (phase === 'completed' || phase === 'failed') {
    return {
      startedAt: data.startedAt || now,
      completedAt: data.completedAt || now,
    };
  }
  return {};
}

/**
 * Same Started / Completed / elapsed line as Task Manager generation cards
 * (`mm-dd-yyyy h:mm:ss AM/PM EDT` via formatTaskTimestamp).
 * @param {object} [node]
 * @returns {string}
 */
export function formatStudioNodeTiming(node) {
  const started = node?.data?.startedAt;
  const completed = node?.data?.completedAt;
  const display = getStudioNodeDisplayStatus(node);
  if (display === 'running') {
    return started ? `Started ${formatTaskTimestamp(started)}` : '';
  }
  const parts = [];
  if (started) parts.push(`Started ${formatTaskTimestamp(started)}`);
  if (completed) parts.push(`Completed ${formatTaskTimestamp(completed)}`);
  const elapsedMs = getTaskElapsedMs({
    startedAt: started,
    createdAt: started,
    completedAt: completed,
  });
  if (elapsedMs != null) parts.push(`${formatTaskDurationMs(elapsedMs)} elapsed`);
  return parts.join(' • ');
}

/**
 * Started/Completed line for Body+Cloth "Generated image" (garbed preview).
 * @param {object} [imageNode] text_to_image node
 * @returns {string}
 */
export function formatStudioGarbedTiming(imageNode) {
  const data = imageNode?.data || {};
  const started = data.garbedStartedAt;
  const completed = data.garbedCompletedAt;
  if (!started && !completed) return '';
  const parts = [];
  if (started) parts.push(`Started ${formatTaskTimestamp(started)}`);
  if (completed) parts.push(`Completed ${formatTaskTimestamp(completed)}`);
  const elapsedMs = getTaskElapsedMs({
    startedAt: started,
    createdAt: started,
    completedAt: completed,
  });
  if (elapsedMs != null) parts.push(`${formatTaskDurationMs(elapsedMs)} elapsed`);
  return parts.join(' • ');
}

export function updateNode(project, nodeId, patch) {
  return {
    ...project,
    nodes: project.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      let data = patch.data ? { ...n.data, ...patch.data } : n.data;
      if (Object.prototype.hasOwnProperty.call(patch, 'status')) {
        if (patch.status === 'running' && n.status !== 'running') {
          data = { ...data, ...applyStudioRunTiming(data, 'running') };
        } else if (patch.status === 'completed' || patch.status === 'failed') {
          data = { ...data, ...applyStudioRunTiming(data, patch.status) };
        }
      }
      return {
        ...n,
        ...patch,
        data,
      };
    }),
  };
}

export function setPromptText(project, prompt) {
  const promptNode = project.nodes.find((n) => n.kind === 'text_prompt');
  if (!promptNode) return project;
  return updateNode(project, promptNode.id, {
    status: prompt.trim() ? 'ready' : 'idle',
    data: { prompt },
  });
}

export function getPromptText(project) {
  const promptNode = project.nodes.find((n) => n.kind === 'text_prompt');
  return promptNode?.data?.prompt ?? '';
}

export function setEditPrompt(project, editPrompt) {
  const editNode = project.nodes.find((n) => n.kind === 'image_edit');
  if (!editNode) return project;
  const text = typeof editPrompt === 'string' ? editPrompt : '';
  return updateNode(project, editNode.id, {
    data: { editPrompt: text },
  });
}

export function getEditPrompt(project) {
  const editNode = project.nodes.find((n) => n.kind === 'image_edit');
  return editNode?.data?.editPrompt ?? '';
}

export function getClothingText(project) {
  const fromData = project?.data?.clothingText;
  if (typeof fromData === 'string') return fromData;
  const promptNode = project?.nodes?.find((n) => n.kind === 'text_prompt');
  return promptNode?.data?.clothingText ?? '';
}

export function setClothingText(project, clothingText) {
  const text = typeof clothingText === 'string' ? clothingText : '';
  const accessories = parseClothingAccessoryLines(text);
  let next = {
    ...project,
    data: {
      ...(project.data || {}),
      clothingText: text,
    },
  };
  const promptNode = next.nodes.find((n) => n.kind === 'text_prompt');
  if (promptNode) {
    next = updateNode(next, promptNode.id, { data: { clothingText: text } });
  }
  const clothingNode = next.nodes.find((n) => n.kind === 'appearance_clothing');
  if (clothingNode) {
    const prevAcc = clothingNode.data?.accessories || [];
    const merged = accessories.map((acc) => {
      const prior =
        prevAcc.find(
          (p) =>
            p?.label === acc.label && p?.appearance_slot === acc.appearance_slot,
        ) ||
        prevAcc.find((p) => p?.object_name && p.object_name === acc.object_name);
      const editPrompt =
        typeof prior?.editPrompt === 'string' ? prior.editPrompt : '';
      return { ...acc, editPrompt, locked: Boolean(prior?.locked) };
    });
    next = updateNode(next, clothingNode.id, {
      status: merged.length ? 'ready' : 'idle',
      data: { accessories: merged, results: clothingNode.data?.results || [] },
    });
  }
  return next;
}

/**
 * Per-garment Mage-Flow-Edit instruction (Body+Cloth clothing cards).
 * @param {object} project
 * @param {number} index
 * @param {string} editPrompt
 */
export function setClothingEditPrompt(project, index, editPrompt) {
  const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
  if (!clothingNode) return project;
  const accessories = [...(clothingNode.data?.accessories || [])];
  if (!accessories[index]) return project;
  const text = typeof editPrompt === 'string' ? editPrompt : '';
  accessories[index] = {
    ...accessories[index],
    editPrompt: text,
  };
  return updateNode(project, clothingNode.id, { data: { accessories } });
}

/**
 * @param {object} project
 * @param {number} index
 * @returns {string}
 */
export function getClothingEditPrompt(project, index) {
  const clothingNode = project?.nodes?.find((n) => n.kind === 'appearance_clothing');
  const acc = clothingNode?.data?.accessories?.[index];
  return typeof acc?.editPrompt === 'string' ? acc.editPrompt : '';
}

/** A locked clothing card is left as it is on full run, continue, and re-run. */
export function clothingAccessoryIsLocked(acc) {
  return Boolean(acc?.locked);
}

/**
 * A locked clothing card is skipped on every run once its image has a rig.
 * The one exception is an image that does not yet have a rig generated from it.
 * @param {object} acc
 * @param {object|null|undefined} result
 */
export function clothingLockedCardSkipsRun(acc, result) {
  if (!clothingAccessoryIsLocked(acc)) return false;
  const imageUrl = typeof result?.imageUrl === 'string' ? result.imageUrl.trim() : '';
  const traitUrl = typeof result?.traitUrl === 'string' ? result.traitUrl.trim() : '';
  return !(imageUrl && !traitUrl);
}

/**
 * @param {object} project
 * @param {number} index
 * @param {boolean} locked
 */
export function setClothingLocked(project, index, locked) {
  const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
  if (!clothingNode) return project;
  const accessories = [...(clothingNode.data?.accessories || [])];
  if (!accessories[index]) return project;
  accessories[index] = { ...accessories[index], locked: Boolean(locked) };
  return updateNode(project, clothingNode.id, { data: { accessories } });
}

/**
 * Put an uploaded picture on a clothing card so the next run rigs that picture.
 * @param {object} project
 * @param {number} index
 * @param {{ imageUrl: string, imageFileId?: string|null }} image
 */
export function setClothingUploadedImage(project, index, image) {
  const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
  if (!clothingNode) return project;
  const accessories = clothingNode.data?.accessories || [];
  const acc = accessories[index];
  const imageUrl = typeof image?.imageUrl === 'string' ? image.imageUrl.trim() : '';
  if (!acc || !imageUrl) return project;
  const results = Array.isArray(clothingNode.data?.results)
    ? clothingNode.data.results.filter((r) => {
        const match =
          (r?.label === acc.label && r?.appearance_slot === acc.appearance_slot) ||
          (acc.object_name && r?.objectName && String(r.objectName).includes(acc.object_name));
        return !match;
      })
    : [];
  results.push({
    label: acc.label,
    appearance_slot: acc.appearance_slot,
    objectName: acc.object_name || null,
    imageUrl,
    imageFileId: image.imageFileId || null,
    imageSource: 'upload',
    meshUrl: null,
    meshJobId: null,
    traitUrl: null,
    jobId: null,
    equipped: false,
    error: null,
  });
  return updateNode(project, clothingNode.id, {
    status: 'ready',
    data: { accessories, results },
  });
}

function textToImageNode(project) {
  return project?.nodes?.find((n) => n.kind === 'text_to_image') || null;
}

/** A locked text-to-image card is left as it is on full run, continue, and re-run. */
export function studioImageCardIsLocked(project) {
  return Boolean(textToImageNode(project)?.data?.locked);
}

/** A locked clothed-preview card is left as it is on full run, continue, and re-run. */
export function studioGarbedCardIsLocked(project) {
  return Boolean(textToImageNode(project)?.data?.garbedLocked);
}

/**
 * @param {object} project
 * @param {boolean} locked
 */
export function setStudioImageLocked(project, locked) {
  const node = textToImageNode(project);
  if (!node) return project;
  return updateNode(project, node.id, { data: { locked: Boolean(locked) } });
}

/**
 * @param {object} project
 * @param {boolean} locked
 */
export function setStudioGarbedLocked(project, locked) {
  const node = textToImageNode(project);
  if (!node) return project;
  return updateNode(project, node.id, { data: { garbedLocked: Boolean(locked) } });
}

/**
 * Put an uploaded picture on the text-to-image card. The next run keeps it.
 * @param {object} project
 * @param {{ imageUrl: string }} image
 */
export function setStudioStageLocked(project, kind, locked) {
  const node = project?.nodes?.find((n) => n.kind === kind);
  if (!node) return project;
  return updateNode(project, node.id, { data: { locked: Boolean(locked) } });
}

/**
 * Put an uploaded unrigged mesh on the Image to 3D card.
 * @param {object} project
 * @param {{ meshUrl: string }} mesh
 */
export function setStudioMeshUploaded(project, mesh) {
  const node = project?.nodes?.find((n) => n.kind === 'image_to_3d');
  const meshUrl = typeof mesh?.meshUrl === 'string' ? mesh.meshUrl.trim() : '';
  if (!node || !meshUrl) return project;
  return updateNode(project, node.id, {
    status: 'completed',
    data: {
      meshUrl,
      meshSource: 'upload',
      jobId: null,
      taskId: null,
      statusMessage: null,
    },
  });
}

/**
 * Put an uploaded rigged mesh on the Auto Rig card.
 * @param {object} project
 * @param {{ meshUrl: string }} mesh
 */
export function setStudioRigUploaded(project, mesh) {
  const node = project?.nodes?.find((n) => n.kind === 'auto_rigging');
  const meshUrl = typeof mesh?.meshUrl === 'string' ? mesh.meshUrl.trim() : '';
  if (!node || !meshUrl) return project;
  return updateNode(project, node.id, {
    status: 'completed',
    data: {
      meshUrl,
      meshSource: 'upload',
      jobId: null,
      taskId: null,
      statusMessage: null,
    },
  });
}

export function setStudioImageUploaded(project, image) {
  const node = textToImageNode(project);
  const imageUrl = typeof image?.imageUrl === 'string' ? image.imageUrl.trim() : '';
  if (!node || !imageUrl) return project;
  return updateNode(project, node.id, {
    status: 'completed',
    data: {
      imageUrl,
      imageSource: 'upload',
      jobId: null,
      taskId: null,
      views: null,
    },
  });
}

/**
 * Put an uploaded picture on the fully clothed preview card.
 * @param {object} project
 * @param {{ imageUrl: string }} image
 */
export function setStudioGarbedUploaded(project, image) {
  const node = textToImageNode(project);
  const imageUrl = typeof image?.imageUrl === 'string' ? image.imageUrl.trim() : '';
  if (!node || !imageUrl) return project;
  return updateNode(project, node.id, {
    data: {
      garbedImageUrl: imageUrl,
      garbedImageSource: 'upload',
      garbedJobId: null,
      garbedTaskId: null,
      garbedStatusMessage: 'Uploaded clothed preview',
    },
  });
}

export function getHeadJobId(project) {
  return project?.data?.headJobId || '';
}

export function setHeadJobId(project, headJobId) {
  const id = typeof headJobId === 'string' ? headJobId.trim() : '';
  const avatarSessionId =
    id ? `avatar_${id}` : project?.data?.avatarSessionId || newId('avatar');
  return {
    ...project,
    data: {
      ...(project.data || {}),
      headJobId: id,
      avatarSessionId,
    },
  };
}

export function getHeadSplatUrl(project) {
  return project?.data?.headSplatUrl || '';
}

export function setHeadSplatUrl(project, headSplatUrl) {
  const url = typeof headSplatUrl === 'string' ? headSplatUrl.trim() : '';
  return {
    ...project,
    data: {
      ...(project.data || {}),
      headSplatUrl: url,
    },
  };
}

export function getFaceSelfieName(project) {
  return project?.data?.faceSelfieName || '';
}

/** Persist selfie filename only (File blob lives in StudioPage state). */
export function setFaceSelfieMeta(project, fileOrNull) {
  const name =
    fileOrNull && typeof fileOrNull.name === 'string' ? fileOrNull.name : '';
  return {
    ...project,
    data: {
      ...(project.data || {}),
      faceSelfieName: name,
      queueArc2AvatarHead: Boolean(name),
    },
  };
}

export function getAvatarSessionId(project) {
  return project?.data?.avatarSessionId || '';
}

export function setClothingAccessorySlot(project, index, appearanceSlot) {
  const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
  if (!clothingNode) return project;
  const accessories = [...(clothingNode.data?.accessories || [])];
  if (!accessories[index]) return project;
  const slot =
    String(appearanceSlot || '').trim() || accessories[index].appearance_slot;
  const nextAcc = {
    ...accessories[index],
    appearance_slot: slot,
  };
  // Re-resolve cut defaults when slot changes.
  const cutInfo = resolveGarmentCut({
    label: nextAcc.label,
    appearance_slot: slot,
    cut: nextAcc.cut,
  });
  nextAcc.cut = cutInfo.cut;
  nextAcc.cut_locked = cutInfo.locked;
  nextAcc.cut_kind = cutInfo.kind;
  accessories[index] = nextAcc;
  // Mirror slot override into clothing text is optional; keep structured list authoritative.
  return updateNode(project, clothingNode.id, { data: { accessories } });
}

/**
 * Set exclusive garment cut (Legs length or Chest sleeve) for one accessory.
 * @param {object} project
 * @param {number} index
 * @param {'long'|'short'|string} cut
 */
export function setClothingAccessoryCut(project, index, cut) {
  const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
  if (!clothingNode) return project;
  const accessories = [...(clothingNode.data?.accessories || [])];
  if (!accessories[index]) return project;
  const normalized = normalizeGarmentCutToken(cut);
  if (!normalized) return project;
  const cutInfo = resolveGarmentCut({
    label: accessories[index].label,
    appearance_slot: accessories[index].appearance_slot,
    cut: normalized,
  });
  accessories[index] = {
    ...accessories[index],
    cut: normalized,
    cut_locked: false,
    cut_kind: cutInfo.kind,
  };
  return updateNode(project, clothingNode.id, { data: { accessories } });
}

/**
 * Stage kinds cleared when starting a job at/after this entry point.
 * Full/new image runs clear everything. Auto-rig must keep image + mesh cards
 * (and meshUrl) so skipKinds re-runs still have an input.
 */
const CLEAR_STAGE_CARDS_FROM = {
  text_to_image: new Set([
    'text_to_image',
    'image_edit',
    'image_to_3d',
    'auto_rigging',
    'export_asset',
    'appearance_clothing',
  ]),
  image_to_3d: new Set([
    'image_to_3d',
    'auto_rigging',
    'export_asset',
    'appearance_clothing',
  ]),
  auto_rigging: new Set(['auto_rigging', 'export_asset']),
};

/**
 * Wipe produced Studio stage cards when the user starts a pipeline job.
 * Keeps prompt / clothing accessory lines / Mage edit prompts.
 * Single-garment Re-run must NOT call this — use clearClothingGarmentResult.
 *
 * @param {object} project
 * @param {{ fromKind?: 'text_to_image'|'image_to_3d'|'auto_rigging' }} [opts]
 *   Scope which cards to clear. Default `text_to_image` = full wipe (new job).
 *   Pass `auto_rigging` for Auto-rig re-run so image/mesh cards stay.
 * @returns {object}
 */
export function clearStudioStageCardsForNewRun(project, opts = {}) {
  if (!project?.nodes) return project;
  const fromKind = opts.fromKind || 'text_to_image';
  const clearKinds =
    CLEAR_STAGE_CARDS_FROM[fromKind] || CLEAR_STAGE_CARDS_FROM.text_to_image;
  let next = project;
  for (const node of project.nodes) {
    if (node.kind === 'text_prompt') continue;
    if (!clearKinds.has(node.kind)) continue;
    if (node.kind === 'appearance_clothing') {
      const accessories = Array.isArray(node.data?.accessories)
        ? node.data.accessories
        : [];
      const priorResults = Array.isArray(node.data?.results) ? node.data.results : [];
      const keptResults = priorResults.flatMap((r) => {
        const acc = accessories.find(
          (a) =>
            (r?.label === a?.label && r?.appearance_slot === a?.appearance_slot) ||
            (a?.object_name && r?.objectName && String(r.objectName).includes(a.object_name)),
        );
        if (!acc) return [];
        if (clothingAccessoryIsLocked(acc)) return [r];
        if (r?.imageSource === 'upload' && r?.imageUrl) {
          return [{
            ...r,
            meshUrl: null,
            meshJobId: null,
            traitUrl: null,
            jobId: null,
            equipped: false,
            error: null,
          }];
        }
        return [];
      });
      next = updateNode(next, node.id, {
        status: accessories.length ? 'ready' : 'idle',
        data: {
          accessories,
          results: keptResults,
          combinedOutfit: null,
          jobId: null,
          taskId: null,
          startedAt: null,
          completedAt: null,
          statusMessage: null,
          error: null,
        },
      });
      continue;
    }
    if (node.kind === 'text_to_image' || node.kind === 'image_edit') {
      const keepImage =
        node.kind === 'text_to_image' &&
        Boolean(node.data?.imageUrl) &&
        (node.data?.locked || node.data?.imageSource === 'upload');
      const keepGarbed =
        node.kind === 'text_to_image' &&
        Boolean(node.data?.garbedImageUrl) &&
        (node.data?.garbedLocked || node.data?.garbedImageSource === 'upload');
      next = updateNode(next, node.id, {
        status: keepImage ? 'completed' : 'idle',
        data: {
          imageUrl: keepImage ? node.data.imageUrl : null,
          imageSource: keepImage ? node.data.imageSource || null : null,
          locked: Boolean(node.data?.locked),
          views: keepImage ? node.data.views || null : null,
          jobId: keepImage ? node.data.jobId || null : null,
          taskId: keepImage ? node.data.taskId || null : null,
          garbedImageUrl: keepGarbed ? node.data.garbedImageUrl : null,
          garbedImageSource: keepGarbed ? node.data.garbedImageSource || null : null,
          garbedLocked: Boolean(node.data?.garbedLocked),
          garbedJobId: keepGarbed ? node.data.garbedJobId || null : null,
          garbedTaskId: keepGarbed ? node.data.garbedTaskId || null : null,
          garbedStatusMessage: keepGarbed ? node.data.garbedStatusMessage || null : null,
          garbedStartedAt: null,
          garbedCompletedAt: keepGarbed ? node.data.garbedCompletedAt || null : null,
          startedAt: null,
          completedAt: null,
          statusMessage: null,
          error: null,
        },
      });
      continue;
    }
    if (
      node.kind === 'image_to_3d' ||
      node.kind === 'auto_rigging' ||
      node.kind === 'export_asset'
    ) {
      next = updateNode(next, node.id, {
        status: 'idle',
        data: {
          meshUrl: null,
          clothingResults: null,
          combinedOutfit: null,
          combinedOutfitUrl: null,
          combinedOutfitError: null,
          inputMeshUrl: null,
          inputMeshJobId: null,
          jobId: null,
          taskId: null,
          startedAt: null,
          completedAt: null,
          statusMessage: null,
          error: null,
        },
      });
    }
  }
  return next;
}

/**
 * Clear artifacts for one clothing accessory so the next clothing fan-out
 * regenerates it (Krea → TRELLIS → appearance_component).
 * @param {object} project
 * @param {number} accessoryIndex
 * @param {{ keepImage?: boolean }} [opts]
 */
export function clearClothingGarmentResult(project, accessoryIndex, opts = {}) {
  const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
  if (!clothingNode) return project;
  const accessories = clothingNode.data?.accessories || [];
  const acc = accessories[accessoryIndex];
  if (!acc) return project;
  const keepImage = Boolean(opts.keepImage);
  const results = Array.isArray(clothingNode.data?.results)
    ? clothingNode.data.results.map((r) => {
        const match =
          (r?.label === acc.label && r?.appearance_slot === acc.appearance_slot) ||
          (acc.object_name && r?.objectName && String(r.objectName).includes(acc.object_name));
        if (!match) return r;
        return {
          ...r,
          imageUrl: keepImage ? r.imageUrl : null,
          imageJobId: keepImage ? r.imageJobId : null,
          imageSource: keepImage ? r.imageSource : null,
          meshUrl: null,
          meshJobId: null,
          traitUrl: null,
          jobId: null,
          equipped: false,
          equipSlot: null,
          statusMessage: 'Queued for re-run',
        };
      })
    : [];
  return updateNode(project, clothingNode.id, {
    status: 'ready',
    data: {
      accessories,
      results,
      statusMessage: `Re-run queued: ${acc.label}`,
    },
  });
}

/**
 * Accessory index for a clothing result row (label + slot).
 * @param {object} project
 * @param {{ label?: string, appearance_slot?: string, objectName?: string }} item
 * @returns {number}
 */
export function findClothingAccessoryIndex(project, item) {
  const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
  const accessories = clothingNode?.data?.accessories || [];
  if (!item || !accessories.length) return -1;
  const byLabelSlot = accessories.findIndex(
    (a) =>
      a.label === item.label &&
      a.appearance_slot === (item.appearance_slot || item.equipSlot),
  );
  if (byLabelSlot >= 0) return byLabelSlot;
  if (item.objectName) {
    const byName = accessories.findIndex(
      (a) => a.object_name && String(item.objectName).includes(a.object_name),
    );
    if (byName >= 0) return byName;
  }
  if (!item.label && item.appearance_slot) {
    const slotHits = accessories
      .map((a, index) => ({ a, index }))
      .filter((row) => row.a.appearance_slot === item.appearance_slot);
    if (slotHits.length === 1) return slotHits[0].index;
  }
  return -1;
}

/** Clothing-card title: the accessory line from the clothing prompt. */
export function clothingCardPromptName(accessory, result) {
  const name = String(
    accessory?.label || result?.label || result?.clothing_label || '',
  ).trim();
  if (!name || /^garment\s*\d+$/i.test(name)) return '';
  return name;
}

export function getTextToImagePromptOptions(project) {
  const imageNode = project.nodes.find((n) => n.kind === 'text_to_image');
  const template = getStudioTemplate(project.templateId);
  return normalizeTextToImagePromptOptions(
    imageNode?.data?.promptOptions || template.promptOptions,
  );
}

export function setTextToImagePromptOptions(project, options) {
  const imageNode = project.nodes.find((n) => n.kind === 'text_to_image');
  if (!imageNode) return project;
  return updateNode(project, imageNode.id, {
    data: {
      promptOptions: normalizeTextToImagePromptOptions(options),
    },
  });
}

/**
 * Soft-heal orphaned `running` after refresh / hung poll.
 *
 * IMPORTANT: `createAndStartTask` only writes `jobId` onto the Studio node when the
 * API poll finishes — so mid-job refresh usually has `startedAt` + `statusMessage`
 * but no `jobId` yet. Never clear those, and never auto-complete just because a
 * previous artifact URL is still on the node (re-runs).
 *
 * @param {object} project
 */
export function recoverInterruptedStudioNodes(project) {
  if (!project?.nodes) return project;
  let changed = false;
  const nodes = project.nodes.map((n) => {
    if (n.status !== 'running') return n;

    const hasJobLink =
      Boolean(n.data?.jobId) ||
      Boolean(n.data?.garbedJobId) ||
      (Array.isArray(n.data?.results) && n.data.results.some((r) => r?.jobId));
    const openClock = Boolean(n.data?.startedAt) && !n.data?.completedAt;
    const hasStatusMsg = Boolean(String(n.data?.statusMessage || '').trim());

    // Mid-poll hard refresh — keep Running + progress bar.
    if (hasJobLink || openClock || hasStatusMsg) {
      return n;
    }

    changed = true;
    if (n.kind === 'text_prompt') {
      return { ...n, status: n.data?.prompt?.trim() ? 'ready' : 'idle' };
    }
    if (nodeHasStudioArtifact(n)) {
      const completedAt = n.data?.completedAt || new Date().toISOString();
      return {
        ...n,
        status: 'completed',
        data: {
          ...n.data,
          startedAt: n.data?.startedAt || completedAt,
          completedAt,
        },
      };
    }
    return { ...n, status: 'idle' };
  });
  return changed ? { ...project, nodes } : project;
}

function taskInFlight(task) {
  if (!task) return false;
  const status = String(task.status || '').toLowerCase();
  const resultStatus = String(task.result?.status || '').toLowerCase();
  const inflight = new Set([
    'pending',
    'queued',
    'running',
    'processing',
    'submitted',
    'in_progress',
    'in-progress',
  ]);
  return inflight.has(status) || inflight.has(resultStatus);
}

/**
 * After heal hydrate, re-attach Running UI for API jobs still in flight
 * (covers localStorage that was cleared by older recover logic).
 * @param {object} project
 * @param {object[]} [tasks]
 */
export function restoreInFlightStudioNodes(project, tasks = []) {
  if (!project?.nodes || !Array.isArray(tasks) || !tasks.length) return project;
  let next = project;
  for (const node of project.nodes) {
    if (node.status === 'running') continue;
    const jobId =
      node.data?.jobId ||
      jobIdFromArtifactUrl(node.data?.imageUrl || node.data?.meshUrl);
    if (!jobId) continue;
    const task = findTaskByJobId(tasks, jobId);
    if (!taskInFlight(task)) continue;
    next = updateNode(next, node.id, {
      status: 'running',
      data: {
        jobId,
        completedAt: null,
        statusMessage:
          node.data?.statusMessage ||
          task.statusMessage ||
          `Job ${jobId} still running…`,
        ...timingFieldsFromTask(task, {
          startedAt: node.data?.startedAt,
          completedAt: null,
        }),
      },
    });
  }
  return next;
}

/** Grace for createAndStartTask before jobId is stamped / Task Manager sync. */
export const STUDIO_MID_POLL_GRACE_MS = 3 * 60 * 1000;

function collectStudioNodeJobIds(node) {
  if (!node?.data) return [];
  /** @type {string[]} */
  const ids = [];
  for (const key of ['jobId', 'garbedJobId', 'imageJobId', 'meshJobId']) {
    const v = node.data[key];
    if (v) ids.push(String(v));
  }
  if (Array.isArray(node.data.results)) {
    for (const r of node.data.results) {
      if (!r) continue;
      for (const key of ['jobId', 'imageJobId', 'meshJobId']) {
        const v = r[key];
        if (v) ids.push(String(v));
      }
    }
  }
  return [...new Set(ids)];
}

function taskLooksFailed(task) {
  if (!task) return false;
  const status = String(task.status || task.result?.status || '').toLowerCase();
  return (
    status === 'failed' ||
    status === 'error' ||
    status === 'cancelled' ||
    status === 'canceled'
  );
}

function startedAtAgeMs(startedAt, now = Date.now()) {
  if (!startedAt) return Number.POSITIVE_INFINITY;
  const t = Date.parse(String(startedAt));
  if (!Number.isFinite(t)) return Number.POSITIVE_INFINITY;
  return Math.max(0, now - t);
}

/**
 * Drop persisted `running` / clothing open clocks when no Task Manager job is
 * still in flight. Progress bar must not stay animated with an empty API queue.
 *
 * @param {object} project
 * @param {object[]} [tasks]
 * @param {{ now?: number, graceMs?: number }} [opts]
 */
export function clearStaleStudioInFlightNodes(project, tasks = [], opts = {}) {
  if (!project?.nodes) return project;
  const taskList = Array.isArray(tasks) ? tasks : [];
  const now = opts.now ?? Date.now();
  const graceMs = opts.graceMs ?? STUDIO_MID_POLL_GRACE_MS;
  let changed = false;

  const settleNode = (node, { failed }) => {
    changed = true;
    if (failed) {
      return {
        ...node,
        status: 'failed',
        data: {
          ...node.data,
          completedAt: node.data?.completedAt || new Date(now).toISOString(),
          statusMessage:
            String(node.data?.statusMessage || '').trim() ||
            'Job is no longer running',
        },
      };
    }
    if (nodeHasStudioArtifact(node)) {
      return {
        ...node,
        status: 'completed',
        data: {
          ...node.data,
          completedAt: node.data?.completedAt || new Date(now).toISOString(),
        },
      };
    }
    return {
      ...node,
      status: node.kind === 'text_prompt' && node.data?.prompt?.trim() ? 'ready' : 'idle',
      data: {
        ...node.data,
        completedAt: node.data?.completedAt || new Date(now).toISOString(),
        statusMessage: null,
      },
    };
  };

  const nodes = project.nodes.map((n) => {
    let node = n;
    if (n.kind === 'appearance_clothing' && Array.isArray(n.data?.results)) {
      let resultsChanged = false;
      const results = n.data.results.map((r) => {
        if (!r) return r;
        const open =
          String(r.status || '').toLowerCase() === 'running' ||
          (Boolean(r.startedAt) &&
            !r.completedAt &&
            Boolean(r.jobId || r.imageJobId || r.meshJobId));
        if (!open) return r;
        const ids = [r.jobId, r.imageJobId, r.meshJobId].filter(Boolean).map(String);
        const live = ids.some((id) => taskInFlight(findTaskByJobId(taskList, id)));
        if (live) return r;
        const age = startedAtAgeMs(r.startedAt, now);
        if (ids.length === 0 && age < graceMs) return r;
        if (ids.length > 0) {
          const found = ids.map((id) => findTaskByJobId(taskList, id)).filter(Boolean);
          if (!found.length && age < graceMs) return r;
        }
        resultsChanged = true;
        const failed = ids.some((id) => taskLooksFailed(findTaskByJobId(taskList, id)));
        return {
          ...r,
          status: failed
            ? 'failed'
            : r.traitUrl || r.meshUrl || r.imageUrl
              ? 'completed'
              : 'idle',
          completedAt: r.completedAt || new Date(now).toISOString(),
        };
      });
      if (resultsChanged) {
        changed = true;
        node = { ...n, data: { ...n.data, results } };
      }
    }

    if (node.status !== 'running') return node;

    const jobIds = collectStudioNodeJobIds(node);
    if (jobIds.some((id) => taskInFlight(findTaskByJobId(taskList, id)))) {
      return node;
    }

    const age = startedAtAgeMs(node.data?.startedAt, now);
    if (jobIds.length === 0) {
      // Mid-poll: keep briefly; otherwise this is a zombie banner.
      if (age < graceMs) return node;
      return settleNode(node, { failed: false });
    }

    const found = jobIds.map((id) => findTaskByJobId(taskList, id)).filter(Boolean);
    if (!found.length && age < graceMs) {
      // Job just queued; Task Manager not synced yet.
      return node;
    }

    const failed = found.some((t) => taskLooksFailed(t));
    return settleNode(node, { failed });
  });

  return changed ? { ...project, nodes } : project;
}

/**
 * True when Clothing Studio should show the page progress banner after refresh
 * (nodes persist `running`; React `runningById` does not).
 * @param {object} [project]
 */
export function studioProjectHasInFlightWork(project) {
  if (!project?.nodes?.length) return false;
  if (studioClothedPreviewOwed(project)) return true;
  return project.nodes.some((n) => {
    if (n.status === 'running') return true;
    if (n.kind !== 'appearance_clothing' || !Array.isArray(n.data?.results)) {
      return false;
    }
    return n.data.results.some((r) => {
      if (!r || r.traitUrl || r.meshUrl) return false;
      if (String(r.status || '').toLowerCase() === 'running') return true;
      return Boolean(r.startedAt) && !r.completedAt && Boolean(r.jobId || r.imageJobId || r.meshJobId);
    });
  });
}

/**
 * Body image is done and the fully clothed preview has not finished.
 * The preview is a second image job, so the image node is already `completed`
 * while that job is still running.
 * @param {object} [project]
 */
export function studioClothedPreviewOwed(project) {
  const template = getStudioTemplate(project?.templateId);
  if (!template?.includeClothing) return false;
  const image = project?.nodes?.find((n) => n.kind === 'text_to_image');
  if (!image || image.status !== 'completed' || !image.data?.imageUrl) return false;
  if (image.data.garbedImageUrl) return false;
  const msg = String(image.data.garbedStatusMessage || '');
  if (/failed|skipped/i.test(msg)) return false;
  if (image.data.garbedCompletedAt) return false;
  const opts = image.data.promptOptions || {};
  if (opts.headless_body === false) return false;
  if (!opts.headless_body && project.templateId !== 'krea_composable_avatar_body') return false;
  return true;
}

/**
 * The clothed preview already has a job that may still finish: it is queued
 * or running on the API, or it was submitted in the last 30 minutes and the
 * task list has not caught up. A restart must not submit a second one.
 * @param {object} project
 * @param {object[]} [tasks]
 * @param {{ now?: number }} [opts]
 */
export function studioClothedPreviewJobPending(project, tasks = [], opts = {}) {
  const image = project?.nodes?.find((n) => n.kind === 'text_to_image');
  const jobId = image?.data?.garbedJobId;
  if (!jobId) return false;
  const t = findTaskByJobId(Array.isArray(tasks) ? tasks : [], jobId);
  if (t) return taskInFlight(t);
  const started = Date.parse(image.data.garbedStartedAt || '');
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  return Number.isFinite(started) && now - started < 30 * 60 * 1000;
}

/**
 * Status copy for the sticky Studio banner when React statusById was wiped by refresh.
 * @param {object} [project]
 * @returns {string}
 */
export function getStudioInFlightStatusMessage(project) {
  if (!project?.nodes?.length) return 'Pipeline in progress…';
  const runningNode = project.nodes.find((n) => n.status === 'running');
  if (runningNode) {
    const msg = String(runningNode.data?.statusMessage || '').trim();
    if (msg) return msg;
    return `${runningNode.label || runningNode.kind} in progress…`;
  }
  if (studioClothedPreviewOwed(project)) {
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    return (
      String(image?.data?.garbedStatusMessage || '').trim() ||
      'Generating fully clothed preview image…'
    );
  }
  const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
  if (clothing && studioProjectHasInFlightWork(project)) {
    return clothing.data?.statusMessage || 'Clothing generation in progress…';
  }
  return 'Pipeline in progress…';
}

/**
 * Sticky Clothing Studio banner: prefer the real in-flight node over a stale
 * React statusById left over from Image→3D polling.
 * @param {object} [project]
 * @param {string} [liveStatus]
 * @returns {string}
 */
export function getStudioStickyBannerMessage(project, liveStatus) {
  if (studioProjectHasInFlightWork(project)) {
    return getStudioInFlightStatusMessage(project);
  }
  return String(liveStatus || '').trim();
}

/**
 * Status line restored after a hard refresh. React status state is empty then;
 * the saved project still knows whether the last job is running, failed, or done.
 * @param {object} [project]
 * @returns {string}
 */
export function getStudioRefreshBannerMessage(project) {
  if (!project?.nodes?.length) return '';
  if (studioProjectHasInFlightWork(project)) {
    return getStudioInFlightStatusMessage(project);
  }
  const failed = project.nodes.find((n) => n.status === 'failed');
  if (failed) {
    return String(failed.data?.statusMessage || '').trim() || 'Pipeline failed';
  }
  const image = project.nodes.find((n) => n.kind === 'text_to_image');
  const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
  const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
  const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
  if (clothing?.status === 'completed' && Array.isArray(clothing.data?.results) && clothing.data.results.some((r) => r?.traitUrl || r?.meshUrl || r?.imageUrl)) {
    return 'Body wrap + clothing complete';
  }
  if (rig?.status === 'completed' && rig.data?.meshUrl) {
    return 'Auto-rig ready — bound completed Task Manager job to this chain';
  }
  if (mesh?.status === 'completed' && mesh.data?.meshUrl) {
    return 'Mesh ready — review, then Auto-rig mesh (or Run full pipeline)';
  }
  if (image?.status === 'completed' && image.data?.imageUrl) {
    return 'Image ready — review preview, then Generate mesh';
  }
  return '';
}

/** Live clock for the left side of the Job running label. */
export function studioStatusClock(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', {
    hour12: true,
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

function studioShortJobId(jobId) {
  const id = String(jobId || '').trim();
  return id ? id.slice(0, 8) : '';
}

function studioProgressRow(stage, status, jobId, startedAt) {
  const stageText = String(stage || 'Job').padEnd(12, ' ');
  const statusText = String(status || '').padEnd(12, ' ');
  const id = studioShortJobId(jobId).padEnd(8, ' ');
  const started = studioStatusClock(startedAt);
  return `${stageText} ${statusText} ${id}  ${started}`.trimEnd();
}

/**
 * Terminal-style progress board for the Clothing Studio status bar.
 * One line per job: stage, status, job, start time. The live clock is separate.
 * @param {object} [project]
 * @param {Date|string|number} [now]
 * @returns {string}
 */
export function studioStatusProgressBoard(project, now = new Date()) {
  if (!project?.nodes?.length) return '';
  const lines = [];
  for (const node of project.nodes) {
    const data = node?.data || {};
    if (node.kind === 'text_to_image') {
      if (data.jobId || (data.statusMessage && node.status === 'running')) {
        lines.push(studioProgressRow('Body image', node.status, data.jobId, data.startedAt));
      }
      if (data.garbedJobId || data.garbedImageUrl) {
        lines.push(
          studioProgressRow(
            'Clothed preview',
            data.garbedImageUrl ? 'completed' : 'processing',
            data.garbedJobId,
            data.garbedStartedAt,
          ),
        );
      }
    } else if (node.kind === 'image_to_3d') {
      if (data.jobId || node.status === 'running' || node.status === 'failed') {
        lines.push(studioProgressRow('Mesh', node.status, data.jobId, data.startedAt));
        if (node.status === 'failed' && data.statusMessage) {
          lines.push(`  FAILED ${studioShortJobId(data.jobId)} ${data.statusMessage}`);
        }
      }
    } else if (node.kind === 'auto_rigging') {
      if (data.jobId || node.status === 'running' || node.status === 'failed') {
        lines.push(studioProgressRow('Body wrap', node.status, data.jobId, data.startedAt));
        if (node.status === 'failed' && data.statusMessage) {
          lines.push(`  FAILED ${studioShortJobId(data.jobId)} ${data.statusMessage}`);
        }
      }
    } else if (node.kind === 'appearance_clothing') {
      const results = Array.isArray(data.results) ? data.results : [];
      if (!results.length && (node.status === 'running' || node.status === 'failed')) {
        lines.push(studioProgressRow('Clothing', node.status, data.jobId, data.startedAt));
      }
      results.forEach((result, index) => {
        const jobId = result?.jobId || result?.meshJobId || result?.imageJobId;
        if (!jobId && !result?.traitUrl && !result?.meshUrl) return;
        const stage = result?.label || result?.appearance_slot || `Clothing ${index + 1}`;
        lines.push(
          studioProgressRow(stage, result?.status || node.status || 'completed', jobId, result?.startedAt),
        );
      });
    }
  }
  if (!lines.length) return '';
  return lines.join('\n');
}

export function studioBannerByWorkspace(store) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const ws of store?.workspaces || []) {
    const msg = getStudioRefreshBannerMessage(ws?.project);
    if (msg && ws?.id) out[ws.id] = msg;
  }
  return out;
}

function taskTerminalSuccess(task) {
  if (!task) return false;
  const status = String(task.status || '').toLowerCase();
  const resultStatus = String(task.result?.status || '').toLowerCase();
  return (
    ['completed', 'success', 'done', 'succeeded'].includes(status) ||
    ['completed', 'success', 'done', 'succeeded'].includes(resultStatus)
  );
}

function taskJobId(task) {
  return task?.job_id || task?.result?.job_id || null;
}

function sortTasksNewestFirst(tasks) {
  return [...tasks].sort((a, b) => {
    const ta = Date.parse(a.completedAt || a.updatedAt || a.createdAt || 0) || 0;
    const tb = Date.parse(b.completedAt || b.updatedAt || b.createdAt || 0) || 0;
    return tb - ta;
  });
}

function pickCompletedTask(tasks, { types = [], features = [], jobId = null, allowNewestFallback = false } = {}) {
  const typeSet = new Set(types);
  const featureSet = new Set(features);
  const candidates = tasks.filter((t) => {
    if (!taskTerminalSuccess(t)) return false;
    const typeOk = typeSet.has(t.type);
    const featureOk = featureSet.has(t.result?.feature) || featureSet.has(t.feature);
    return typeOk || featureOk;
  });
  if (!candidates.length) return null;
  const sorted = sortTasksNewestFirst(candidates);
  if (jobId) {
    return sorted.find((t) => taskJobId(t) === jobId) || null;
  }
  // Never grab an unrelated historical job unless explicitly allowed.
  if (!allowNewestFallback) return null;
  return sorted[0];
}

function taskObjectName(task) {
  return String(
    task?.options?.object_name ||
      task?.object_name ||
      task?.name ||
      task?.metadata?.object_name ||
      task?.result?.object_name ||
      '',
  ).trim();
}

/** Compare Studio project names and Task Manager object_names (spaces vs underscores). */
export function studioObjectNamesMatch(a, b) {
  const ka = String(slugifyObjectName(String(a || '').trim(), '') || '').toLowerCase();
  const kb = String(slugifyObjectName(String(b || '').trim(), '') || '').toLowerCase();
  if (!ka || !kb) return false;
  return ka === kb;
}

export function getStudioWorkspaceId(project) {
  return (
    project?.data?.studioWorkspaceId ||
    project?.data?.workspaceId ||
    null
  );
}

export function bindProjectToWorkspace(project, workspaceId) {
  if (!project || !workspaceId) return project;
  if (getStudioWorkspaceId(project) === workspaceId) return project;
  return {
    ...project,
    data: {
      ...(project.data || {}),
      studioWorkspaceId: workspaceId,
    },
  };
}

/** Options stamped onto every Studio Task Manager job for multi-workspace heal + wipe. */
export function studioTaskScopeOptions(project) {
  const workspaceId = getStudioWorkspaceId(project);
  const out = {
    job_origin: 'studio',
    studio_template_id: project?.templateId || null,
  };
  if (workspaceId) out.studio_workspace_id = workspaceId;
  if (project?.id) out.studio_project_id = project.id;
  return out;
}

function taskStudioWorkspaceId(task) {
  return (
    task?.options?.studio_workspace_id ||
    task?.studio_workspace_id ||
    task?.result?.studio_workspace_id ||
    null
  );
}

/**
 * Pick a completed task that belongs to this workspace chain.
 * Priority: exact node jobId → workspace-tagged + object_name →
 * untagged Task Manager job with matching object_name (not owned by another workspace).
 */
/**
 * Whether a completed Task Manager auto-rig job matches the Studio body rig mode.
 * Body+Cloth expects UniRig `template_wrap` — never bind SkinTokens / full auto_rig.
 * @param {object} [task]
 * @param {string} [expectedRigMode]
 */
export function taskMatchesExpectedBodyRig(task, expectedRigMode) {
  if (!task || !expectedRigMode) return true;
  const nestedResult =
    task?.result?.result && typeof task.result.result === 'object'
      ? task.result.result
      : null;
  const mode = String(
    task?.options?.rig_mode ||
      task?.options?.model_parameters?.rig_mode ||
      task?.result?.inputs?.rig_mode ||
      task?.result?.rig_mode ||
      task?.result?.rig_info?.rig_mode ||
      task?.result?.generation_info?.rig_mode ||
      nestedResult?.rig_info?.rig_mode ||
      nestedResult?.generation_info?.rig_mode ||
      '',
  ).trim();
  const feature = String(task?.result?.feature || task?.feature || '').trim();
  const model = String(
    task?.options?.model_preference ||
      task?.result?.generation_info?.model ||
      nestedResult?.generation_info?.model ||
      task?.result?.model_preference ||
      '',
  ).trim();

  if (
    expectedRigMode === AUTO_RIG_MODES.TEMPLATE_WRAP ||
    expectedRigMode === AUTO_RIG_MODES.TEMPLATE
  ) {
    if (mode === expectedRigMode) return true;
    if (feature === expectedRigMode) return true;
    // Older UniRig wrap jobs may only stamp feature/model.
    if (
      expectedRigMode === AUTO_RIG_MODES.TEMPLATE_WRAP &&
      (feature === 'template_wrap' || mode === AUTO_RIG_MODES.TEMPLATE_WRAP)
    ) {
      return true;
    }
    if (
      expectedRigMode === AUTO_RIG_MODES.TEMPLATE &&
      (feature === 'template' || mode === AUTO_RIG_MODES.TEMPLATE)
    ) {
      return true;
    }
    if (model === TEMPLATE_RIG_MODEL_ID && (mode === expectedRigMode || feature === expectedRigMode)) {
      return true;
    }
    return false;
  }

  if (expectedRigMode === AUTO_RIG_MODES.APPEARANCE_COMPONENT) {
    return (
      mode === AUTO_RIG_MODES.APPEARANCE_COMPONENT ||
      feature === AUTO_RIG_MODES.APPEARANCE_COMPONENT ||
      model === 'appearance_component_auto_rig'
    );
  }

  // skeleton / skin / full — reject template / appearance-only jobs
  if (
    mode === AUTO_RIG_MODES.TEMPLATE_WRAP ||
    mode === AUTO_RIG_MODES.TEMPLATE ||
    mode === AUTO_RIG_MODES.APPEARANCE_COMPONENT ||
    feature === 'template_wrap' ||
    feature === 'template' ||
    feature === AUTO_RIG_MODES.APPEARANCE_COMPONENT
  ) {
    return false;
  }
  return true;
}

export function pickWorkspaceScopedTask(
  tasks,
  {
    types = [],
    features = [],
    jobId = null,
    workspaceId = null,
    objectName = '',
    expectedRigMode = null,
  } = {},
) {
  const modeFilter = (t) => taskMatchesExpectedBodyRig(t, expectedRigMode);
  if (jobId) {
    const hit = pickCompletedTask(tasks, { types, features, jobId });
    return hit && modeFilter(hit) ? hit : null;
  }
  const list = tasks || [];
  if (workspaceId) {
    const scoped = list.filter((t) => taskStudioWorkspaceId(t) === workspaceId);
    const byName = pickTaskByObjectName(scoped, {
      types,
      features,
      objectName,
      expectedRigMode,
    });
    if (byName) return byName;
  }
  // Task Manager / legacy Studio jobs often lack studio_workspace_id.
  const compatible = list.filter((t) => {
    const tw = taskStudioWorkspaceId(t);
    return !tw || (workspaceId && tw === workspaceId);
  });
  return pickTaskByObjectName(compatible, {
    types,
    features,
    objectName,
    expectedRigMode,
  });
}

function pickTaskByObjectName(
  tasks,
  { types = [], features = [], objectName = '', expectedRigMode = null } = {},
) {
  const want = String(objectName || '').trim();
  if (!want) return null;
  const typeSet = new Set(types);
  const featureSet = new Set(features);
  const matches = sortTasksNewestFirst(
    tasks.filter((t) => {
      if (!taskTerminalSuccess(t)) return false;
      const typeOk = typeSet.has(t.type);
      const featureOk = featureSet.has(t.result?.feature) || featureSet.has(t.feature);
      if (!typeOk && !featureOk) return false;
      if (!taskMatchesExpectedBodyRig(t, expectedRigMode)) return false;
      return studioObjectNamesMatch(taskObjectName(t), want);
    }),
  );
  return matches[0] || null;
}

function meshUrlFromTask(task) {
  if (!task || !taskTerminalSuccess(task)) return null;
  const result = task.result || task;
  return (
    result.mesh_url ||
    result.modelUrl ||
    result.downloadUrl ||
    result.model_url ||
    (taskJobId(task) ? `/api/v1/system/jobs/${taskJobId(task)}/download` : null)
  );
}

export function jobIdFromArtifactUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const match = url.match(/\/jobs\/([^/?#]+)/i);
  return match ? match[1] : null;
}

function findTaskByJobId(tasks, jobId) {
  if (!jobId || !Array.isArray(tasks)) return null;
  return tasks.find((t) => taskJobId(t) === jobId) || null;
}

function isoFromUnknown(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

/** Prefer existing node stamps, then Task Manager job clocks. */
function timingFieldsFromTask(task, existing = {}) {
  const prev = existing && typeof existing === 'object' ? existing : {};
  const started =
    isoFromUnknown(prev.startedAt) ||
    isoFromUnknown(task?.startedAt) ||
    isoFromUnknown(task?.started_at) ||
    isoFromUnknown(task?.createdAt) ||
    isoFromUnknown(task?.created_at);
  const completed =
    isoFromUnknown(prev.completedAt) ||
    isoFromUnknown(task?.completedAt) ||
    isoFromUnknown(task?.completed_at);
  const out = {};
  if (started) out.startedAt = started;
  if (completed) out.completedAt = completed;
  return out;
}

function fillStudioTimestampsFromTasks(project, tasks = []) {
  if (!project?.nodes || !Array.isArray(tasks) || !tasks.length) return project;
  let next = project;
  for (const node of next.nodes) {
    const jobId =
      node.data?.jobId ||
      jobIdFromArtifactUrl(node.data?.imageUrl || node.data?.meshUrl);
    if (!jobId) continue;
    const task = findTaskByJobId(tasks, jobId);
    if (!task) continue;
    const fields = timingFieldsFromTask(task, {});
    if (!fields.startedAt && !fields.completedAt) continue;
    next = updateNode(next, node.id, {
      data: {
        ...(fields.startedAt ? { startedAt: fields.startedAt } : {}),
        ...(fields.completedAt ? { completedAt: fields.completedAt } : {}),
      },
    });
  }
  const clothing = next.nodes.find((n) => n.kind === 'appearance_clothing');
  if (clothing && Array.isArray(clothing.data?.results)) {
    let changed = false;
    const results = clothing.data.results.map((entry) => {
      const task = findTaskByJobId(tasks, entry?.jobId);
      if (!task) return entry;
      const fields = timingFieldsFromTask(task, {});
      if (!fields.startedAt && !fields.completedAt) return entry;
      changed = true;
      return {
        ...entry,
        ...(fields.startedAt ? { startedAt: fields.startedAt } : {}),
        ...(fields.completedAt ? { completedAt: fields.completedAt } : {}),
      };
    });
    if (changed) {
      next = updateNode(next, clothing.id, { data: { results } });
    }
  }

  // Body+Cloth clothed preview uses garbedJobId (separate from nude image job).
  const imageNode = next.nodes.find((n) => n.kind === 'text_to_image');
  if (imageNode?.data?.garbedJobId) {
    const garbedTask = findTaskByJobId(tasks, imageNode.data.garbedJobId);
    if (garbedTask) {
      const fields = timingFieldsFromTask(garbedTask, {
        startedAt: imageNode.data.garbedStartedAt,
        completedAt: imageNode.data.garbedCompletedAt,
      });
      if (fields.startedAt || fields.completedAt) {
        next = updateNode(next, imageNode.id, {
          data: {
            ...(fields.startedAt ? { garbedStartedAt: fields.startedAt } : {}),
            ...(fields.completedAt ? { garbedCompletedAt: fields.completedAt } : {}),
          },
        });
      }
    }
  }
  return next;
}

function expectedObjectNameSet(project, node) {
  const names = new Set();
  for (const raw of [node?.data?.objectName, project?.name]) {
    const value = String(raw || '').trim();
    if (!value) continue;
    names.add(value.toLowerCase());
    const slug = slugifyObjectName(value, '');
    if (slug) names.add(String(slug).toLowerCase());
  }
  return names;
}

function taskConflictsWithExpectedNames(task, expectedNames) {
  if (!task || !expectedNames?.size) return false;
  const name = taskObjectName(task);
  if (!name) return false;
  for (const expected of expectedNames) {
    if (studioObjectNamesMatch(name, expected)) return false;
  }
  return true;
}

function taskConflictsWithWorkspace(task, workspaceId) {
  if (!task || !workspaceId) return false;
  const taskWs = taskStudioWorkspaceId(task);
  // Untagged legacy jobs are allowed only when rebound via explicit jobId.
  if (!taskWs) return false;
  return taskWs !== workspaceId;
}

function clearNodeMeshArtifacts(project, nodeId, message) {
  return updateNode(project, nodeId, {
    status: 'idle',
    data: {
      meshUrl: null,
      jobId: null,
      taskId: null,
      inputMeshUrl: null,
      inputMeshJobId: null,
      statusMessage: message || 'Cleared mismatched artifact — re-run this stage',
    },
  });
}

function clearNodeImageArtifacts(project, nodeId, message) {
  return updateNode(project, nodeId, {
    status: 'idle',
    data: {
      imageUrl: null,
      jobId: null,
      taskId: null,
      views: null,
      statusMessage: message || 'Cleared mismatched image — Generate image again',
    },
  });
}

/**
 * Reload / Task Manager heal must not drop imageUrl/meshUrl/results mid-job.
 * A new pipeline job clears cards via clearStudioStageCardsForNewRun first.
 * Empty nodes still hydrate from this workspace's matching jobs when idle.
 * @param {object} project
 * @param {object[]} [_tasks]
 */
export function reconcileStudioChainArtifacts(project, _tasks = []) {
  return project;
}

/**
 * If Text→Image never got marked completed but Task Manager has a finished
 * Krea job, hydrate the studio node (image URL + completed).
 * Rebinds only via node jobId or this workspace's tagged jobs.
 * @param {object} project
 * @param {object[]} [tasks]
 * @param {(task: object) => string|null} [resolveImageUrl]
 */
export function hydrateStudioImageFromTasks(project, tasks = [], resolveImageUrl) {
  if (!project?.nodes || !Array.isArray(tasks) || !tasks.length) return project;
  const imageNode = project.nodes.find((n) => n.kind === 'text_to_image');
  if (!imageNode) return project;
  if (imageNode.status === 'completed' && imageNode.data?.imageUrl) return project;

  const workspaceId = getStudioWorkspaceId(project);
  const best = pickWorkspaceScopedTask(tasks, {
    types: ['text-to-image'],
    features: ['text_to_image'],
    jobId: imageNode.data?.jobId || null,
    workspaceId,
    objectName: imageNode.data?.objectName || project.name || '',
  });
  if (!best) return project;
  if (taskConflictsWithWorkspace(best, workspaceId)) return project;

  const imageUrl =
    (typeof resolveImageUrl === 'function' ? resolveImageUrl(best) : null) ||
    best?.result?.mesh_url ||
    best?.result?.downloadUrl ||
    best?.result?.modelUrl ||
    (taskJobId(best) ? `/api/v1/system/jobs/${taskJobId(best)}/download` : null);
  if (!imageUrl) return project;

  const jobId = taskJobId(best) || imageNode.data?.jobId || null;
  return updateNode(project, imageNode.id, {
    status: 'completed',
    data: {
      imageUrl,
      jobId,
      taskId: best.id || imageNode.data?.taskId || null,
      views: [{ viewId: 'front', imageUrl, jobId }],
      statusMessage: null,
      ...timingFieldsFromTask(best, imageNode.data),
    },
  });
}

/**
 * Build the Task Manager object_name used for a clothing accessory fan-out job.
 * @param {object} project
 * @param {{ object_name?: string, label?: string }} acc
 * @param {number} [index]
 */
export function studioClothingObjectName(project, acc, index = 0) {
  // Put garment token first so OBJECT_NAME_MAX_LEN truncation keeps slot/item identity.
  const garment = slugifyObjectName(
    acc?.object_name || acc?.label || acc?.appearance_slot || `garment_${index}`,
    `garment_${index}`,
  );
  const job = slugifyObjectName(project?.name || 'studio', 'studio');
  return buildStudioObjectName({
    templateId: project?.templateId,
    projectName: `${garment}_${job}`,
    role: 'garment',
  });
}

function taskAppearanceSlot(task) {
  return String(
    task?.options?.appearance_slot ||
      task?.result?.inputs?.appearance_slot ||
      task?.result?.generation_info?.appearance_slot ||
      task?.result?.rig_info?.appearance_slot ||
      task?.result?.rig_info?.equip_slot ||
      task?.result?.appearance_slot ||
      '',
  ).trim();
}

function taskBelongsToProjectSlug(taskName, projectSlug) {
  const tn = String(slugifyObjectName(String(taskName || '').trim(), '') || '').toLowerCase();
  const ps = String(slugifyObjectName(String(projectSlug || '').trim(), '') || '').toLowerCase();
  if (!tn || !ps) return false;
  return tn === ps || tn.startsWith(`${ps}_`);
}

function clothingResultHasTrait(entry) {
  return Boolean(entry?.traitUrl || entry?.meshUrl);
}

function findClothingResultForAccessory(results, acc, objectName) {
  if (!Array.isArray(results)) return null;
  return (
    results.find(
      (r) =>
        (objectName && r?.objectName === objectName) ||
        (r?.label === acc.label && r?.appearance_slot === acc.appearance_slot) ||
        (r?.appearance_slot === acc.appearance_slot && !r?.label && !r?.objectName),
    ) || null
  );
}

function garmentToken(acc) {
  return String(
    slugifyObjectName(acc?.object_name || acc?.label || '', '') || '',
  ).toLowerCase();
}

function taskNameIncludesGarment(task, acc) {
  const token = garmentToken(acc).replace(/-/g, '_');
  if (!token || token.length < 8) return false;
  const name = String(taskObjectName(task) || '')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_')
    .replace(/[^\w.]+/g, '_');
  if (!name) return false;
  if (name.includes(token) || token.includes(name)) return true;
  const head = token.slice(0, Math.min(token.length, 28));
  return head.length >= 8 && name.includes(head);
}

function pickClothingTaskByGarment(
  tasks,
  { types = [], features = [], slot = '', acc = null, expectedRigMode = null } = {},
) {
  const wantSlot = String(slot || '').trim().toLowerCase();
  const typeSet = new Set(types);
  const featureSet = new Set(features);
  const matches = sortTasksNewestFirst(
    (tasks || []).filter((t) => {
      if (!taskTerminalSuccess(t)) return false;
      const typeOk = typeSet.has(t.type);
      const featureOk = featureSet.has(t.result?.feature) || featureSet.has(t.feature);
      if (!typeOk && !featureOk) return false;
      if (wantSlot && String(taskAppearanceSlot(t) || '').toLowerCase() !== wantSlot) return false;
      if (expectedRigMode && !taskMatchesExpectedBodyRig(t, expectedRigMode)) return false;
      return taskNameIncludesGarment(t, acc);
    }),
  );
  return matches[0] || null;
}

function taskIsClothedPreview(task) {
  const role = String(
    task?.options?.studio_preview_role ||
      task?.result?.inputs?.studio_preview_role ||
      task?.result?.generation_info?.studio_preview_role ||
      '',
  );
  if (role === 'garbed') return true;
  const name = String(
    task?.options?.object_name ||
      task?.result?.object_name ||
      task?.result?.inputs?.object_name ||
      '',
  );
  if (/garbed/i.test(name)) return true;
  const prompt = String(
    task?.prompt || task?.result?.generation_info?.text_prompt || task?.result?.text_prompt || '',
  ).toLowerCase();
  return prompt.includes('fully dressed and garbed') || prompt.includes('complete outfit with all garments');
}

function pickGarmentImageTask(tasks, acc) {
  const label = String(acc?.label || '').trim().toLowerCase();
  if (label.length < 8) return null;
  const matches = sortTasksNewestFirst(
    (tasks || []).filter((t) => {
      if (!taskTerminalSuccess(t)) return false;
      if (taskIsClothedPreview(t)) return false;
      const typeOk = t.type === 'text-to-image';
      const featureOk = t.feature === 'text_to_image' || t.result?.feature === 'text_to_image';
      if (!typeOk && !featureOk) return false;
      const slot = String(
        t?.options?.appearance_slot || t?.result?.inputs?.appearance_slot || '',
      );
      const clothingLabel = String(
        t?.options?.clothing_label || t?.result?.inputs?.clothing_label || '',
      ).toLowerCase();
      if (clothingLabel && clothingLabel === label) return true;
      if (slot && acc?.appearance_slot && slot !== acc.appearance_slot) return false;
      const prompt = String(
        t.prompt || t.result?.generation_info?.text_prompt || t.result?.text_prompt || '',
      ).toLowerCase();
      return prompt.includes(label);
    }),
  );
  return matches[0] || null;
}

/**
 * Keep at most one clothing result per current accessory (current pipeline run).
 * Orphan hydrate leftovers from prior garments must not spawn extra Studio cards.
 *
 * @param {object} project
 * @param {object[]} [results]
 * @param {object[]} [accessories]
 * @returns {object[]}
 */
export function pruneClothingResultsToAccessories(project, results, accessories) {
  const accs = Array.isArray(accessories) ? accessories : [];
  const list = Array.isArray(results) ? results : [];
  return accs.map((acc, index) => {
    const objectName = studioClothingObjectName(project, acc, index);
    const existing = findClothingResultForAccessory(list, acc, objectName);
    if (existing) {
      return {
        ...existing,
        label: existing.label || acc.label,
        appearance_slot: existing.appearance_slot || acc.appearance_slot,
        objectName: existing.objectName || objectName,
      };
    }
    return {
      label: acc.label,
      appearance_slot: acc.appearance_slot,
      objectName,
      imageUrl: null,
      meshUrl: null,
      traitUrl: null,
      jobId: null,
    };
  });
}

/**
 * Rewrite appearance_clothing.results to match current accessories only.
 * @param {object} project
 */
export function syncClothingResultsToAccessories(project) {
  if (!project?.nodes) return project;
  const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
  if (!clothingNode) return project;
  const accessories = Array.isArray(clothingNode.data?.accessories)
    ? clothingNode.data.accessories
    : [];
  const prev = Array.isArray(clothingNode.data?.results) ? clothingNode.data.results : [];
  const nextResults = pruneClothingResultsToAccessories(project, prev, accessories);
  const sameLen = prev.length === nextResults.length;
  const sameIds =
    sameLen &&
    prev.every((r, i) => {
      const n = nextResults[i];
      return (
        (r?.objectName || '') === (n?.objectName || '') &&
        (r?.traitUrl || '') === (n?.traitUrl || '') &&
        (r?.meshUrl || '') === (n?.meshUrl || '') &&
        (r?.imageUrl || '') === (n?.imageUrl || '')
      );
    });
  if (sameIds) return project;
  const done = nextResults.filter((r) => clothingResultHasTrait(r)).length;
  const total = accessories.length;
  return updateNode(project, clothingNode.id, {
    status: total > 0 && done >= total ? 'completed' : clothingNode.status,
    data: { accessories, results: nextResults },
  });
}

function upsertClothingHydrateResult(results, entry) {
  const next = Array.isArray(results) ? [...results] : [];
  const idx = next.findIndex(
    (r) =>
      (entry.objectName && r?.objectName === entry.objectName) ||
      (r?.label === entry.label && r?.appearance_slot === entry.appearance_slot) ||
      (r?.appearance_slot === entry.appearance_slot && !r?.label && !r?.objectName),
  );
  if (idx >= 0) {
    next[idx] = { ...next[idx], ...entry };
  } else {
    next.push(entry);
  }
  return next;
}

function normalizeAppearanceSlotSafe(slot) {
  const s = String(slot || '').trim();
  if (!s) return null;
  const known = ['Chest', 'Legs', 'Shoes', 'Waist', 'Neck', 'Hands', 'Head', 'Hip'];
  const hit = known.find((k) => k.toLowerCase() === s.toLowerCase());
  return hit || s;
}

/**
 * Pick newest completed appearance_component job for a project+slot
 * (MeshMonk_* garments after Studio lost mid-fan-out state).
 */
function pickAppearanceTaskForProjectSlot(
  tasks,
  { workspaceId = null, projectSlug = '', slot = '', objectName = '' } = {},
) {
  const wantSlot = String(slot || '').trim().toLowerCase();
  const list = Array.isArray(tasks) ? tasks : [];
  const compatible = list.filter((t) => {
    if (!taskTerminalSuccess(t)) return false;
    if (!taskMatchesExpectedBodyRig(t, AUTO_RIG_MODES.APPEARANCE_COMPONENT)) return false;
    const tw = taskStudioWorkspaceId(t);
    if (workspaceId && tw && tw !== workspaceId) return false;
    const name = taskObjectName(t);
    if (objectName && studioObjectNamesMatch(name, objectName)) return true;
    if (!projectSlug || !taskBelongsToProjectSlug(name, projectSlug)) return false;
    if (!wantSlot) return true;
    return String(taskAppearanceSlot(t) || '').toLowerCase() === wantSlot;
  });
  return sortTasksNewestFirst(compatible)[0] || null;
}

function imageUrlFromTask(task, resolveImageUrl) {
  if (!task) return null;
  if (typeof resolveImageUrl === 'function') {
    const resolved = resolveImageUrl(task);
    if (resolved) return resolved;
  }
  const result = task.result || task;
  return (
    result.image_url ||
    result.imageUrl ||
    result.download_url ||
    result.mesh_url ||
    (taskJobId(task) ? `/api/v1/system/jobs/${taskJobId(task)}/download` : null)
  );
}

/**
 * Reattach completed appearance_component (and optional Krea/TRELLIS) tasks onto
 * the clothing node — recovers MeshMonk / Body+Cloth workspaces after refresh
 * or a mid-fan-out stall (heal previously only rebound image/mesh/wrap).
 *
 * @param {object} project
 * @param {object[]} [tasks]
 * @param {{ resolveImageUrl?: Function }} [opts]
 */
export function hydrateStudioClothingFromTasks(project, tasks = [], opts = {}) {
  if (!project?.nodes) return project;
  const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
  if (!clothingNode) return project;

  const accessories = Array.isArray(clothingNode.data?.accessories)
    ? clothingNode.data.accessories
    : [];
  if (!accessories.length) return project;

  const list = Array.isArray(tasks) ? tasks : [];
  if (!list.length) return project;

  const workspaceId = getStudioWorkspaceId(project);
  const projectSlug = slugifyObjectName(project.name || '', '');
  let results = Array.isArray(clothingNode.data?.results)
    ? [...clothingNode.data.results]
    : [];
  let changed = false;

  accessories.forEach((acc, index) => {
    if (!acc) return;
    const objectName = studioClothingObjectName(project, acc, index);
    const existing = findClothingResultForAccessory(results, acc, objectName);
    if (existing?.traitUrl) return;

    let rigTask = pickWorkspaceScopedTask(list, {
      types: ['auto-rigging'],
      features: ['auto_rig', 'auto_rigging', 'appearance_component'],
      jobId: existing?.jobId || null,
      workspaceId,
      objectName,
      expectedRigMode: AUTO_RIG_MODES.APPEARANCE_COMPONENT,
    });

    if (!rigTask) {
      rigTask = pickAppearanceTaskForProjectSlot(list, {
        workspaceId,
        projectSlug,
        slot: acc.appearance_slot,
        objectName,
      });
    }

    if (!rigTask) {
      rigTask = pickClothingTaskByGarment(list, {
        types: ['auto-rigging'],
        features: ['auto_rig', 'auto_rigging', 'appearance_component'],
        slot: acc.appearance_slot,
        acc,
        expectedRigMode: AUTO_RIG_MODES.APPEARANCE_COMPONENT,
      });
    }

    if (!rigTask) {
      if (existing?.meshUrl) return;
      const meshOnly = pickClothingTaskByGarment(list, {
        types: ['image-to-3d'],
        features: ['image_to_3d', 'image_to_textured_mesh'],
        slot: acc.appearance_slot,
        acc,
      });
      const meshOnlyUrl = meshUrlFromTask(meshOnly);
      if (!meshOnlyUrl) {
        if (existing?.imageUrl) return;
        const imageTask = pickGarmentImageTask(list, acc);
        const imageUrl = imageUrlFromTask(imageTask, opts.resolveImageUrl);
        if (!imageUrl) return;
        const slotName = acc.appearance_slot || 'Chest';
        results = upsertClothingHydrateResult(results, {
          label: acc.label,
          appearance_slot: slotName,
          objectName: taskObjectName(imageTask) || objectName,
          imageUrl,
          imageJobId: taskJobId(imageTask),
          meshUrl: existing?.meshUrl || null,
          meshJobId: existing?.meshJobId || null,
          traitUrl: existing?.traitUrl || null,
          jobId: existing?.jobId || null,
          equipped: Boolean(existing?.equipped),
          equipSlot: existing?.equipSlot || slotName,
          statusMessage: null,
          hydratedFromTasks: true,
          ...timingFieldsFromTask(imageTask, existing),
        });
        changed = true;
        return;
      }
      const imageTask = pickGarmentImageTask(list, acc);
      const slotName = acc.appearance_slot || 'Chest';
      results = upsertClothingHydrateResult(results, {
        label: acc.label,
        appearance_slot: slotName,
        objectName: taskObjectName(meshOnly) || objectName,
        imageUrl: existing?.imageUrl || imageUrlFromTask(imageTask, opts.resolveImageUrl),
        imageJobId: existing?.imageJobId || taskJobId(imageTask),
        meshUrl: meshOnlyUrl,
        meshJobId: taskJobId(meshOnly),
        traitUrl: null,
        jobId: null,
        equipped: Boolean(existing?.equipped),
        equipSlot: existing?.equipSlot || slotName,
        statusMessage: null,
        hydratedFromTasks: true,
        ...timingFieldsFromTask(meshOnly, existing),
      });
      changed = true;
      return;
    }

    const traitUrl = meshUrlFromTask(rigTask);
    if (!traitUrl) return;

    const resolvedObjectName = taskObjectName(rigTask) || objectName;
    const slot =
      normalizeAppearanceSlotSafe(taskAppearanceSlot(rigTask)) ||
      acc.appearance_slot ||
      'Chest';

    let imageUrl = existing?.imageUrl || null;
    let imageJobId = existing?.imageJobId || null;
    if (!imageUrl) {
      const imgTask =
        pickWorkspaceScopedTask(list, {
          types: ['text-to-image'],
          features: ['text_to_image', 'image_generation'],
          workspaceId,
          objectName: `${resolvedObjectName}_img`,
        }) ||
        pickWorkspaceScopedTask(list, {
          types: ['text-to-image'],
          features: ['text_to_image', 'image_generation'],
          workspaceId,
          objectName: `${objectName}_img`,
        });
      if (imgTask) {
        imageUrl = imageUrlFromTask(imgTask, opts.resolveImageUrl);
        imageJobId = taskJobId(imgTask) || imageJobId;
      }
    }
    if (!imageUrl) {
      const imageTask = pickGarmentImageTask(list, acc);
      if (imageTask) {
        imageUrl = imageUrlFromTask(imageTask, opts.resolveImageUrl);
        imageJobId = taskJobId(imageTask) || imageJobId;
      }
    }

    let meshUrl = existing?.meshUrl || null;
    let meshJobId = existing?.meshJobId || null;
    if (!meshUrl) {
      const meshTask = pickWorkspaceScopedTask(list, {
        types: ['image-to-3d'],
        features: ['image_to_3d', 'image_to_textured_mesh'],
        workspaceId,
        objectName: resolvedObjectName,
      });
      if (meshTask) {
        meshUrl = meshUrlFromTask(meshTask);
        meshJobId = taskJobId(meshTask) || meshJobId;
      }
    }
    if (!meshUrl) {
      const meshTask = pickClothingTaskByGarment(list, {
        types: ['image-to-3d'],
        features: ['image_to_3d', 'image_to_textured_mesh'],
        slot: acc.appearance_slot,
        acc,
      });
      if (meshTask) {
        meshUrl = meshUrlFromTask(meshTask);
        meshJobId = taskJobId(meshTask) || meshJobId;
      }
    }

    results = upsertClothingHydrateResult(results, {
      label: acc.label,
      appearance_slot: slot,
      objectName: resolvedObjectName,
      imageUrl,
      imageJobId,
      meshUrl,
      meshJobId,
      traitUrl,
      jobId: taskJobId(rigTask),
      equipped: Boolean(existing?.equipped),
      equipSlot: existing?.equipSlot || slot,
      statusMessage: null,
      hydratedFromTasks: true,
      ...timingFieldsFromTask(rigTask, existing),
    });
    changed = true;
  });

  if (!changed) return project;

  const done = results.filter((r) => clothingResultHasTrait(r)).length;
  const total = accessories.length;
  const status = done >= total && total > 0 ? 'completed' : 'ready';

  let next = updateNode(project, clothingNode.id, {
    status,
    data: {
      accessories,
      results,
      statusMessage:
        done >= total
          ? null
          : `Recovered ${done}/${total} garments from Task Manager`,
    },
  });

  const exportNode = next.nodes.find((n) => n.kind === 'export_asset');
  const bodyRig = next.nodes.find((n) => n.kind === 'auto_rigging');
  if (exportNode && results.length) {
    next = updateNode(next, exportNode.id, {
      data: {
        clothingResults: results,
        meshUrl: exportNode.data?.meshUrl || bodyRig?.data?.meshUrl || null,
      },
    });
  }
  return next;
}

/** Browser vs API clock gap allowed when matching a task to a fresh run. */
export const STUDIO_FRESH_RUN_CLOCK_SLACK_MS = 60 * 1000;

/**
 * Mark (or clear) the start of a "Run full pipeline" fresh run on the project.
 * Saved in project.data with the workspace. Continue / Re-run clear it.
 * @param {object} project
 * @param {string|number|Date|null} startedAt
 */
export function setStudioFreshRunStart(project, startedAt) {
  if (!project) return project;
  const iso = startedAt ? isoFromUnknown(startedAt) : null;
  if (!iso && !project.data?.freshRunStartedAt) return project;
  const data = { ...(project.data || {}) };
  if (iso) data.freshRunStartedAt = iso;
  else delete data.freshRunStartedAt;
  return { ...project, data };
}

/** @returns {number} epoch ms of the fresh-run start, or 0 when none. */
export function getStudioFreshRunStartMs(project) {
  const ms = Date.parse(project?.data?.freshRunStartedAt || '');
  return Number.isFinite(ms) ? ms : 0;
}

function studioTaskCreatedMs(task) {
  for (const v of [task?.createdAt, task?.created_at, task?.startedAt, task?.started_at]) {
    const iso = isoFromUnknown(v);
    if (iso) return Date.parse(iso);
  }
  return 0;
}

/**
 * During a fresh run only tasks created after it started may fill empty
 * cards. With no fresh-run mark (Continue / Re-run) the list is unchanged.
 * @param {object} project
 * @param {object[]} tasks
 */
export function filterTasksForStudioFreshRun(project, tasks = []) {
  const start = getStudioFreshRunStartMs(project);
  if (!start || !Array.isArray(tasks)) return tasks;
  const floor = start - STUDIO_FRESH_RUN_CLOCK_SLACK_MS;
  // A task a card already references (job or task id) is never filtered out.
  const refs = studioReferencedTaskIds(project);
  return tasks.filter((t) => {
    if ((t?.id && refs.has(t.id)) || (taskJobId(t) && refs.has(taskJobId(t)))) return true;
    const ms = studioTaskCreatedMs(t);
    return ms > 0 && ms >= floor;
  });
}

/** Job / task ids the project's cards already point at. */
function studioReferencedTaskIds(project) {
  const refs = new Set();
  const add = (v) => {
    if (v) refs.add(String(v));
  };
  const addFrom = (d) => {
    if (!d || typeof d !== 'object') return;
    for (const k of ['jobId', 'taskId', 'garbedJobId', 'garbedTaskId', 'inputMeshJobId', 'imageJobId', 'meshJobId']) {
      add(d[k]);
    }
    for (const k of ['imageUrl', 'meshUrl', 'traitUrl', 'garbedImageUrl']) {
      add(d[k] ? jobIdFromArtifactUrl(d[k]) : null);
    }
  };
  for (const node of project?.nodes || []) {
    addFrom(node.data);
    if (Array.isArray(node.data?.results)) node.data.results.forEach(addFrom);
  }
  return refs;
}

function clothingResultLandedAfter(result, tasks, floor) {
  if (!result) return false;
  const ids = [
    result.jobId,
    result.meshJobId,
    result.imageJobId,
    jobIdFromArtifactUrl(result.traitUrl),
    jobIdFromArtifactUrl(result.meshUrl),
  ].filter(Boolean);
  return ids.some((id) => {
    const task = findTaskByJobId(tasks, id);
    const ms = studioTaskCreatedMs(task);
    return ms > 0 && ms >= floor;
  });
}

/**
 * Clear the fresh-run mark once this run's own mesh has landed.
 * Body+Cloth also waits until each clothing line has a result from this run,
 * so the old clothing cards do not come back as soon as the mesh appears.
 * Continue / Re-run clear the mark themselves.
 */
export function clearStudioFreshRunWhenMeshLanded(project, tasks = []) {
  const start = getStudioFreshRunStartMs(project);
  if (!start || !project?.nodes) return project;
  const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
  if (!(mesh?.status === 'completed' && mesh.data?.meshUrl)) return project;
  const jobId = mesh.data.jobId || jobIdFromArtifactUrl(mesh.data.meshUrl);
  const task = jobId ? findTaskByJobId(Array.isArray(tasks) ? tasks : [], jobId) : null;
  const landedMs =
    studioTaskCreatedMs(task) ||
    Date.parse(mesh.data.startedAt || '') ||
    Date.parse(mesh.data.completedAt || '') ||
    0;
  const floor = start - STUDIO_FRESH_RUN_CLOCK_SLACK_MS;
  if (!landedMs || landedMs < floor) return project;
  const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
  const accessories = Array.isArray(clothing?.data?.accessories) ? clothing.data.accessories : [];
  if (accessories.length) {
    const results = Array.isArray(clothing.data?.results) ? clothing.data.results : [];
    const list = Array.isArray(tasks) ? tasks : [];
    const everyPiece = accessories.every((acc, index) => {
      const objectName = studioClothingObjectName(project, acc, index);
      const result = findClothingResultForAccessory(results, acc, objectName);
      return clothingResultLandedAfter(result, list, floor);
    });
    if (!everyPiece) return project;
  }
  return setStudioFreshRunStart(project, null);
}

/**
 * Hydrate empty image / mesh / rig / clothing nodes from Task Manager.
 * Never replaces a node that already has produced artifacts.
 * @param {object} project
 * @param {object[]} [tasks]
 * @param {{ resolveImageUrl?: (task: object) => string|null }} [opts]
 */
const EPHEMERAL_URL = /^(blob:|file:)/i;

function ephemeralUrl(url) {
  return typeof url === 'string' && EPHEMERAL_URL.test(url.trim());
}

/**
 * A blob: or file: URL cannot be fetched after refresh. Drop it so the card
 * does not say "Failed to fetch", and do not treat a missing upload as a
 * clothed preview that still needs to be generated.
 * @param {object} project
 */
export function dropEphemeralStudioUrls(project) {
  if (!project?.nodes) return project;
  let next = project;
  for (const node of project.nodes) {
    const d = node.data || {};
    const patch = {};
    for (const key of ['imageUrl', 'garbedImageUrl', 'meshUrl', 'inputMeshUrl']) {
      if (ephemeralUrl(d[key])) patch[key] = null;
    }
    if (patch.garbedImageUrl === null) {
      patch.garbedCompletedAt = d.garbedCompletedAt || d.completedAt || new Date().toISOString();
      patch.garbedStatusMessage = null;
      patch.garbedImageSource = null;
    }
    const garbedKept = Object.prototype.hasOwnProperty.call(patch, 'garbedImageUrl')
      ? patch.garbedImageUrl
      : d.garbedImageUrl;
    if (
      garbedKept &&
      !ephemeralUrl(garbedKept) &&
      String(d.garbedStatusMessage || '').includes('Upload it again')
    ) {
      patch.garbedStatusMessage = null;
    }
    if (
      !garbedKept &&
      String(d.garbedStatusMessage || '').includes('Upload it again')
    ) {
      patch.garbedStatusMessage = null;
      patch.garbedImageSource = null;
    }
    if (node.kind === 'appearance_clothing' && Array.isArray(d.results)) {
      let changed = false;
      const results = d.results.map((r) => {
        if (!r || typeof r !== 'object') return r;
        const add = {};
        for (const key of ['imageUrl', 'meshUrl', 'traitUrl']) {
          if (ephemeralUrl(r[key])) add[key] = null;
        }
        if (!Object.keys(add).length) return r;
        changed = true;
        return { ...r, ...add };
      });
      if (changed) patch.results = results;
    }
    if (!Object.keys(patch).length) continue;
    next = updateNode(next, node.id, { data: patch });
  }
  return next;
}

export function hydrateStudioProjectFromTasks(project, tasks = [], opts = {}) {
  if (!project?.nodes) return project;
  const list = Array.isArray(tasks) ? tasks : [];
  const workspaceId = getStudioWorkspaceId(project);
  let next = dropEphemeralStudioUrls(project);
  next = reconcileStudioChainArtifacts(next, list);
  if (!list.length) return next;
  // Run full pipeline (fresh run): older tasks may not fill empty cards.
  const pickList = filterTasksForStudioFreshRun(next, list);

  const resolveImageUrl = opts.resolveImageUrl;
  next = hydrateStudioImageFromTasks(next, pickList, resolveImageUrl);

  const meshNode = next.nodes.find((n) => n.kind === 'image_to_3d');
  if (meshNode) {
    if (meshNode.data?.meshUrl && meshNode.status !== 'completed') {
      next = updateNode(next, meshNode.id, { status: 'completed', data: { statusMessage: null } });
    } else if (!(meshNode.status === 'completed' && meshNode.data?.meshUrl)) {
      const objectNameHint = meshNode.data?.objectName || next.name || '';
      const meshTask = pickWorkspaceScopedTask(pickList, {
        types: ['image-to-3d'],
        features: ['image_to_3d', 'image_to_textured_mesh'],
        jobId: meshNode.data?.jobId || null,
        workspaceId,
        objectName: objectNameHint,
      });
      const expected = expectedObjectNameSet(next, meshNode);
      const meshUrl =
        meshTask &&
        !taskConflictsWithWorkspace(meshTask, workspaceId) &&
        !taskConflictsWithExpectedNames(meshTask, expected)
          ? meshUrlFromTask(meshTask)
          : null;
      if (meshUrl) {
        next = updateNode(next, meshNode.id, {
          status: 'completed',
          data: {
            meshUrl,
            jobId: taskJobId(meshTask) || null,
            taskId: meshTask.id || null,
            statusMessage: null,
            ...timingFieldsFromTask(meshTask, meshNode.data),
          },
        });
        const exportNode = next.nodes.find((n) => n.kind === 'export_asset');
        if (exportNode && !exportNode.data?.meshUrl) {
          next = updateNode(next, exportNode.id, { data: { meshUrl } });
        }
      }
    }
  }

  const refreshedMesh = next.nodes.find((n) => n.kind === 'image_to_3d');
  const rigNode = next.nodes.find((n) => n.kind === 'auto_rigging');
  const template = getStudioTemplate(next.templateId);
  const expectedBodyRigMode =
    template?.bodyRigMode || rigNode?.data?.rigMode || AUTO_RIG_MODES.FULL;
  if (rigNode) {
    const rigAfterClear = next.nodes.find((n) => n.kind === 'auto_rigging');
    if (rigAfterClear?.data?.meshUrl && rigAfterClear.status !== 'completed') {
      next = updateNode(next, rigAfterClear.id, {
        status: 'completed',
        data: { statusMessage: null },
      });
    } else if (
      !(rigAfterClear?.status === 'completed' && rigAfterClear?.data?.meshUrl)
    ) {
      const objectNameHint =
        rigAfterClear?.data?.objectName ||
        refreshedMesh?.data?.objectName ||
        next.name ||
        '';
      const expected = expectedObjectNameSet(next, {
        ...rigAfterClear,
        data: { ...rigAfterClear?.data, objectName: objectNameHint },
      });
      const meshTask = findTaskByJobId(
        list,
        refreshedMesh?.data?.jobId || jobIdFromArtifactUrl(refreshedMesh?.data?.meshUrl),
      );
      const wrapFeatures =
        expectedBodyRigMode === AUTO_RIG_MODES.TEMPLATE_WRAP ||
        expectedBodyRigMode === AUTO_RIG_MODES.TEMPLATE
          ? ['template_wrap', 'template']
          : ['auto_rigging', 'auto_rig', 'template_wrap'];
      const rigTask = pickWorkspaceScopedTask(pickList, {
        types: ['auto-rigging'],
        features: wrapFeatures,
        jobId: rigAfterClear?.data?.jobId || null,
        workspaceId,
        objectName: objectNameHint,
        expectedRigMode: expectedBodyRigMode,
      });
      const lineageOk =
        !meshTask ||
        !rigTask ||
        !taskObjectName(meshTask) ||
        !taskObjectName(rigTask) ||
        studioObjectNamesMatch(taskObjectName(meshTask), taskObjectName(rigTask));
      const inputOk =
        !rigTask ||
        !refreshedMesh?.data?.jobId ||
        !rigTask.options?.studio_input_mesh_job_id ||
        rigTask.options.studio_input_mesh_job_id === refreshedMesh.data.jobId;
      const rigUrl =
        rigTask &&
        !taskConflictsWithWorkspace(rigTask, workspaceId) &&
        !taskConflictsWithExpectedNames(rigTask, expected) &&
        lineageOk &&
        inputOk
          ? meshUrlFromTask(rigTask)
          : null;
      if (rigUrl) {
        const inputMeshUrl = refreshedMesh?.data?.meshUrl || null;
        const rigModel =
          rigTask?.options?.model_preference ||
          rigTask?.result?.generation_info?.model ||
          rigTask?.result?.model_preference ||
          template?.bodyRigModel ||
          null;
        next = updateNode(next, rigAfterClear.id, {
          status: 'completed',
          data: {
            meshUrl: rigUrl,
            jobId: taskJobId(rigTask) || null,
            taskId: rigTask.id || null,
            inputMeshUrl,
            inputMeshJobId:
              refreshedMesh?.data?.jobId || jobIdFromArtifactUrl(inputMeshUrl),
            rigMode: expectedBodyRigMode,
            ...(rigModel ? { modelPreference: rigModel } : {}),
            statusMessage: null,
            ...timingFieldsFromTask(rigTask, rigAfterClear?.data),
          },
        });
        next = reconcileStudioChainArtifacts(next, list);
        const exportNode = next.nodes.find((n) => n.kind === 'export_asset');
        const rigAfter = next.nodes.find((n) => n.kind === 'auto_rigging');
        if (exportNode && rigAfter?.status === 'completed' && rigAfter?.data?.meshUrl) {
          next = updateNode(next, exportNode.id, {
            status: 'completed',
            data: { meshUrl: rigAfter.data.meshUrl },
          });
        }
      }
    }
  }

  next = hydrateStudioClothingFromTasks(next, pickList, opts);
  next = fillStudioTimestampsFromTasks(next, list);
  next = restoreStudioCardUrlsFromTasks(next, list, opts);
  next = dropStaleStudioCombinedOutfit(next);
  next = clearStudioFreshRunWhenMeshLanded(next, list);
  return next;
}

/**
 * Drop a combined outfit that belongs to an older body auto-rig (e.g. left over
 * from before Run full pipeline). Same rule as the card: resolveStudioCombinedOutfit.
 */
export function dropStaleStudioCombinedOutfit(project) {
  if (!project?.nodes || !resolveStudioCombinedOutfit(project).stale) return project;
  let next = project;
  for (const node of project.nodes) {
    const d = node.data || {};
    if (node.kind === 'export_asset' && (d.combinedOutfit || d.combinedOutfitUrl || d.combinedOutfitError)) {
      next = updateNode(next, node.id, {
        data: { combinedOutfit: null, combinedOutfitUrl: null, combinedOutfitError: null },
      });
    } else if (node.kind === 'appearance_clothing' && d.combinedOutfit) {
      next = updateNode(next, node.id, { data: { combinedOutfit: null } });
    }
  }
  return next;
}

/**
 * Reload safety net: a card that still holds its own job id but lost the URL
 * gets the URL back from that job's completed task result. Never overwrites a
 * URL, never adopts a different job, never changes status.
 * (5:17 PM EDT 2026-10-24: cards must not say "No mesh URL yet" after a restart.)
 */
export function restoreStudioCardUrlsFromTasks(project, tasks = [], opts = {}) {
  if (!project?.nodes || !Array.isArray(tasks) || !tasks.length) return project;
  const done = (jobId) => {
    const t = jobId ? findTaskByJobId(tasks, jobId) : null;
    return t && taskTerminalSuccess(t) ? t : null;
  };
  const meshFrom = (jobId) => {
    const t = done(jobId);
    return t ? meshUrlFromTask(t) || null : null;
  };
  const imageFrom = (jobId) => {
    const t = done(jobId);
    return t ? imageUrlFromTask(t, opts.resolveImageUrl) || null : null;
  };
  let next = project;
  for (const node of project.nodes) {
    const d = node.data || {};
    const patch = {};
    if (node.kind === 'text_to_image' || node.kind === 'image_edit') {
      if (!d.imageUrl && d.jobId) patch.imageUrl = imageFrom(d.jobId);
      if (node.kind === 'text_to_image' && !d.garbedImageUrl && d.garbedJobId) {
        patch.garbedImageUrl = imageFrom(d.garbedJobId);
      }
    } else if (['image_to_3d', 'auto_rigging', 'export_asset'].includes(node.kind)) {
      if (!d.meshUrl && d.jobId) patch.meshUrl = meshFrom(d.jobId);
    } else if (node.kind === 'appearance_clothing' && Array.isArray(d.results)) {
      let changed = false;
      const results = d.results.map((r) => {
        if (!r || typeof r !== 'object') return r;
        const add = {};
        if (!r.traitUrl && r.jobId) add.traitUrl = meshFrom(r.jobId);
        if (!r.meshUrl && r.meshJobId) add.meshUrl = meshFrom(r.meshJobId);
        if (!r.imageUrl && r.imageJobId) add.imageUrl = imageFrom(r.imageJobId);
        for (const k of Object.keys(add)) if (!add[k]) delete add[k];
        if (!Object.keys(add).length) return r;
        changed = true;
        return { ...r, ...add };
      });
      if (changed) patch.results = results;
    }
    for (const k of Object.keys(patch)) if (!patch[k]) delete patch[k];
    if (!Object.keys(patch).length) continue;
    // A card whose own job finished shows as done, not idle with a picture
    // (after a page restart the settle step can leave it idle and blank).
    const primary = patch.imageUrl || patch.meshUrl;
    if (primary && node.status !== 'running' && node.status !== 'completed' && node.status !== 'failed') {
      next = updateNode(next, node.id, { status: 'completed', data: { ...patch, statusMessage: null } });
    } else {
      next = updateNode(next, node.id, { data: patch });
    }
  }
  return next;
}

/**
 * Full chain heal for one workspace: recover interrupted nodes, then fill
 * empty stages from this workspace's matching jobs. Produced cards stay.
 * @param {object} project
 * @param {object[]} [tasks]
 * @param {{ resolveImageUrl?: Function, workspaceId?: string }} [opts]
 */
export function healStudioWorkspaceChain(project, tasks = [], opts = {}) {
  if (!project?.nodes) return project;
  let next = project;
  if (opts.workspaceId) {
    next = bindProjectToWorkspace(next, opts.workspaceId);
  }
  next = recoverInterruptedStudioNodes(next);
  next = hydrateStudioProjectFromTasks(next, tasks, {
    resolveImageUrl: opts.resolveImageUrl,
  });
  next = recoverInterruptedStudioNodes(next);
  next = restoreInFlightStudioNodes(next, tasks);
  next = clearStaleStudioInFlightNodes(next, tasks, {
    now: opts.now,
    graceMs: opts.graceMs,
  });
  // A card the settle step left without a picture gets it back from its own
  // finished job, so a restart never blanks a completed card.
  next = restoreStudioCardUrlsFromTasks(next, tasks, { resolveImageUrl: opts.resolveImageUrl });
  return next;
}

const STUDIO_MESH_TASK_TYPES = new Set(['image-to-3d', 'image_to_3d', 'text-to-3d', 'text_to_3d', 'mesh-generation']);

function studioTaskIsMeshJob(task) {
  const kinds = [task?.type, task?.feature, task?.result?.feature, task?.result?.type]
    .map((v) => String(v || '').toLowerCase().replace(/\s+/g, '-'));
  return kinds.some((k) => STUDIO_MESH_TASK_TYPES.has(k) || /image[-_]to[-_]3d|mesh[-_]generation/.test(k));
}

/**
 * After a page restart mid fresh run: the body image finished, but nothing
 * submitted the mesh. Returns { key, imageJobId } when the page should
 * continue the chain from the mesh stage, else null.
 * Never when: no fresh-run mark, the image is from an older run, the mesh
 * card already has a job or a mesh, any stage is in flight, or any mesh job
 * is queued / running on the API.
 * @param {object} project
 * @param {object[]} [tasks] fresh API task list
 */
export function studioAutoContinueMeshAfterImage(project, tasks = []) {
  if (!project?.nodes?.length) return null;
  const start = getStudioFreshRunStartMs(project);
  if (!start) return null;
  const image = project.nodes.find((n) => n.kind === 'text_to_image');
  const mesh = project.nodes.find((n) => n.kind === 'image_to_3d');
  if (!image || !mesh) return null;
  if (image.status !== 'completed' || !image.data?.imageUrl) return null;
  const md = mesh.data || {};
  if (mesh.status === 'running' || mesh.status === 'completed') return null;
  if (md.jobId || md.meshUrl || md.taskId) return null;
  if (studioProjectHasInFlightWork(project)) return null;
  const list = Array.isArray(tasks) ? tasks : [];
  if (list.some((t) => taskInFlight(t) && studioTaskIsMeshJob(t))) return null;
  const imageJobId = image.data?.jobId || jobIdFromArtifactUrl(image.data.imageUrl) || null;
  if (!imageJobId) return null;
  const floor = start - STUDIO_FRESH_RUN_CLOCK_SLACK_MS;
  const imageTask = findTaskByJobId(list, imageJobId);
  const imageMs = imageTask
    ? studioTaskCreatedMs(imageTask)
    : Date.parse(image.data?.startedAt || '') || 0;
  if (!imageMs || imageMs < floor) return null;
  return { key: `${project.data?.freshRunStartedAt || start}:${imageJobId}`, imageJobId };
}

/**
 * Whether a studio node has downloadable artifacts worth previewing (even if
 * status is failed/ready after heal or a partial clothing fan-out).
 * @param {object} [node]
 */
export function nodeHasStudioArtifact(node) {
  if (!node) return false;
  if (node.kind === 'text_to_image' || node.kind === 'image_edit') {
    return (
      Boolean(node.data?.imageUrl) ||
      (Array.isArray(node.data?.views) && node.data.views.some((v) => v?.imageUrl))
    );
  }
  if (node.kind === 'image_to_3d' || node.kind === 'auto_rigging' || node.kind === 'export_asset') {
    return Boolean(node.data?.meshUrl);
  }
  if (node.kind === 'appearance_clothing') {
    const results = node.data?.results;
    return (
      Array.isArray(results) &&
      results.some((r) => r?.traitUrl || r?.meshUrl || r?.imageUrl)
    );
  }
  return false;
}

/**
 * @param {object} [node] appearance_clothing node
 * @returns {{ done: number, total: number, results: object[] }}
 */
export function getClothingProgress(node) {
  const accessories = Array.isArray(node?.data?.accessories) ? node.data.accessories : [];
  const raw = Array.isArray(node?.data?.results) ? node.data.results : [];
  const total = accessories.length || raw.length;
  // Prefer accessory-aligned count so orphan hydrate rows do not inflate done/total.
  if (accessories.length > 0) {
    const done = accessories.filter((acc) =>
      clothingResultHasTrait(findClothingResultForAccessory(raw, acc, null)),
    ).length;
    return { done, total, results: raw };
  }
  const done = raw.filter((r) => clothingResultHasTrait(r)).length;
  return { done, total, results: raw };
}

/**
 * Status label for graph/kanban when artifacts exist but node.status is stale.
 * @param {object} [node]
 */
export function getStudioNodeDisplayStatus(node) {
  if (!node) return 'idle';
  if (node.status === 'running') return 'running';
  if (node.status === 'completed') return 'completed';
  if (node.kind === 'appearance_clothing') {
    const { done, total } = getClothingProgress(node);
    if (done > 0 && total > 0 && done < total) return 'partial';
    if (done > 0 && done >= total) return 'completed';
  }
  if (nodeHasStudioArtifact(node)) return 'completed';
  if (node.status === 'failed') return 'failed';
  return node.status || 'idle';
}

/**
 * Whether a node counts as finished for edge solid/pending styling.
 */
export function isStudioNodeSatisfied(node) {
  if (!node) return false;
  if (node.status === 'completed') return true;
  if (node.kind === 'text_prompt') {
    return Boolean(node.data?.prompt?.trim()) || node.status === 'ready';
  }
  if (node.kind === 'export_asset') {
    return Boolean(node.data?.meshUrl);
  }
  if (node.kind === 'appearance_clothing') {
    const { done, total } = getClothingProgress(node);
    if (total > 0) return done >= total;
    return done > 0;
  }
  if (nodeHasStudioArtifact(node)) return true;
  return false;
}

/**
 * Completed path stays solid; incomplete workflow ahead is dashed + animated.
 * An edge is "done" when both ends are satisfied (prompt ready / stage completed / export has mesh).
 */
export function isStudioEdgePending(project, edge) {
  const source = project.nodes.find((n) => n.id === edge.source);
  const target = project.nodes.find((n) => n.id === edge.target);
  if (!source || !target) return true;
  return !(isStudioNodeSatisfied(source) && isStudioNodeSatisfied(target));
}

export function toReactFlowElements(
  project,
  {
    apiEndpoint,
    running,
    onRerunClothing,
    onClothingEditPromptChange,
    onClothingLockChange,
    onClothingImageUpload,
    onBuildCombinedOutfit,
    onImageLockChange,
    onImageUpload,
    onRerunImage,
    onGarbedLockChange,
    onGarbedUpload,
    onRerunGarbed,
  } = {},
) {
  const creatureMotion = projectIsCreatureMotion(project);
  const subjectPrompt = String(
    project.nodes.find((n) => n.kind === 'text_prompt')?.data?.prompt ||
      project.nodes.find((n) => n.kind === 'text_to_image')?.data?.prompt ||
      project.name ||
      '',
  ).trim();
  const nodes = project.nodes.map((n) => ({
    id: n.id,
    type: 'studio',
    position: n.position || { x: 0, y: 0 },
    style:
      n.kind === 'appearance_clothing'
        ? (() => {
            const resultCount = Array.isArray(n.data?.results) ? n.data.results.length : 0;
            const accessoryCount = Array.isArray(n.data?.accessories)
              ? n.data.accessories.length
              : 0;
            const garmentCount = Math.max(resultCount, accessoryCount, 1);
            const cols = Math.min(5, garmentCount);
            // Fit up to five cards across (compact column width ~152px + gap).
            return { width: Math.min(980, 36 + cols * 168) };
          })()
        : n.kind === 'auto_rigging' || n.kind === 'image_to_3d'
          ? { width: 260 }
          : n.kind === 'text_to_image'
            ? { width: 280 }
            : undefined,
    data: {
      kind: n.kind,
      label: n.label,
      stage:
        n.kind === 'image_to_3d' && creatureMotion
          ? 'mesh'
          : n.stage,
      status: n.status,
      displayStatus: getStudioNodeDisplayStatus(n),
      payload: n.data,
      apiEndpoint: apiEndpoint || '',
      statusMessage: n.data?.statusMessage || '',
      timingLine: formatStudioNodeTiming(n),
      clothingProgress:
        n.kind === 'appearance_clothing' ? getClothingProgress(n) : null,
      running: Boolean(running),
      creatureMotion,
      previewLabel:
        n.kind === 'auto_rigging' || n.kind === 'image_to_3d'
          ? formatStudioPreviewLabel({
              objectName: n.data?.objectName,
              prompt: subjectPrompt,
              projectName: project.name,
              role:
                n.kind === 'auto_rigging'
                  ? 'rig'
                  : creatureMotion
                    ? 'mesh'
                    : 'mesh',
            })
          : n.kind === 'text_to_image'
            ? formatStudioPreviewLabel({
                objectName: n.data?.objectName,
                prompt: subjectPrompt,
                projectName: project.name,
                role: 'image',
              })
            : null,
      onRerunClothing:
        n.kind === 'appearance_clothing' && typeof onRerunClothing === 'function'
          ? onRerunClothing
          : undefined,
      onClothingEditPromptChange:
        n.kind === 'appearance_clothing' &&
        typeof onClothingEditPromptChange === 'function'
          ? onClothingEditPromptChange
          : undefined,
      onClothingLockChange:
        n.kind === 'appearance_clothing' && typeof onClothingLockChange === 'function'
          ? onClothingLockChange
          : undefined,
      onClothingImageUpload:
        n.kind === 'appearance_clothing' && typeof onClothingImageUpload === 'function'
          ? onClothingImageUpload
          : undefined,
      onBuildCombinedOutfit:
        n.kind === 'export_asset' && typeof onBuildCombinedOutfit === 'function'
          ? onBuildCombinedOutfit
          : undefined,
      onImageLockChange:
        n.kind === 'text_to_image' && typeof onImageLockChange === 'function'
          ? onImageLockChange
          : undefined,
      onImageUpload:
        n.kind === 'text_to_image' && typeof onImageUpload === 'function'
          ? onImageUpload
          : undefined,
      onRerunImage:
        n.kind === 'text_to_image' && typeof onRerunImage === 'function'
          ? onRerunImage
          : undefined,
      onGarbedLockChange:
        n.kind === 'text_to_image' &&
        getStudioTemplate(project.templateId)?.includeClothing &&
        typeof onGarbedLockChange === 'function'
          ? onGarbedLockChange
          : undefined,
      onGarbedUpload:
        n.kind === 'text_to_image' &&
        getStudioTemplate(project.templateId)?.includeClothing &&
        typeof onGarbedUpload === 'function'
          ? onGarbedUpload
          : undefined,
      onRerunGarbed:
        n.kind === 'text_to_image' &&
        getStudioTemplate(project.templateId)?.includeClothing &&
        typeof onRerunGarbed === 'function'
          ? onRerunGarbed
          : undefined,
      clothingAccessories:
        n.kind === 'appearance_clothing' ? n.data?.accessories || [] : undefined,
      garbedImageUrl:
        n.kind === 'appearance_clothing'
          ? project.nodes.find((node) => node.kind === 'text_to_image')?.data?.garbedImageUrl || null
          : undefined,
    },
  }));
  const edges = project.edges.map((e) => {
    const pending = isStudioEdgePending(project, e);
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle || undefined,
      targetHandle: e.targetHandle || undefined,
      type: 'smoothstep',
      animated: pending,
      className: pending ? 'studio-edge-pending' : 'studio-edge-done',
      style: pending
        ? {
            stroke: '#3d8bfd',
            strokeWidth: 2.25,
            strokeDasharray: '6 4',
          }
        : {
            stroke: '#5a6a82',
            strokeWidth: 2,
            strokeDasharray: 'none',
          },
    };
  });
  return { nodes, edges };
}

/** Creature / animal pipelines use user-facing "Creature Template" instead of plain "Mesh". */
export function projectIsCreatureMotion(project) {
  if (!project?.nodes) return false;
  const image = project.nodes.find((n) => n.kind === 'text_to_image');
  if (image?.data?.promptOptions?.creature_rig_ready) return true;
  const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
  const mode = String(rig?.data?.rigMode || rig?.data?.modelPreference || '').toLowerCase();
  return mode.includes('creature');
}

/** Ensure older localStorage projects map to the selectable template catalog. */
export function migrateStudioProject(project) {
  if (!project?.nodes) return project;
  let next = recoverInterruptedStudioNodes({ ...project });

  if (!next.templateId || next.templateId === 'krea_trellis') {
    const imageNode = next.nodes.find((n) => n.kind === 'text_to_image');
    const looksMultiview = Boolean(imageNode?.data?.promptOptions?.all_orthographic_views);
    next = {
      ...next,
      templateId: looksMultiview ? 'krea_trellis_multiview' : 'krea_trellis2',
    };
  }

  if (STUDIO_TEMPLATE_ID_ALIASES[next.templateId]) {
    next = {
      ...next,
      templateId: STUDIO_TEMPLATE_ID_ALIASES[next.templateId],
    };
  }

  const template = getStudioTemplate(next.templateId);
  const imageNode = next.nodes.find((n) => n.kind === 'text_to_image');
  if (imageNode && !imageNode.data?.promptOptions) {
    next = updateNode(next, imageNode.id, {
      data: {
        promptOptions: { ...template.promptOptions },
        modelPreference: imageNode.data?.modelPreference || template.imageModel,
      },
    });
  } else if (
    next.templateId === 'krea_composable_avatar_body' &&
    imageNode &&
    !imageNode.data?.promptOptions?.headless_body
  ) {
    next = updateNode(next, imageNode.id, {
      data: {
        promptOptions: normalizeTextToImagePromptOptions({
          ...STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
          ...(imageNode.data?.promptOptions || {}),
        }),
      },
    });
  }

  const meshNode = next.nodes.find((n) => n.kind === 'image_to_3d');
  if (meshNode && template.meshModel) {
    const currentMesh = meshNode.data?.modelPreference;
    const upgradeLegacyMultiview =
      next.templateId === 'krea_trellis_multiview' &&
      currentMesh === 'trellis_image_to_textured_mesh';
    const upgradeTrellis2ToPixel3dDefault =
      template.meshModel === 'pixal3d_image_to_textured_mesh' &&
      currentMesh === 'trellis2_image_to_textured_mesh';
    if (!currentMesh || upgradeLegacyMultiview || upgradeTrellis2ToPixel3dDefault) {
      next = updateNode(next, meshNode.id, {
        data: { modelPreference: template.meshModel },
      });
    }
  }

  // Keep body auto-rig node aligned with the selected Studio template
  // (Body+Cloth must stay on UniRig template_wrap, not SkinTokens full).
  const existingRig = next.nodes.find((n) => n.kind === 'auto_rigging');
  if (existingRig && template.bodyRigMode) {
    const needsSync =
      existingRig.data?.rigMode !== template.bodyRigMode ||
      existingRig.data?.modelPreference !== template.bodyRigModel;
    if (needsSync) {
      next = updateNode(next, existingRig.id, {
        label:
          template.bodyRigMode === AUTO_RIG_MODES.TEMPLATE_WRAP
            ? 'Wrap Auto Rig'
            : STUDIO_NODE_KINDS.auto_rigging.label,
        data: {
          rigMode: template.bodyRigMode,
          modelPreference: template.bodyRigModel,
          humanoidTemplateId:
            template.bodyRigMode === AUTO_RIG_MODES.TEMPLATE ||
            template.bodyRigMode === AUTO_RIG_MODES.TEMPLATE_WRAP
              ? existingRig.data?.humanoidTemplateId || DEFAULT_HUMANOID_TEMPLATE_ID
              : undefined,
        },
      });
    }
  }

  // Older projects: insert Auto Rigging between mesh and export.
  if (!next.nodes.some((n) => n.kind === 'auto_rigging')) {
    const exportNode = next.nodes.find((n) => n.kind === 'export_asset');
    const mesh = next.nodes.find((n) => n.kind === 'image_to_3d');
    if (mesh && exportNode) {
      const rigNode = {
        id: newId('n'),
        kind: 'auto_rigging',
        label: STUDIO_NODE_KINDS.auto_rigging.label,
        stage: 'rig',
        status: 'idle',
        data: {
          modelPreference: STUDIO_NODE_KINDS.auto_rigging.defaultModel,
          rigMode: 'full',
          taskId: null,
          meshUrl: null,
          objectName: next.name || mesh.data?.objectName || 'studio_asset',
        },
        position: getStudioGraphNodePosition('auto_rigging', {
          includeImageEdit: Boolean(getStudioTemplate(next.templateId)?.includeImageEdit),
          includeClothing: next.nodes.some((n) => n.kind === 'appearance_clothing'),
        }),
      };
      next = {
        ...next,
        nodes: [
          ...next.nodes.filter((n) => n.id !== exportNode.id),
          rigNode,
          exportNode,
        ],
        edges: [
          ...next.edges.filter(
            (e) => !(e.source === mesh.id && e.target === exportNode.id),
          ),
          { id: newId('e'), source: mesh.id, target: rigNode.id },
          { id: newId('e'), source: rigNode.id, target: exportNode.id },
        ],
      };
    }
  }

  return healStudioGraphLayout(next);
}
export function groupNodesByStage(project) {
  const groups = STUDIO_STAGES.map((stage) => ({
    ...stage,
    nodes: project.nodes.filter((n) => n.stage === stage.id),
  }));
  return groups;
}

/** Linear run order for the locked template (topological by edges). */
export function getRunnablePipelineOrder(project) {
  const kindOrder = [
    'text_to_image',
    'image_edit',
    'image_to_3d',
    'auto_rigging',
    'appearance_clothing',
  ];
  return kindOrder
    .map((kind) => project.nodes.find((n) => n.kind === kind))
    .filter(Boolean);
}

const STORAGE_KEY = 'opennexus.studio.project.v1';
const WORKSPACE_STORAGE_KEY = 'opennexus.studio.workspaces.v2';

export function saveProjectToStorage(project) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    return true;
  } catch {
    return false;
  }
}

export function loadProjectFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.nodes || !parsed?.edges) return null;
    return migrateStudioProject(parsed);
  } catch {
    return null;
  }
}

function newWorkspaceId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `ws_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `ws_${Date.now().toString(36)}`;
}

/**
 * @param {object} [project]
 * @param {{ name?: string }} [opts]
 */
export function createStudioWorkspace(project, opts = {}) {
  const id = newWorkspaceId();
  const nameHint =
    typeof opts.name === 'string' && opts.name.trim() ? opts.name.trim() : '';
  const jobTabName = /^Job\s+\d+$/i.test(nameHint);
  let proj = migrateStudioProject(
    project ||
      createStudioProject(DEFAULT_STUDIO_TEMPLATE_ID, {
        ...(nameHint && !jobTabName ? { projectName: nameHint } : {}),
      }),
  );
  proj = bindProjectToWorkspace(proj, id);
  return {
    id,
    name: nameHint || proj.name || 'Workspace',
    project: recoverInterruptedStudioNodes(proj),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Next unused workspace/job tab name (`Job 2`, `Job 3`, …).
 * @param {Iterable<string>} existingNames
 * @param {string} [baseName]
 * @returns {string}
 */
export function uniqueStudioWorkspaceName(existingNames, baseName = 'Job') {
  const base = String(baseName || 'Job').trim() || 'Job';
  const taken = new Set(
    [...(existingNames || [])].map((n) => String(n || '').trim()).filter(Boolean),
  );
  if (!taken.has(base) && base !== 'Job') return base;
  let i = base === 'Job' ? 1 : 2;
  const prefix = base === 'Job' ? 'Job' : base;
  if (prefix === 'Job') {
    i = 1;
    while (taken.has(`Job ${i}`)) i += 1;
    return `Job ${i}`;
  }
  if (!taken.has(prefix)) return prefix;
  i = 2;
  while (taken.has(`${prefix} ${i}`)) i += 1;
  return `${prefix} ${i}`;
}

/**
 * @returns {{ activeId: string, workspaces: object[] }}
 */
export function createDefaultWorkspaceStore() {
  const ws = createStudioWorkspace();
  return { activeId: ws.id, workspaces: [ws] };
}

/**
 * Load multi-workspace store; migrates legacy single-project key.
 * @returns {{ activeId: string, workspaces: object[] }}
 */
export function loadWorkspaceStore() {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.workspaces?.length && parsed.activeId) {
        return {
          activeId: parsed.activeId,
          workspaces: parsed.workspaces.map((w) => ({
            ...w,
            project: recoverInterruptedStudioNodes(
              migrateStudioProject(bindProjectToWorkspace(w.project, w.id)),
            ),
            name: w.name || w.project?.name || 'Workspace',
          })),
        };
      }
    }
  } catch {
    // fall through
  }

  const legacy = loadProjectFromStorage();
  if (legacy) {
    const ws = createStudioWorkspace(legacy, { name: legacy.name });
    const store = { activeId: ws.id, workspaces: [ws] };
    saveWorkspaceStore(store);
    return store;
  }
  return createDefaultWorkspaceStore();
}

/**
 * @param {{ activeId: string, workspaces: object[] }} store
 */
export function saveWorkspaceStore(store) {
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(store));
    // Keep legacy key as the active project for older readers.
    const active = store.workspaces.find((w) => w.id === store.activeId);
    if (active?.project) saveProjectToStorage(active.project);
    try {
      // Cross-device Clothing Studio graph (jobIds/prompts only — see labContinuity).
      import('./labContinuity.js').then(
        ({
          isApplyingLabContinuity,
          publishLabContinuity,
          stripClothingWorkspacesForContinuity,
        }) => {
          if (isApplyingLabContinuity()) return;
          const clothing = stripClothingWorkspacesForContinuity(store);
          if (clothing) publishLabContinuity({ clothing, route: '/studio' });
        },
      );
    } catch {
      /* ignore */
    }
    return true;
  } catch {
    return false;
  }
}

export function getActiveWorkspace(store) {
  if (!store?.workspaces?.length) return null;
  return (
    store.workspaces.find((w) => w.id === store.activeId) || store.workspaces[0]
  );
}

/**
 * @param {{ activeId: string, workspaces: object[] }} store
 * @param {string} workspaceId
 * @param {object|((project: object) => object)} projectOrUpdater
 */
export function updateWorkspaceProject(store, workspaceId, projectOrUpdater) {
  const workspaces = store.workspaces.map((w) => {
    if (w.id !== workspaceId) return w;
    const nextProject =
      typeof projectOrUpdater === 'function'
        ? projectOrUpdater(w.project)
        : projectOrUpdater;
    const bound = bindProjectToWorkspace(nextProject, workspaceId);
    return {
      ...w,
      project: bound,
      name: bound?.name || w.name,
    };
  });
  return { ...store, workspaces };
}
