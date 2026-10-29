import React, { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import { useTask } from '../../context/TaskContext';
import TaskMeshPreview from '../TaskMeshPreview.jsx';
import StudioAuthenticatedThumb from './StudioAuthenticatedThumb.jsx';
import { clothingCardPromptName, nodeHasStudioArtifact, formatStudioNodeTiming } from '../../library/studioGraph.js';
import {
  resolveStudioNodePreviewUrl,
  studioGarmentCardImageUrl,
  resolveStudioPreviewMeshUrl,
  listStudioClothingCardItems,
  studioImageUrlThatLoads,
} from '../../library/studioCardPreview.js';
import { buildMainAppLoadMeshHref } from '../../library/studioCombinedOutfit.js';
import StudioImageCardActions from './StudioImageCardActions.jsx';
import { studioImageDropHandlers } from '../../library/studioUploadStore.js';

const STATUS_CLASS = {
  idle: 'studio-status-idle',
  ready: 'studio-status-ready',
  running: 'studio-status-running',
  completed: 'studio-status-completed',
  partial: 'studio-status-partial',
  failed: 'studio-status-failed',
};

/** Keep long studio object tokens from blowing out the card. */
function shortenStatusMessage(message) {
  const raw = String(message || '').trim();
  if (!raw) return '';
  return raw.replace(/\b([A-Za-z0-9]+(?:_[A-Za-z0-9]+){3,})\b/g, (token) => {
    if (token.length <= 36) return token;
    return `${token.slice(0, 16)}…${token.slice(-12)}`;
  });
}

function StudioFlowNode({ data }) {
  const { getAllTasks } = useTask();
  const tasks = typeof getAllTasks === 'function' ? getAllTasks() : [];
  const status = data?.status || 'idle';
  const displayStatus = data?.displayStatus || status;
  const kind = data?.kind;
  const payload = data?.payload || {};
  const rawPreviewUrl = resolveStudioNodePreviewUrl({ kind, data: payload });
  const nodePreviewUrl =
    kind === 'text_to_image' || kind === 'image_edit'
      ? studioImageUrlThatLoads(rawPreviewUrl, { tasks })
      : rawPreviewUrl;
  const garbedImageUrl = studioImageUrlThatLoads(payload.garbedImageUrl, { tasks });
  const apiEndpoint =
    data?.apiEndpoint || import.meta.env.VITE_API_ENDPOINT || '/__dev_dgx_proxy';
  const statusMessage = payload.statusMessage || data?.statusMessage || '';
  const statusMessageShort = shortenStatusMessage(statusMessage);
  const clothingProgress = data?.clothingProgress;
  const hasArtifact = nodeHasStudioArtifact({
    kind,
    data: payload,
    status,
  });
  const showPreview = hasArtifact && displayStatus !== 'running';
  const clothingAccessories = Array.isArray(data?.clothingAccessories)
    ? data.clothingAccessories
    : [];
  // Keep Mage / garment cards visible while clothing is running (same as stage previews).
  const showClothingCards =
    kind === 'appearance_clothing' &&
    (showPreview || clothingAccessories.length > 0 || Boolean(clothingProgress?.total));

  const statusLabel =
    displayStatus === 'partial' && clothingProgress?.total
      ? `partial · ${clothingProgress.done}/${clothingProgress.total} garments`
      : displayStatus;
  const timingLine = data?.timingLine || formatStudioNodeTiming({ kind, data: payload, status });
  const meshPreviewLabel =
    data?.previewLabel ||
    (kind === 'auto_rigging' ? 'Rigged' : data?.creatureMotion ? 'Creature Template' : 'Mesh');

  return (
    <div
      className={`studio-flow-node studio-flow-node--${kind || 'default'} ${STATUS_CLASS[displayStatus] || STATUS_CLASS[status] || ''}`}
    >
      <Handle type="target" position={Position.Left} id="left" />
      <Handle type="source" position={Position.Right} id="right" />
      {kind === 'auto_rigging' && (
        <Handle type="source" position={Position.Bottom} id="bottom" />
      )}
      {kind === 'export_asset' && (
        <Handle type="target" position={Position.Bottom} id="bottom" />
      )}

      <div className="studio-flow-node-kind">{data?.stage}</div>
      <div className="studio-flow-node-label">{data?.label}</div>
      <div
        className={`studio-flow-node-status ${status === 'running' ? 'is-running' : ''}`}
      >
        {status === 'running' ? (
          <>
            <span className="studio-running-dot" aria-hidden />
            Running
            {statusMessageShort ? (
              <span className="studio-flow-node-status-msg" title={statusMessage}>
                {` · ${statusMessageShort}`}
              </span>
            ) : null}
          </>
        ) : (
          <>
            {statusLabel}
            {statusMessageShort &&
            displayStatus !== 'completed' &&
            displayStatus !== 'partial' ? (
              <span className="studio-flow-node-status-msg" title={statusMessage}>
                {` · ${statusMessageShort}`}
              </span>
            ) : null}
          </>
        )}
      </div>
      {timingLine ? <div className="studio-node-timing">{timingLine}</div> : null}

      {status === 'running' || displayStatus === 'running' ? (
        <div className="studio-flow-node-progress" role="progressbar" aria-valuetext="Job running">
          <div className="studio-flow-node-progress-bar" />
        </div>
      ) : null}

      {kind === 'text_to_image' ? (
        <div className="studio-flow-node-preview nodrag nopan" onClick={(e) => e.stopPropagation()}>
          <StudioImageCardActions
            running={Boolean(data?.running)}
            locked={Boolean(payload.locked)}
            onUpload={data?.onImageUpload}
            onLockChange={data?.onImageLockChange}
            onRerun={data?.onRerunImage}
            rerunTitle="Re-run text-to-image for this stage"
            uploadTitle="Upload a picture for this card. The next run uses this picture."
          />
          {nodePreviewUrl ? (
            <StudioAuthenticatedThumb
              imageUrl={nodePreviewUrl}
              apiEndpoint={apiEndpoint}
              label=""
            />
          ) : (
            <p className="studio-clothing-preview-missing">No image yet</p>
          )}
          {typeof data?.onRerunGarbed === 'function' ? (
            <div
              className="studio-flow-node-clothing-item"
              {...studioImageDropHandlers(data?.onGarbedUpload)}
            >
              <div className="studio-flow-node-clothing-item-label">
                Fully clothed preview
                {payload.garbedLocked ? ' · Locked' : ''}
              </div>
              <StudioImageCardActions
                running={Boolean(data?.running)}
                locked={Boolean(payload.garbedLocked)}
                onUpload={data?.onGarbedUpload}
                onLockChange={data?.onGarbedLockChange}
                onRerun={data?.onRerunGarbed}
                rerunTitle="Re-run the fully clothed preview"
                uploadTitle="Upload a picture for the fully clothed preview. Clothing uses this picture."
              />
              {garbedImageUrl ? (
                <StudioAuthenticatedThumb
                  imageUrl={garbedImageUrl}
                  apiEndpoint={apiEndpoint}
                  label=""
                />
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {kind === 'image_edit' && nodePreviewUrl && showPreview ? (
        <div className="studio-flow-node-preview nodrag nopan" onClick={(e) => e.stopPropagation()}>
          <StudioAuthenticatedThumb
            imageUrl={nodePreviewUrl}
            apiEndpoint={apiEndpoint}
            label={payload.skipped ? 'passthrough' : 'edited'}
          />
        </div>
      ) : null}

      {(kind === 'image_to_3d' || kind === 'auto_rigging') && nodePreviewUrl && showPreview ? (
        <div className="studio-flow-node-preview nodrag nopan" onClick={(e) => e.stopPropagation()}>
          <TaskMeshPreview
            className="studio-node-mesh-preview"
            meshUrl={nodePreviewUrl}
            apiEndpoint={apiEndpoint}
            boneToggle={kind === 'auto_rigging'}
            defaultShowBones={kind === 'auto_rigging'}
            label={meshPreviewLabel}
          />
        </div>
      ) : null}

      {showClothingCards ? (
        <div className="studio-flow-node-clothing-list nodrag nopan">
          {listStudioClothingCardItems(
            Array.isArray(payload.results) ? payload.results : [],
            clothingAccessories,
          ).map((item, index) => {
            const url = resolveStudioPreviewMeshUrl(item);
            const itemImageUrl = studioImageUrlThatLoads(
              studioGarmentCardImageUrl(item, payload.garbedImageUrl),
              { label: item.label, tasks },
            );
            const accessories = clothingAccessories;
            let accessoryIndex = accessories.findIndex(
              (a) =>
                (a.label === item.label && a.appearance_slot === item.appearance_slot) ||
                (item.objectName && a.object_name === item.objectName),
            );
            if (accessoryIndex < 0 && !item.label && item.appearance_slot) {
              const slotHits = accessories
                .map((a, slotIndex) => ({ a, slotIndex }))
                .filter((row) => row.a.appearance_slot === item.appearance_slot);
              if (slotHits.length === 1) accessoryIndex = slotHits[0].slotIndex;
            }
            const resolvedIndex = accessoryIndex >= 0 ? accessoryIndex : index;
            const acc = accessories[resolvedIndex] || null;
            const editPrompt = typeof acc?.editPrompt === 'string' ? acc.editPrompt : '';
            const cardLocked = Boolean(acc?.locked);
            const canRerun =
              typeof data?.onRerunClothing === 'function' &&
              resolvedIndex >= 0 &&
              Boolean(acc);
            const cardName =
              clothingCardPromptName(acc, item) || item.appearance_slot || 'Clothing';
            const viewportHrefForPiece = buildMainAppLoadMeshHref(url);
            return (
              <div
                key={`${item.objectName || item.label || 'garment'}_${index}`}
                className="studio-flow-node-clothing-item"
              >
                <div className="studio-flow-node-clothing-item-label">
                  {cardName}
                  {cardLocked ? ' · Locked' : ''}
                  {typeof data?.onClothingImageUpload === 'function' && resolvedIndex >= 0 ? (
                    <>
                      <button
                        type="button"
                        className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
                        disabled={Boolean(data?.running)}
                        onClick={(e) => {
                          e.stopPropagation();
                          e.currentTarget.nextElementSibling?.click();
                        }}
                        title="Upload a picture for this card. The next run rigs this picture."
                      >
                        Upload image
                      </button>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        style={{ display: 'none' }}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          e.stopPropagation();
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) data.onClothingImageUpload(resolvedIndex, file);
                        }}
                      />
                    </>
                  ) : null}
                  {typeof data?.onClothingLockChange === 'function' && resolvedIndex >= 0 ? (
                    <button
                      type="button"
                      className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
                      disabled={Boolean(data?.running)}
                      aria-pressed={cardLocked}
                      onClick={(e) => {
                        e.stopPropagation();
                        data.onClothingLockChange(resolvedIndex, !cardLocked);
                      }}
                      title={
                        cardLocked
                          ? 'Unlock this card so the next run generates it'
                          : 'Lock this card. A full run, continue, or re-run skips it.'
                      }
                    >
                      {cardLocked ? 'Locked' : 'Lock'}
                    </button>
                  ) : null}
                  {canRerun ? (
                    <button
                      type="button"
                      className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
                      disabled={Boolean(data?.running) || cardLocked}
                      onClick={(e) => {
                        e.stopPropagation();
                        data.onRerunClothing(resolvedIndex);
                      }}
                      title={
                        garbedImageUrl
                          ? 'Split this piece from the fully clothed preview, then mesh and rig'
                          : editPrompt.trim()
                            ? 'Mage Edit this garment image, then remesh + clothing fit'
                            : 'Re-generate this garment'
                      }
                    >
                      Re-run
                    </button>
                  ) : null}
                  {viewportHrefForPiece ? (
                    <button
                      type="button"
                      className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.location.assign(viewportHrefForPiece);
                      }}
                      title="Load this rigged garment into the main OpenNexus 3D viewport"
                    >
                      Open in viewport
                    </button>
                  ) : null}
                </div>
                {typeof data?.onClothingEditPromptChange === 'function' &&
                resolvedIndex >= 0 ? (
                  <label className="studio-clothing-mage-field nodrag nopan">
                    <span>Mage Edit</span>
                    <textarea
                      rows={2}
                      value={editPrompt}
                      disabled={Boolean(data?.running)}
                      placeholder="e.g. longer jacket / change color"
                      onClick={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        e.stopPropagation();
                        data.onClothingEditPromptChange(resolvedIndex, e.target.value);
                      }}
                    />
                  </label>
                ) : null}
                {itemImageUrl ? (
                  <StudioAuthenticatedThumb
                    imageUrl={itemImageUrl}
                    apiEndpoint={apiEndpoint}
                    label="Image"
                  />
                ) : null}
                {url ? (
                  <TaskMeshPreview
                    className="studio-node-mesh-preview"
                    meshUrl={url}
                    apiEndpoint={apiEndpoint}
                    label={item.appearance_slot || 'Rigged'}
                    boneToggle
                    defaultShowBones
                    boneSlot={item.appearance_slot || acc?.appearance_slot || ''}
                  />
                ) : null}
                {!itemImageUrl && !url ? (
                  <div className="studio-flow-node-hint">Pending…</div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default memo(StudioFlowNode);
