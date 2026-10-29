import React from 'react';
import { useTask } from '../../context/TaskContext';
import TaskMeshPreview from '../TaskMeshPreview.jsx';
import StudioAuthenticatedThumb from './StudioAuthenticatedThumb.jsx';
import {
  clothingCardPromptName,
  findClothingAccessoryIndex,
  getClothingProgress,
  nodeHasStudioArtifact,
  formatStudioNodeTiming,
  formatStudioGarbedTiming,
} from '../../library/studioGraph.js';
import { rigCardPreviewUrl } from '../../library/taskModelUrl.js';
import {
  listStudioClothingCardItems,
  studioGarmentCardImageUrl,
  resolveStudioCombinedOutfit,
  resolveStudioPreviewImageUrl,
  resolveStudioPreviewMeshUrl,
  studioPreviewMeshIsRigged,
  studioImageUrlThatLoads,
} from '../../library/studioCardPreview.js';
import { buildMainAppLoadMeshHref } from '../../library/studioCombinedOutfit.js';
import StudioImageCardActions from './StudioImageCardActions.jsx';
import { studioImageDropHandlers } from '../../library/studioUploadStore.js';
import { formatTaskTimestamp, formatStudioPreviewLabel } from '../../library/taskPersistence.js';

function StudioMeshFileButton({ running, accept, title, label, onFile }) {
  if (typeof onFile !== 'function') return null;
  return (
    <>
      <button
        type="button"
        className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
        disabled={running}
        onClick={(e) => e.currentTarget.nextElementSibling?.click()}
        title={title}
      >
        {label}
      </button>
      <input
        type="file"
        accept={accept}
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </>
  );
}

/**
 * Stage result previews for Studio (mesh / auto-rig bones / clothing).
 *
 * @param {{
 *   project: object,
 *   apiEndpoint: string,
 *   running?: boolean,
 *   onRerunStage?: (mode: 'image'|'mesh'|'rig') => void,
 *   onImageLockChange?: (locked: boolean) => void,
 *   onImageUpload?: (file: File) => void,
 *   onRerunGarbed?: () => void,
 *   onGarbedLockChange?: (locked: boolean) => void,
 *   onGarbedUpload?: (file: File) => void,
 *   onRerunClothing?: (accessoryIndex: number) => void,
 *   onClothingEditPromptChange?: (accessoryIndex: number, text: string) => void,
 *   onClothingLockChange?: (accessoryIndex: number, locked: boolean) => void,
 *   onClothingImageUpload?: (accessoryIndex: number, file: File) => void,
 *   onMeshLockChange?: (locked: boolean) => void,
 *   onMeshUpload?: (file: File) => void,
 *   onRigLockChange?: (locked: boolean) => void,
 *   onRigUpload?: (file: File) => void,
 *   onBuildCombinedOutfit?: () => void,
 * }} props
 */
export default function StudioStagePreviews({
  project,
  apiEndpoint,
  running = false,
  onRerunStage,
  onImageLockChange,
  onImageUpload,
  onRerunGarbed,
  onGarbedLockChange,
  onGarbedUpload,
  onRerunClothing,
  onClothingEditPromptChange,
  onClothingLockChange,
  onClothingImageUpload,
  onBuildCombinedOutfit,
  onMeshLockChange,
  onMeshUpload,
  onRigLockChange,
  onRigUpload,
}) {
  const { getAllTasks } = useTask();
  const tasks = typeof getAllTasks === 'function' ? getAllTasks() : [];
  if (!project?.nodes) return null;

  const imageNode = project.nodes.find((n) => n.kind === 'text_to_image');
  const editNode = project.nodes.find((n) => n.kind === 'image_edit');
  const meshNode = project.nodes.find((n) => n.kind === 'image_to_3d');
  const rigNode = project.nodes.find((n) => n.kind === 'auto_rigging');
  const clothingNode = project.nodes.find((n) => n.kind === 'appearance_clothing');
  const promptNode = project.nodes.find((n) => n.kind === 'text_prompt');
  const isComposable = project.templateId === 'krea_composable_avatar_body';
  const subjectPrompt = String(
    promptNode?.data?.prompt || imageNode?.data?.prompt || project.name || '',
  ).trim();
  const previewLabelFor = (node, role) =>
    formatStudioPreviewLabel({
      objectName: node?.data?.objectName,
      prompt: subjectPrompt,
      projectName: project.name,
      role,
    });

  const storedGarbedImageUrl = imageNode?.data?.garbedImageUrl || null;
  const imageUrl = studioImageUrlThatLoads(resolveStudioPreviewImageUrl(imageNode?.data), { tasks });
  const garbedImageUrl = studioImageUrlThatLoads(storedGarbedImageUrl, { tasks });
  const editImageUrl = studioImageUrlThatLoads(resolveStudioPreviewImageUrl(editNode?.data), { tasks });
  const meshUrl = resolveStudioPreviewMeshUrl(meshNode?.data);
  const rigUrl = resolveStudioPreviewMeshUrl(rigNode?.data);
  const rigPreviewUrl = rigCardPreviewUrl(rigUrl) || rigUrl;
  const exportNode = project.nodes.find((n) => n.kind === 'export_asset');
  // Shared rule: an older run's outfit is hidden (Run full pipeline clears the rig card).
  const {
    outfit: combinedOutfit,
    url: combinedOutfitUrl,
    error: combinedOutfitError,
    stale: combinedOutfitStale,
  } = resolveStudioCombinedOutfit(project);
  // Main app handoff: the combined VRM (body + head + every piece); body VRM until merged.
  const viewportHref = buildMainAppLoadMeshHref(combinedOutfitUrl || rigUrl);
  const clothingProgress = clothingNode ? getClothingProgress(clothingNode) : null;
  const clothingResults = clothingProgress?.results?.length ? clothingProgress.results : [];
  const clothingAccessories = clothingNode?.data?.accessories || [];

  const completedNodes = project.nodes.filter((n) => nodeHasStudioArtifact(n));
  const showPipelineSummary = completedNodes.length > 0;

  const hasClothingCards =
    clothingResults.length > 0 || (isComposable && clothingAccessories.length > 0);

  if (
    !isComposable &&
    !imageUrl &&
    !garbedImageUrl &&
    !editImageUrl &&
    !meshUrl &&
    !rigUrl &&
    !hasClothingCards
  ) {
    return null;
  }

  return (
    <section className="studio-stage-previews" aria-label="Stage 3D previews">
      {showPipelineSummary ? (
        <div className="studio-pipeline-complete-strip" aria-label="Completed pipeline nodes">
          <span className="studio-pipeline-complete-label">Completed stages</span>
          <ul className="studio-pipeline-complete-list">
            {project.nodes
              .filter((n) => n.kind !== 'text_prompt')
              .map((node) => {
                const has = nodeHasStudioArtifact(node);
                const partial =
                  node.kind === 'appearance_clothing' &&
                  clothingProgress &&
                  clothingProgress.total > 0 &&
                  clothingProgress.done > 0 &&
                  clothingProgress.done < clothingProgress.total;
                const label =
                  node.kind === 'appearance_clothing' && clothingProgress?.total
                    ? `${node.label} (${clothingProgress.done}/${clothingProgress.total})`
                    : node.label;
                return (
                  <li
                    key={node.id}
                    className={`studio-pipeline-complete-chip ${has ? 'is-done' : ''} ${partial ? 'is-partial' : ''}`}
                  >
                    <span className="studio-pipeline-complete-chip-stage">{node.stage}</span>
                    {label}
                  </li>
                );
              })}
          </ul>
        </div>
      ) : null}

      {(imageUrl || (isComposable && imageNode)) ? (
        <div className="studio-stage-preview-card">
          <header className="studio-stage-preview-header">
            <h2>Text to Image</h2>
            <span>
              {isComposable ? 'Review image (nude body)' : 'Review image'}
              {imageNode?.data?.locked ? ' · Locked' : ''}
            </span>
            <StudioImageCardActions
              running={running}
              locked={Boolean(imageNode?.data?.locked)}
              onUpload={onImageUpload}
              onLockChange={onImageLockChange}
              onRerun={onRerunStage ? () => onRerunStage('image') : undefined}
              rerunTitle="Re-run text-to-image for this stage"
              uploadTitle="Upload a picture for this card. The next run uses this picture."
            />
          </header>
          {formatStudioNodeTiming(imageNode) ? (
            <p className="studio-node-timing">{formatStudioNodeTiming(imageNode)}</p>
          ) : null}
          {imageUrl ? (
            <StudioAuthenticatedThumb
              imageUrl={imageUrl}
              apiEndpoint={apiEndpoint}
              label={previewLabelFor(imageNode, 'image')}
            />
          ) : (
            <p className="studio-clothing-preview-missing">No image yet</p>
          )}
        </div>
      ) : null}

      {isComposable && imageNode ? (
        <div
          className="studio-stage-preview-card"
          data-no-drag-scroll
          {...studioImageDropHandlers(onGarbedUpload)}
        >
          <header className="studio-stage-preview-header">
            <h2>Generated Image Fully Clothed Preview</h2>
            <span>
              Source for each clothing piece
              {imageNode?.data?.garbedLocked ? ' · Locked' : ''}
            </span>
            <StudioImageCardActions
              running={running}
              locked={Boolean(imageNode?.data?.garbedLocked)}
              onUpload={onGarbedUpload}
              onLockChange={onGarbedLockChange}
              onRerun={onRerunGarbed}
              rerunTitle="Re-run the fully clothed preview"
              uploadTitle="Upload a picture for the fully clothed preview. Clothing uses this picture."
            />
          </header>
          {formatStudioGarbedTiming(imageNode) ? (
            <p className="studio-node-timing">{formatStudioGarbedTiming(imageNode)}</p>
          ) : null}
          {garbedImageUrl ? (
            <StudioAuthenticatedThumb
              imageUrl={garbedImageUrl}
              apiEndpoint={apiEndpoint}
              label={previewLabelFor(imageNode, 'garbed')}
            />
          ) : (
            <p className="studio-field-hint">
              {imageNode?.data?.garbedStatusMessage ||
                'Clothed preview pending after nude body completes'}
            </p>
          )}
        </div>
      ) : null}

      {editImageUrl ? (
        <div className="studio-stage-preview-card">
          <header className="studio-stage-preview-header">
            <h2>Edit Image</h2>
            <span>{editNode?.data?.skipped ? 'Passthrough' : 'Edited image'}</span>
          </header>
          {formatStudioNodeTiming(editNode) ? (
            <p className="studio-node-timing">{formatStudioNodeTiming(editNode)}</p>
          ) : null}
          <StudioAuthenticatedThumb
            imageUrl={editImageUrl}
            apiEndpoint={apiEndpoint}
            label={previewLabelFor(editNode, 'edit')}
          />
        </div>
      ) : null}

      {(meshUrl || (isComposable && meshNode)) ? (
        <div className="studio-stage-preview-card">
          <header className="studio-stage-preview-header">
            <h2>Image to 3D Mesh</h2>
            <span>
              Textured mesh preview
              {meshNode?.data?.locked ? ' · Locked' : ''}
            </span>
            <StudioMeshFileButton
              running={running}
              accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
              title="Upload a 3D mesh that has no rig."
              label="Upload 3D mesh"
              onFile={onMeshUpload}
            />
            {typeof onMeshLockChange === 'function' ? (
              <button
                type="button"
                className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
                disabled={running}
                aria-pressed={Boolean(meshNode?.data?.locked)}
                onClick={() => onMeshLockChange(!meshNode?.data?.locked)}
                title={
                  meshNode?.data?.locked
                    ? 'Unlock this card so the next run generates it'
                    : 'Lock this card. A full run, continue, or re-run skips it when a mesh is already here.'
                }
              >
                {meshNode?.data?.locked ? 'Locked' : 'Lock'}
              </button>
            ) : null}
            {onRerunStage ? (
              <button
                type="button"
                className="studio-btn ghost studio-rerun-btn"
                disabled={running}
                onClick={() => onRerunStage('mesh')}
                title="Re-run textured mesh from the current image"
              >
                Re-run
              </button>
            ) : null}
          </header>
          {formatStudioNodeTiming(meshNode) ? (
            <p className="studio-node-timing">{formatStudioNodeTiming(meshNode)}</p>
          ) : null}
          {meshUrl ? (
            <TaskMeshPreview
              className="studio-stage-preview-viewer"
              meshUrl={meshUrl}
              apiEndpoint={apiEndpoint}
              label={previewLabelFor(meshNode, 'mesh')}
            />
          ) : (
            <p className="studio-clothing-preview-missing">No mesh yet</p>
          )}
        </div>
      ) : null}

      {(rigUrl || (isComposable && rigNode)) ? (
        <div className="studio-stage-preview-card">
          <header className="studio-stage-preview-header">
            <h2>Auto Rig</h2>
            <span>
              Bone view of rigged mesh
              {rigNode?.data?.locked ? ' · Locked' : ''}
            </span>
            <StudioMeshFileButton
              running={running}
              accept=".vrm,.glb,.gltf,model/gltf-binary,model/gltf+json"
              title="Upload a bone rig. A mesh without bones is refused."
              label="Upload bone rig"
              onFile={onRigUpload}
            />
            {typeof onRigLockChange === 'function' ? (
              <button
                type="button"
                className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
                disabled={running}
                aria-pressed={Boolean(rigNode?.data?.locked)}
                onClick={() => onRigLockChange(!rigNode?.data?.locked)}
                title={
                  rigNode?.data?.locked
                    ? 'Unlock this card so the next run generates it'
                    : 'Lock this card. A full run, continue, or re-run skips it when a rig is already here.'
                }
              >
                {rigNode?.data?.locked ? 'Locked' : 'Lock'}
              </button>
            ) : null}
            <button
              type="button"
              className="studio-btn ghost studio-rerun-btn"
              disabled={running || !rigUrl}
              onClick={() => {
                if (viewportHref) window.location.assign(viewportHref);
              }}
              title={
                combinedOutfitUrl
                  ? 'Open the combined outfit VRM (body + head + all pieces) in the main OpenNexus 3D app'
                  : 'Load this VRM into the main OpenNexus 3D viewport (required for motion)'
              }
            >
              Open in viewport
            </button>
            {onRerunStage ? (
              <button
                type="button"
                className="studio-btn ghost studio-rerun-btn"
                disabled={running}
                onClick={() => onRerunStage('rig')}
                title="Re-run body auto-rig (and pending clothing)"
              >
                Re-run
              </button>
            ) : null}
          </header>
          {formatStudioNodeTiming(rigNode) ? (
            <p className="studio-node-timing">{formatStudioNodeTiming(rigNode)}</p>
          ) : null}
          {rigPreviewUrl ? (
            <TaskMeshPreview
              className="studio-stage-preview-viewer"
              meshUrl={rigPreviewUrl}
              apiEndpoint={apiEndpoint}
              label={previewLabelFor(rigNode, 'rig')}
              boneToggle
              defaultShowBones
            />
          ) : (
            <p className="studio-clothing-preview-missing">Not rigged yet</p>
          )}
        </div>
      ) : null}

      {hasClothingCards ? (
        <div className="studio-stage-preview-card studio-stage-preview-card--clothing">
          <header className="studio-stage-preview-header">
            <h2>Clothing</h2>
            <span>
              {clothingProgress?.total
                ? `${clothingProgress.done}/${clothingProgress.total} rigged garments`
                : garbedImageUrl
                  ? 'Each piece is split from the fully clothed preview'
                  : 'Rigged garment per slot — Mage Edit then Re-run'}
            </span>
          </header>
          {formatStudioNodeTiming(clothingNode) ? (
            <p className="studio-node-timing">{formatStudioNodeTiming(clothingNode)}</p>
          ) : null}
          <div className="studio-clothing-preview-grid">
            {listStudioClothingCardItems(clothingResults, clothingAccessories).map((item, index) => {
              const accessoryIndex = findClothingAccessoryIndex(project, item);
              const resolvedIndex = accessoryIndex >= 0 ? accessoryIndex : index;
              const acc = clothingAccessories[resolvedIndex] || null;
              const editPrompt = typeof acc?.editPrompt === 'string' ? acc.editPrompt : '';
              const cardLocked = Boolean(acc?.locked);
              const canRerun =
                typeof onRerunClothing === 'function' &&
                resolvedIndex >= 0 &&
                Boolean(acc);
              const previewUrl = resolveStudioPreviewMeshUrl(item);
              const itemImageUrl = studioImageUrlThatLoads(
                studioGarmentCardImageUrl(item, storedGarbedImageUrl),
                { label: item.label, tasks },
              );
              const cardName =
                clothingCardPromptName(acc, item) || item.appearance_slot || 'Clothing';
              const viewportHrefForPiece = buildMainAppLoadMeshHref(previewUrl);
              return (
                <article
                  key={`${item.objectName || item.label || 'garment'}_${index}`}
                  className="studio-clothing-preview-item"
                >
                  <div className="studio-clothing-preview-meta">
                    <span className="studio-clothing-preview-label">{cardName}</span>
                    <span className="studio-clothing-preview-slot">
                      {item.appearance_slot || 'Chest'}
                      {cardLocked ? ' · Locked' : ''}
                    </span>
                    {item.completedAt ? (
                      <span className="studio-node-timing">
                        Completed {formatTaskTimestamp(item.completedAt)}
                      </span>
                    ) : null}
                  </div>
                  {typeof onClothingEditPromptChange === 'function' && resolvedIndex >= 0 ? (
                    <label className="studio-clothing-mage-field">
                      <span>Mage Edit</span>
                      <textarea
                        rows={2}
                        value={editPrompt}
                        disabled={running}
                        placeholder="e.g. make this jacket longer / change this accessory color"
                        onChange={(e) =>
                          onClothingEditPromptChange(resolvedIndex, e.target.value)
                        }
                      />
                    </label>
                  ) : null}
                  {typeof onClothingImageUpload === 'function' && resolvedIndex >= 0 ? (
                    <>
                      <button
                        type="button"
                        className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
                        disabled={running}
                        onClick={(e) => e.currentTarget.nextElementSibling?.click()}
                        title="Upload a picture for this card. The next run rigs this picture."
                      >
                        Upload image
                      </button>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) onClothingImageUpload(resolvedIndex, file);
                        }}
                      />
                    </>
                  ) : null}
                  {typeof onClothingLockChange === 'function' && resolvedIndex >= 0 ? (
                    <button
                      type="button"
                      className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
                      disabled={running}
                      aria-pressed={cardLocked}
                      onClick={() => onClothingLockChange(resolvedIndex, !cardLocked)}
                      title={
                        cardLocked
                          ? 'Unlock this card so the next run generates it'
                          : 'Lock this card. A full run, continue, or re-run skips it.'
                      }
                    >
                      {cardLocked ? 'Locked' : 'Lock'}
                    </button>
                  ) : null}
                  {viewportHrefForPiece ? (
                    <button
                      type="button"
                      className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
                      onClick={() => window.location.assign(viewportHrefForPiece)}
                      title="Load this rigged garment into the main OpenNexus 3D viewport"
                    >
                      Open in viewport
                    </button>
                  ) : null}
                  {canRerun ? (
                    <button
                      type="button"
                      className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
                      disabled={running || cardLocked}
                      onClick={() => onRerunClothing(resolvedIndex)}
                      title={
                        garbedImageUrl
                          ? 'Split this piece from the fully clothed preview, then mesh and rig'
                          : editPrompt.trim()
                            ? 'Edit this garment image, then remesh + clothing fit'
                            : 'Re-generate this garment (image → mesh → clothing fit)'
                      }
                    >
                      Re-run
                    </button>
                  ) : null}
                  {itemImageUrl ? (
                    <StudioAuthenticatedThumb
                      imageUrl={itemImageUrl}
                      apiEndpoint={apiEndpoint}
                      label="Image"
                    />
                  ) : null}
                  {previewUrl ? (
                    <TaskMeshPreview
                      className="studio-stage-preview-viewer"
                      meshUrl={previewUrl}
                      apiEndpoint={apiEndpoint}
                      label={item.appearance_slot || 'Rigged'}
                      boneToggle
                      defaultShowBones
                      boneSlot={item.appearance_slot || acc?.appearance_slot || ''}
                    />
                  ) : (
                    <p className="studio-clothing-preview-missing">
                      {item.error || 'No mesh URL yet'}
                    </p>
                  )}
                  {previewUrl && !studioPreviewMeshIsRigged(item) ? (
                    <p className="studio-clothing-preview-missing">
                      Not rigged yet: this is the plain mesh, so it has no bones.
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
        </div>
      ) : null}

      {combinedOutfitUrl || combinedOutfitError || clothingNode ? (
        <div className="studio-stage-preview-card studio-combined-outfit-card">
          <header className="studio-stage-preview-header">
            <h2>Combined outfit</h2>
            <span>
              {combinedOutfitError
                ? 'Merge failed'
                : combinedOutfitUrl
                  ? `Body + head + ${(combinedOutfit?.slots || []).length} piece(s) · one VRM 1.0`
                  : 'Not built yet'}
            </span>
            {typeof onBuildCombinedOutfit === 'function' ? (
              <button
                type="button"
                className="studio-btn ghost studio-rerun-btn"
                disabled={running || !(rigNode?.data?.jobId || rigNode?.data?.meshUrl)}
                onClick={() => onBuildCombinedOutfit()}
                title="Build a combined outfit from the rigged pieces already on the cards. The body auto-rig is required. The image-to-3D mesh is not used."
              >
                Build outfit
              </button>
            ) : null}
            {combinedOutfitUrl ? (
              <a className="studio-btn primary studio-rerun-btn" href={buildMainAppLoadMeshHref(combinedOutfitUrl)}>
                Open outfit in viewport
              </a>
            ) : null}
          </header>
          {combinedOutfitError ? (
            <p className="studio-clothing-preview-missing">{combinedOutfitError}</p>
          ) : !combinedOutfitUrl ? (
            <p className="studio-clothing-preview-missing">
              {combinedOutfitStale
                ? 'The last combined outfit was built on an older body rig, so it is hidden. A new one is built at the end of a run, after the body rig and the clothing rig finish on the current body.'
                : 'No combined outfit yet. It is built at the end of a run, after the body rig and the clothing rig finish.'}
            </p>
          ) : (
            <TaskMeshPreview
              className="studio-stage-preview-viewer"
              meshUrl={combinedOutfitUrl}
              apiEndpoint={apiEndpoint}
              label={previewLabelFor(exportNode, 'outfit')}
            />
          )}
        </div>
      ) : null}
    </section>
  );
}
