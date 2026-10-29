import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TaskProvider, useTask } from '../context/TaskContext';
import { useDragToScroll } from '../hooks/useDragToScroll';
import {
  parseClothingAccessoryLines,
  randomizeStudioClothingText,
} from '../library/appearanceClothing.js';
import StudioClothingAccessoriesEditor from '../components/studio/StudioClothingAccessoriesEditor.jsx';
import {
  createStudioProject,
  applyStudioTemplate,
  createStudioWorkspace,
  clearClothingGarmentResult,
  clearStudioStageCardsForNewRun,
  setStudioFreshRunStart,
  DEFAULT_STUDIO_TEMPLATE_ID,
  getActiveWorkspace,
  getClothingText,
  getHeadJobId,
  getPromptText,
  getEditPrompt,
  getStudioTemplate,
  getTextToImagePromptOptions,
  hydrateStudioProjectFromTasks,
  healStudioWorkspaceChain,
  getStudioInFlightStatusMessage,
  getStudioStickyBannerMessage,
  studioBannerByWorkspace,
  studioStatusClock,
  studioStatusProgressBoard,
  loadWorkspaceStore,
  reconcileStudioChainArtifacts,
  recoverInterruptedStudioNodes,
  migrateStudioProject,
  bindProjectToWorkspace,
  saveWorkspaceStore,
  studioProjectHasInFlightWork,
  studioClothedPreviewOwed,
  setClothingText,
  setFaceSelfieMeta,
  setHeadJobId,
  setHeadSplatUrl,
  setPromptText,
  setEditPrompt,
  setClothingEditPrompt,
  setClothingLocked,
  setClothingUploadedImage,
  setStudioImageLocked,
  setStudioImageUploaded,
  setStudioGarbedLocked,
  setStudioGarbedUploaded,
  setStudioStageLocked,
  setStudioMeshUploaded,
  setStudioRigUploaded,
  clothingAccessoryIsLocked,
  clothingLockedCardSkipsRun,
  jobIdFromArtifactUrl,
  setTextToImagePromptOptions,
  STUDIO_TEMPLATES,
  updateNode,
  updateWorkspaceProject,
  studioAutoContinueMeshAfterImage,
  studioClothedPreviewJobPending,
} from '../library/studioGraph.js';
import { inspectMeshFile, saveStudioUpload } from '../library/studioUploadStore.js';
import { previewTextToImagePrompt } from '../library/textToImagePromptOptions.js';
import { resumeGarbedBodyPreview } from '../library/studioGraphExecutor.js';

/** One clothed-preview start per body image, including a React remount. */
const clothedPreviewKickKeys = new Set();
import { sampleFaceSkinSwatch } from '../library/sampleFaceSkinSwatch.js';
import {
  BODY_CLOTH_STUDIO_PATH,
  BODY_CLOTH_STUDIO_TEMPLATE_ID,
  normalizeHeadTrack,
} from '../library/avatarPipelineCatalog.js';
import { runStudioPipeline } from '../library/studioGraphExecutor.js';
import { resolveTextToImageDownloadUrl } from '../library/taskModelUrl.js';
import { keepLocalClothingSettings, setLabContinuityAdapters, publishLabContinuity } from '../library/labContinuity.js';
import TextToImagePromptOptions from '../components/TextToImagePromptOptions.jsx';
import StudioGraphView from '../components/studio/StudioGraphView.jsx';
import StudioKanbanView from '../components/studio/StudioKanbanView.jsx';
import StudioAuthenticatedThumb from '../components/studio/StudioAuthenticatedThumb.jsx';
import StudioStagePreviews from '../components/studio/StudioStagePreviews.jsx';
import { getStudioRouteVisible } from '../library/studioRouteVisibility.js';
import './StudioPage.css';
import {
  buildMainAppLoadMeshHref,
  collectCombinedOutfitPieces,
  requestCombinedOutfit,
} from '../library/studioCombinedOutfit.js';
import { resolveStudioCombinedOutfit } from '../library/studioCardPreview.js';

function StudioImagePreview({ imageUrl, views, apiEndpoint, label, emptyHint }) {
  const list =
    Array.isArray(views) && views.length > 0
      ? views
      : imageUrl
        ? [{ viewId: 'front', imageUrl }]
        : [];
  if (!list.length) {
    if (!emptyHint) return null;
    return (
      <div className="studio-image-preview studio-image-preview-gallery">
        <div className="studio-image-preview-label">{label || 'Generated image'}</div>
        <p className="studio-field-hint">{emptyHint}</p>
      </div>
    );
  }
  return (
    <div className="studio-image-preview studio-image-preview-gallery">
      <div className="studio-image-preview-label">
        {label ||
          (list.length > 1
            ? `Turnaround (${list.length} views) — review before mesh`
            : 'Generated image (review before mesh)')}
      </div>
      <div className="studio-view-grid">
        {list.map((view) => (
          <StudioAuthenticatedThumb
            key={view.viewId || view.imageUrl}
            imageUrl={view.imageUrl}
            apiEndpoint={apiEndpoint}
            label={view.viewId}
          />
        ))}
      </div>
    </div>
  );
}

function StudioPageInner() {
  const {
    createAndStartTask,
    getTask,
    getAllTasks,
    isConnected,
    getApiEndpoint,
    syncTasksFromApi,
    cancelActiveTasks,
    taskManager,
  } = useTask();
  // TaskContext hands out new function objects on every render. Effects that
  // list them as deps restart on every render (setIsLoading inside a sync),
  // which cancelled the restart heal before it could patch the cards and
  // looped history syncs. Read them through refs instead.
  const syncTasksRef = useRef(syncTasksFromApi);
  syncTasksRef.current = syncTasksFromApi;
  const getAllTasksRef = useRef(getAllTasks);
  getAllTasksRef.current = getAllTasks;
  const [viewMode, setViewMode] = useState('graph');
  const [store, setStore] = useState(() => loadWorkspaceStore());
  const [faceSelfieFile, setFaceSelfieFile] = useState(null);
  /** @type {[{ hex: string, phrase: string }|null, function]} */
  const [faceSkinSwatch, setFaceSkinSwatch] = useState(null);
  const [runningById, setRunningById] = useState({});
  const [statusById, setStatusById] = useState(() => studioBannerByWorkspace(loadWorkspaceStore()));
  const [statusClock, setStatusClock] = useState(() => new Date());
  const [errorById, setErrorById] = useState({});
  const [stoppingById, setStoppingById] = useState({});
  const [searchParams, setSearchParams] = useSearchParams();
  const storeRef = useRef(store);
  const activeIdRef = useRef(store.activeId);
  /** When true, in-flight createAndStartTask polls should abort for this workspace. */
  const pipelineCancelRef = useRef({ aborted: false });
  /** After user Stop, do not auto-resume wrap/clothing for this mesh. */
  const userStoppedRef = useRef(false);
  /** mesh jobId/url already auto-continued into Body+Cloth wrap+clothing */
  const bodyClothAutoContinueRef = useRef(new Set());
  /** Restart resume: one image→mesh check at a time. */
  const meshAutoContinueBusyRef = useRef(false);
  const deepLinkTemplateAppliedRef = useRef(false);
  const { scrollRef: studioScrollRef, scrollHandlers: studioScrollHandlers } = useDragToScroll({
    axis: 'y',
    draggingClassName: 'is-drag-scrolling',
  });

  const activeWorkspace = getActiveWorkspace(store) || store.workspaces[0];
  const activeId = activeWorkspace?.id;
  const project = activeWorkspace?.project;
  // runningById is React-only; after hard refresh, use persisted node `running`.
  const projectInFlight = studioProjectHasInFlightWork(project);
  const running = Boolean(runningById[activeId]) || projectInFlight;
  const stopping = Boolean(stoppingById[activeId]);
  const statusLine =
    getStudioStickyBannerMessage(project, statusById[activeId]) || '';
  const progressBoard = studioStatusProgressBoard(project, statusClock);
  const progressItems = progressBoard ? progressBoard.split('\n').filter(Boolean) : [];
  const error = errorById[activeId] || null;

  useEffect(() => {
    if (!running && !statusLine && !error) return undefined;
    const timer = setInterval(() => setStatusClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, [running, statusLine, error]);

  useEffect(() => {
    storeRef.current = store;
    activeIdRef.current = store.activeId;
  }, [store]);

  useEffect(() => {
    saveWorkspaceStore(store);
  }, [store]);

  // Lab continuity: Clothing graph + live progress banner (PC ↔ headset).
  useEffect(() => {
    setLabContinuityAdapters({
      applyClothing: async (clothing) => {
        if (!clothing?.workspaces?.length) return;
        const kept = keepLocalClothingSettings(clothing, storeRef.current);
        const next = {
          activeId: kept.activeId || kept.workspaces[0].id,
          workspaces: kept.workspaces.map((w) => ({
            ...w,
            project: recoverInterruptedStudioNodes(
              migrateStudioProject(bindProjectToWorkspace(w.project, w.id)),
            ),
            name: w.name || w.project?.name || 'Workspace',
          })),
        };
        setStore(next);
        storeRef.current = next;
        saveWorkspaceStore(next);
        // Force Task Manager hydrate so headset picks up the new Auto-rig job.
        try {
          if (typeof syncTasksFromApi === 'function') await syncTasksFromApi();
        } catch {
          /* optional */
        }
      },
      applyStudioProgress: async (progress) => {
        if (!progress || typeof progress !== 'object') return;
        const wsId = progress.activeId || activeIdRef.current;
        if (!wsId) return;
        if (typeof progress.statusLine === 'string') {
          setStatusById((prev) => ({ ...prev, [wsId]: progress.statusLine }));
        }
        if (typeof progress.running === 'boolean') {
          setRunningById((prev) => ({ ...prev, [wsId]: progress.running }));
        }
        if (progress.error != null) {
          setErrorById((prev) => ({ ...prev, [wsId]: progress.error || null }));
        }
      },
    });
  }, [syncTasksFromApi]);

  // Publish live Studio banner / running state for headset Task Manager UX.
  useEffect(() => {
    const wsId = activeId;
    if (!wsId) return undefined;
    const statusLine = statusById[wsId] || '';
    const runningNow = Boolean(runningById[wsId]) || projectInFlight;
    publishLabContinuity({
      studioProgress: {
        activeId: wsId,
        statusLine:
          statusLine ||
          (runningNow ? getStudioStickyBannerMessage(project, '') : ''),
        running: runningNow,
        error: errorById[wsId] || null,
      },
      route: '/studio',
    });
    return undefined;
  }, [activeId, statusById, runningById, errorById, projectInFlight, project]);

  const setProject = useCallback((projectOrUpdater) => {
    const wsId = activeIdRef.current;
    setStore((prev) => {
      const next = updateWorkspaceProject(prev, wsId, projectOrUpdater);
      storeRef.current = next;
      return next;
    });
  }, []);

  const setStatusLine = useCallback((msg) => {
    const wsId = activeIdRef.current;
    setStatusById((prev) => ({ ...prev, [wsId]: typeof msg === 'function' ? msg(prev[wsId]) : msg }));
  }, []);

  const setError = useCallback((err) => {
    const wsId = activeIdRef.current;
    setErrorById((prev) => ({ ...prev, [wsId]: err }));
  }, []);

  const patchWorkspaceProject = useCallback((wsId, projectOrUpdater) => {
    setStore((prev) => {
      const next = updateWorkspaceProject(prev, wsId, projectOrUpdater);
      storeRef.current = next;
      return next;
    });
  }, []);

  // Task Manager "Head track · Body+Cloth (Studio)" → /studio?template=&head_track=
  useEffect(() => {
    if (deepLinkTemplateAppliedRef.current) return;
    const requested = String(searchParams.get('template') || '').trim();
    if (!requested) return;
    const tpl = getStudioTemplate(requested);
    if (!tpl || tpl.id !== requested) return;
    deepLinkTemplateAppliedRef.current = true;
    const headTrackRaw = searchParams.get('head_track');
    const hasHeadTrack = headTrackRaw != null && String(headTrackRaw).trim() !== '';
    const headTrack = hasHeadTrack ? normalizeHeadTrack(headTrackRaw) : null;
    // Clothing Studio opens with ?template= on every refresh. That entry must
    // not replace the image options, clothing list, or head track already saved.
    if (project?.templateId === tpl.id && !hasHeadTrack) {
      const next = new URLSearchParams(searchParams);
      next.delete('template');
      setSearchParams(next, { replace: true });
      return;
    }
    const promptOpts = {
      ...getTextToImagePromptOptions(project),
      ...(hasHeadTrack ? { head_track: headTrack } : {}),
    };
    if (project?.templateId !== tpl.id) {
      setProject((prev) =>
        setTextToImagePromptOptions(
          applyStudioTemplate(prev, tpl.id, {
            promptOptions: promptOpts,
          }),
          promptOpts,
        ),
      );
    } else {
      setProject((prev) => setTextToImagePromptOptions(prev, promptOpts));
    }
    const next = new URLSearchParams(searchParams);
    next.delete('template');
    next.delete('head_track');
    setSearchParams(next, { replace: true });
    const trackLabel =
      headTrack === 'arc2avatar'
        ? '3DGSavatar'
        : headTrack === 'both'
          ? 'Both (Likeness + 3DGSavatar)'
          : headTrack === 'none'
            ? 'None (keep mesh head)'
            : 'Ethnicity + Likeness';
    setStatusLine(
      tpl.id === BODY_CLOTH_STUDIO_TEMPLATE_ID
        ? headTrack === 'none'
          ? 'Body+Cloth — head track: None (voxel / generated mesh head). No selfie needed.'
          : `Body+Cloth — head track: ${trackLabel}. Upload Face selfie when needed.`
        : `Template: ${tpl.shortLabel || tpl.label}`,
    );
  }, [searchParams, project, setProject, setSearchParams, setStatusLine]);

  // Heal every workspace chain: recover interrupted nodes and fill empty
  // stages from this tab's Task Manager jobs. Never drop produced cards.
  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    let timer = null;

    const fingerprint = (proj) =>
      JSON.stringify(
        (proj?.nodes || []).map((n) => [
          n.id,
          n.status,
          n.data?.imageUrl || null,
          n.data?.meshUrl || null,
          n.data?.jobId || null,
          n.data?.inputMeshJobId || null,
          n.data?.statusMessage || null,
          n.data?.startedAt || null,
          n.data?.completedAt || null,
          Array.isArray(n.data?.results)
            ? n.data.results.map((r) => [
                r?.objectName || null,
                r?.appearance_slot || null,
                r?.jobId || null,
                r?.traitUrl || null,
                r?.meshUrl || null,
                r?.startedAt || null,
                r?.completedAt || null,
              ])
            : [],
        ]),
      );

    const healAll = async () => {
      attempt += 1;
      try {
        if (isConnected && typeof syncTasksRef.current === 'function') {
          await syncTasksRef.current();
        }
      } catch {
        /* optional */
      }
      if (cancelled) return;

      const taskList =
        (typeof getAllTasksRef.current === 'function' ? getAllTasksRef.current() : null) || [];
      const anyApiActive = taskList.some((t) =>
        ['running', 'pending', 'queued'].includes(String(t?.status || '')),
      );
      const workspaces = storeRef.current.workspaces || [];
      for (const ws of workspaces) {
        // Heal even while React thinks we are running — Stop + finished API
        // jobs must clear sticky Clothing Studio banners (Sep 14 contract).
        let wrapCleared = false;
        let imageReady = false;
        let rigReady = false;
        let changed = false;
        let stillInFlight = false;
        patchWorkspaceProject(ws.id, (proj) => {
          const next = healStudioWorkspaceChain(proj, taskList, {
            workspaceId: ws.id,
            resolveImageUrl: resolveTextToImageDownloadUrl,
          });
          if (fingerprint(proj) === fingerprint(next)) {
            stillInFlight = studioProjectHasInFlightWork(proj);
            return proj;
          }
          changed = true;
          stillInFlight = studioProjectHasInFlightWork(next);
          const img = next.nodes.find((n) => n.kind === 'text_to_image');
          imageReady = img?.status === 'completed' && Boolean(img?.data?.imageUrl);
          const rig = next.nodes.find((n) => n.kind === 'auto_rigging');
          wrapCleared =
            Boolean(rig?.data?.statusMessage) &&
            /stale wrap|unrelated|previous mesh|other workspace|wrong rig mode/i.test(
              String(rig.data.statusMessage),
            );
          rigReady = rig?.status === 'completed' && Boolean(rig?.data?.meshUrl);
          return next;
        });
        if (!anyApiActive && !stillInFlight && runningById[ws.id]) {
          setRunningById((prev) =>
            prev[ws.id] ? { ...prev, [ws.id]: false } : prev,
          );
        }
        if (ws.id === activeIdRef.current && !stillInFlight && (!runningById[ws.id] || !anyApiActive)) {
          setStatusById((prev) => {
            const cur = String(prev[ws.id] || '');
            if (!/clothing\s+\d|generating|submitting|in progress…|mesh…|auto-rig/i.test(cur)) {
              return prev;
            }
            return {
              ...prev,
              [ws.id]: wrapCleared
                ? 'Cleared stale wrap — run Auto-rig on this workspace mesh'
                : 'Idle — no active API job',
            };
          });
        }
        if (!changed || ws.id !== activeIdRef.current) continue;
        if (wrapCleared) {
          setStatusById((prev) => ({
            ...prev,
            [ws.id]: 'Cleared stale wrap — run Auto-rig on this workspace mesh',
          }));
        } else if (rigReady) {
          setStatusById((prev) => ({
            ...prev,
            [ws.id]: 'Auto-rig ready — bound completed Task Manager job to this chain',
          }));
          setErrorById((prev) => ({ ...prev, [ws.id]: null }));
        } else if (imageReady) {
          setStatusById((prev) => ({
            ...prev,
            [ws.id]: prev[ws.id] || 'Image ready — review preview, then Generate mesh',
          }));
          setErrorById((prev) => ({ ...prev, [ws.id]: null }));
        }
      }

      if (!cancelled && attempt < 6) {
        timer = setTimeout(() => {
          void healAll();
        }, attempt < 3 ? 1500 : 3000);
      }
    };

    void healAll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isConnected, activeId, runningById, patchWorkspaceProject]);

  // Reconcile in-flight Studio nodes with Task Manager (incl. after hard refresh).
  useEffect(() => {
    const collectWatchIds = () => {
      const ids = new Set();
      for (const [id, v] of Object.entries(runningById)) {
        if (v) ids.add(id);
      }
      for (const ws of storeRef.current.workspaces || []) {
        if (studioProjectHasInFlightWork(ws.project)) ids.add(ws.id);
      }
      return [...ids];
    };

    const runningIds = collectWatchIds();
    if (!runningIds.length) return undefined;

    const timer = setInterval(() => {
      void (async () => {
        // Keep-alive: do not hammer the API while Clothing Studio is hidden.
        if (!getStudioRouteVisible()) return;
        try {
          if (typeof syncTasksRef.current === 'function') await syncTasksRef.current();
        } catch {
          /* optional */
        }
        const taskList =
          (typeof getAllTasksRef.current === 'function' ? getAllTasksRef.current() : null) || [];
        for (const wsId of collectWatchIds()) {
          const ws = storeRef.current.workspaces.find((w) => w.id === wsId);
          if (!ws?.project) continue;
          const healed = healStudioWorkspaceChain(ws.project, taskList, {
            workspaceId: wsId,
            resolveImageUrl: resolveTextToImageDownloadUrl,
          });
          if (healed !== ws.project) {
            patchWorkspaceProject(wsId, healed);
          }
          if (studioProjectHasInFlightWork(healed)) {
            setStatusById((prev) => ({
              ...prev,
              [wsId]: prev[wsId] || getStudioInFlightStatusMessage(healed),
            }));
          } else if (!runningById[wsId]) {
            setStatusById((prev) => {
              const cur = String(prev[wsId] || '');
              if (!/clothing\s+\d|generating|submitting|in progress…|mesh…|auto-rig/i.test(cur)) {
                return prev;
              }
              return { ...prev, [wsId]: 'Idle — no active API job' };
            });
          }
          const imageNode = healed.nodes.find((n) => n.kind === 'text_to_image');
          if (!imageNode || imageNode.status !== 'running') continue;
          // Reconcile only while running — full rebind waits for idle heal.
          const reconciled = reconcileStudioChainArtifacts(healed, taskList);
          const hydrated = hydrateStudioProjectFromTasks(reconciled, taskList, {
            resolveImageUrl: resolveTextToImageDownloadUrl,
          });
          const img = hydrated.nodes.find((n) => n.kind === 'text_to_image');
          if (img?.status === 'completed' && img?.data?.imageUrl) {
            patchWorkspaceProject(wsId, hydrated);
            const meshNode = hydrated.nodes.find((n) => n.kind === 'image_to_3d');
            const meshStillPending =
              meshNode &&
              meshNode.status !== 'completed' &&
              meshNode.status !== 'failed';
            setStatusById((prev) => ({
              ...prev,
              [wsId]: meshStillPending
                ? 'Image ready — mesh step next (or click Generate mesh if stalled)'
                : 'Image ready — review preview, then Generate mesh',
            }));
            setErrorById((prev) => ({ ...prev, [wsId]: null }));
          }
        }
      })();
    }, 4000);
    return () => clearInterval(timer);
  }, [runningById, patchWorkspaceProject]);

  const clothingText = project ? getClothingText(project) : '';
  const clothingAccessories = useMemo(() => {
    if (!project) return [];
    const fromNode = project.nodes.find((n) => n.kind === 'appearance_clothing')?.data
      ?.accessories;
    if (Array.isArray(fromNode) && fromNode.length) return fromNode;
    return parseClothingAccessoryLines(clothingText);
  }, [project, clothingText]);

  const prompt = project ? getPromptText(project) : '';
  const editPrompt = project ? getEditPrompt(project) : '';
  const promptOptions = project ? getTextToImagePromptOptions(project) : {};
  const controlsRef = useRef(null);
  const [promptShare, setPromptShare] = useState(() => {
    try {
      const saved = Number(window.localStorage.getItem('studio-body-cloth-split'));
      if (Number.isFinite(saved)) return Math.min(0.78, Math.max(0.22, saved));
    } catch {
      /* private mode */
    }
    return 0.5;
  });
  const onSplitPointerDown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const section = controlsRef.current;
    if (!section) return;
    const rect = section.getBoundingClientRect();
    const leftWidth = section.querySelector('.studio-controls-left')?.getBoundingClientRect().width || 0;
    const flexWidth = Math.max(1, rect.width - leftWidth - 8);
    const shareFrom = (clientX) => {
      const x = clientX - rect.left - leftWidth;
      return Math.min(0.78, Math.max(0.22, x / flexWidth));
    };
    const move = (ev) => setPromptShare(shareFrom(ev.clientX));
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const share = shareFrom(ev.clientX);
      setPromptShare(share);
      try {
        window.localStorage.setItem('studio-body-cloth-split', String(share));
      } catch {
        /* private mode */
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const nudgeSplit = (delta) => {
    setPromptShare((prev) => {
      const next = Math.min(0.78, Math.max(0.22, prev + delta));
      try {
        window.localStorage.setItem('studio-body-cloth-split', String(next));
      } catch {
        /* private mode */
      }
      return next;
    });
  };
  const composedPreview = useMemo(
    () => (project ? previewTextToImagePrompt(prompt, promptOptions) : ''),
    [project, prompt, promptOptions],
  );

  if (!project) {
    return <div className="studio-page">No workspace</div>;
  }

  const template = getStudioTemplate(project.templateId);
  const isMultiview = project.templateId === 'krea_trellis_multiview';
  const isComposableBody = project.templateId === 'krea_composable_avatar_body';
  const isMageEdit = Boolean(template?.includeImageEdit);
  /** Disabled <button> ignores title — wrap so hover still explains the gate. */
  const promptGatedTitle = (readyLabel) => {
    if (running) return 'Pipeline already running in this workspace';
    if (!isConnected) return 'Connect the API (API Status) first';
    if (!prompt.trim()) {
      return isComposableBody
        ? 'Type a Subject prompt first (clothing alone is not enough)'
        : 'Type a Subject prompt first';
    }
    return readyLabel;
  };
  const headJobId = getHeadJobId(project);
  const imageNode = project.nodes.find((n) => n.kind === 'text_to_image');
  const meshNode = project.nodes.find((n) => n.kind === 'image_to_3d');
  // Same current-rig check as the Combined outfit card: an outfit built on an
  // older rig never shows as the toolbar button.
  const currentRigOutfitUrl = resolveStudioCombinedOutfit(project).url;
  const rigNode = project.nodes.find((n) => n.kind === 'auto_rigging');
  const exportNode = project.nodes.find((n) => n.kind === 'export_asset');
  const imageUrl = imageNode?.data?.imageUrl || null;
  const garbedImageUrl = imageNode?.data?.garbedImageUrl || null;
  const imageViews = imageNode?.data?.views || null;
  const meshUrl =
    exportNode?.data?.meshUrl || rigNode?.data?.meshUrl || meshNode?.data?.meshUrl;
  const apiEndpoint =
    getApiEndpoint?.() || import.meta.env.VITE_API_ENDPOINT || '/__dev_dgx_proxy';
  const imageReady = Boolean(imageUrl) && imageNode?.status === 'completed';
  const canContinueLastRun =
    imageReady ||
    (rigNode?.status === 'completed' && Boolean(rigNode?.data?.meshUrl));
  // jobId alone is enough to unlock Auto-rig if meshUrl hydration lagged after refresh.
  const meshReady =
    meshNode?.status === 'completed' &&
    Boolean(meshNode?.data?.meshUrl || meshNode?.data?.jobId);
  const runningNode = project.nodes.find((n) => n.status === 'running');

  const handlePromptChange = (event) => {
    setProject((prev) => setPromptText(prev, event.target.value));
  };

  const handleEditPromptChange = (event) => {
    setProject((prev) => setEditPrompt(prev, event.target.value));
  };

  const handleRandomizeClothing = () => {
    const next = randomizeStudioClothingText({
      stylePrompt: getPromptText(project),
      slots: ['Chest', 'Legs', 'Shoes', 'Waist', 'Neck', 'Hands', 'Head'],
    });
    setProject((prev) => setClothingText(prev, next));
  };

  const handleHeadJobChange = (event) => {
    setProject((prev) => setHeadJobId(prev, event.target.value));
  };

  const handleFaceSelfieChange = (event) => {
    const file = event.target.files?.[0] || null;
    setFaceSelfieFile(file);
    setFaceSkinSwatch(null);
    setProject((prev) => setFaceSelfieMeta(prev, file));
    if (!file) return;
    sampleFaceSkinSwatch(file)
      .then((swatch) => {
        setFaceSkinSwatch({ hex: swatch.hex, phrase: swatch.phrase });
      })
      .catch((err) => {
        console.warn('Face skin swatch failed', err);
        setFaceSkinSwatch(null);
      });
  };

  useEffect(() => {
    const onHeadReady = (event) => {
      const url = event?.detail?.url;
      const jobId = event?.detail?.jobId;
      if (!url) return;
      setProject((prev) => {
        let next = setHeadSplatUrl(prev, url);
        if (jobId) next = setHeadJobId(next, jobId);
        return next;
      });
    };
    window.addEventListener('studioHeadSplatReady', onHeadReady);
    return () => window.removeEventListener('studioHeadSplatReady', onHeadReady);
  }, []);

  const handlePromptOptionsChange = (nextOptions) => {
    setProject((prev) => setTextToImagePromptOptions(prev, nextOptions));
  };

  const handleProjectNameChange = (event) => {
    const name = event.target.value;
    setProject((prev) => {
      let next = { ...prev, name };
      const mesh = prev.nodes.find((n) => n.kind === 'image_to_3d');
      if (mesh) {
        next = updateNode(next, mesh.id, { data: { objectName: name || 'studio_asset' } });
      }
      return next;
    });
  };

  const handleSelectTemplate = (templateId) => {
    if (running || templateId === project.templateId) return;
    setError(null);
    setStatusLine('');
    setProject((prev) => applyStudioTemplate(prev, templateId));
  };

  const handleReset = () => {
    setError(null);
    setStatusLine('');
    const tid = project.templateId || DEFAULT_STUDIO_TEMPLATE_ID;
    setProject(
      createStudioProject(tid, {
        prompt: '',
        headJobId: '',
        projectName: template.defaultName,
      }),
    );
  };

  const handleSelectWorkspace = (wsId) => {
    if (wsId === activeId) return;
    setStore((prev) => ({ ...prev, activeId: wsId }));
  };

  const handleAddWorkspace = () => {
    const ws = createStudioWorkspace(null, {
      name: `Job ${store.workspaces.length + 1}`,
    });
    setStore((prev) => ({
      activeId: ws.id,
      workspaces: [...prev.workspaces, ws],
    }));
    setStatusById((prev) => ({ ...prev, [ws.id]: '' }));
    setErrorById((prev) => ({ ...prev, [ws.id]: null }));
  };

  const handleCloseWorkspace = (wsId, event) => {
    event?.stopPropagation?.();
    if (store.workspaces.length <= 1) return;
    if (runningById[wsId]) return; // don't close while that job runs
    setStore((prev) => {
      const workspaces = prev.workspaces.filter((w) => w.id !== wsId);
      const activeIdNext =
        prev.activeId === wsId ? workspaces[workspaces.length - 1].id : prev.activeId;
      return { activeId: activeIdNext, workspaces };
    });
  };

  const handleStopPipeline = useCallback(async () => {
    const wsId = activeIdRef.current;
    userStoppedRef.current = true;
    pipelineCancelRef.current.aborted = true;
    setStoppingById((prev) => ({ ...prev, [wsId]: true }));
    setStatusById((prev) => ({ ...prev, [wsId]: 'Stopping job…' }));
    try {
      await cancelActiveTasks();
      patchWorkspaceProject(wsId, (proj) => {
        let next = proj;
        for (const node of proj.nodes || []) {
          if (node.status === 'running') {
            next = updateNode(next, node.id, {
              status: 'failed',
              data: {
                ...(node.data || {}),
                statusMessage: 'Stopped by user',
                error: 'Stopped by user',
              },
            });
          }
        }
        return next;
      });
      setErrorById((prev) => ({ ...prev, [wsId]: null }));
      setStatusById((prev) => ({ ...prev, [wsId]: 'Stopped by user' }));
    } catch (err) {
      console.error('Studio stop failed', err);
      setErrorById((prev) => ({
        ...prev,
        [wsId]: err?.message || 'Failed to stop job',
      }));
    } finally {
      setRunningById((prev) => ({ ...prev, [wsId]: false }));
      setStoppingById((prev) => ({ ...prev, [wsId]: false }));
    }
  }, [cancelActiveTasks, patchWorkspaceProject]);

  // OpenNexus progress Stop can abort Clothing Studio's keep-alive pipeline.
  useEffect(() => {
    const onStop = () => {
      void handleStopPipeline();
    };
    window.addEventListener('studio-stop-pipeline', onStop);
    return () => window.removeEventListener('studio-stop-pipeline', onStop);
  }, [handleStopPipeline]);

  const runPipeline = useCallback(
    async (mode, runOpts = {}) => {
      const wsId = activeIdRef.current;
      userStoppedRef.current = false;
      pipelineCancelRef.current.aborted = false;
      const currentProject =
        storeRef.current.workspaces.find((w) => w.id === wsId)?.project || project;
      const tpl = getStudioTemplate(currentProject.templateId);
      const multi = currentProject.templateId === 'krea_trellis_multiview';
      const composable = currentProject.templateId === 'krea_composable_avatar_body';
      if (mode === 'image') {
        const imageNode = currentProject.nodes.find((n) => n.kind === 'text_to_image');
        if (imageNode?.data?.locked) {
          setStatusById((prev) => ({
            ...prev,
            [wsId]: 'Text to image is locked, skipping',
          }));
          return;
        }
        if (imageNode?.data?.imageSource === 'upload' && imageNode.data?.imageUrl) {
          setStatusById((prev) => ({
            ...prev,
            [wsId]: 'Using the uploaded image',
          }));
          return;
        }
      }

      setErrorById((prev) => ({ ...prev, [wsId]: null }));
      setRunningById((prev) => ({ ...prev, [wsId]: true }));
      const meshLabel = multi ? 'Multiview Image to 3D Mesh' : 'Standard Image to Textured 3D Mesh';
      const finishedBodyImage = currentProject.nodes.find(
        (n) => n.kind === 'text_to_image' && n.status === 'completed' && n.data?.imageUrl,
      );
      const finishedRig = currentProject.nodes.find(
        (n) => n.kind === 'auto_rigging' && n.status === 'completed' && n.data?.meshUrl,
      );
      // Run full pipeline always starts over. Continue from last run keeps finished cards.
      const resumeClothing =
        (mode === 'continue' || mode === 'clothing') && Boolean(finishedRig);
      const resumeBodyImage =
        mode === 'continue' && Boolean(finishedBodyImage) && !resumeClothing;
      const label =
        mode === 'clothing' || resumeClothing
          ? 'Continuing clothing from the finished auto-rig…'
          : resumeBodyImage
          ? 'Continuing full pipeline from the finished body image…'
          : mode === 'image'
          ? multi
            ? 'Running 6-view turnaround…'
            : composable
              ? 'Running neck-open body…'
              : 'Running text-to-image…'
          : mode === 'mesh'
            ? composable
              ? 'Running mesh → wrap → clothing…'
              : `Running ${meshLabel}…`
            : mode === 'rig'
              ? composable
                ? 'Running template wrap + clothing…'
                : 'Running full auto-rig…'
              : `Running ${tpl.label} pipeline (image → mesh → rig)…`;
      setStatusById((prev) => ({ ...prev, [wsId]: label }));

      // Wipe cards for stages this mode will regenerate — not upstream inputs.
      // Auto-rig must keep image + mesh cards (meshUrl) or the chain has no input.
      const clearFromKind = resumeClothing
        ? null
        : resumeBodyImage || mode === 'mesh'
          ? 'image_to_3d'
          : mode === 'rig'
            ? 'auto_rigging'
            : 'text_to_image';
      let next = clearFromKind
        ? clearStudioStageCardsForNewRun(currentProject, { fromKind: clearFromKind })
        : currentProject;
      // Run full pipeline marks a fresh run so the idle heal cannot adopt an
      // older mesh/rig/clothing job. Continue and Re-run clear the mark; the
      // Body+Cloth auto-continue inside a fresh run keeps it.
      if (mode === 'full') next = setStudioFreshRunStart(next, new Date());
      else if (!runOpts.autoContinue) next = setStudioFreshRunStart(next, null);
      patchWorkspaceProject(wsId, next);

      try {
        const endpoint =
          getApiEndpoint?.() || import.meta.env.VITE_API_ENDPOINT || '/__dev_dgx_proxy';
        const deps = {
          createAndStartTask,
          getTask,
          listTasks: getAllTasks,
          taskManager,
          apiEndpoint: endpoint,
          onProjectChange: (proj) => {
            patchWorkspaceProject(wsId, proj);
          },
          onStatus: (msg) => {
            setStatusById((prev) => ({ ...prev, [wsId]: msg }));
            patchWorkspaceProject(wsId, (proj) => {
              const node = proj.nodes.find((n) => n.status === 'running');
              if (!node) return proj;
              return updateNode(proj, node.id, { data: { statusMessage: msg } });
            });
          },
        };

        const isAborted = () => pipelineCancelRef.current.aborted;
        const pipelineOpts = {
          faceSelfieFile: composable ? faceSelfieFile : null,
          skinToneSwatch: composable ? faceSkinSwatch : null,
          isAborted,
        };
        if (mode === 'mesh') {
          // Body+Cloth: mesh alone is not a product stop — continue wrap + clothing.
          // Other templates keep mesh-only so the user can review before Auto-rig.
          if (composable) {
            next = await runStudioPipeline(next, deps, {
              skipKinds: ['text_to_image'],
              skipArc2AvatarHead: true,
              faceSelfieFile: faceSelfieFile || null,
              isAborted,
            });
            setStatusById((prev) => ({
              ...prev,
              [wsId]: 'Body wrap + clothing complete',
            }));
          } else {
            next = await runStudioPipeline(next, deps, {
              skipKinds: ['text_to_image'],
              until: 'image_to_3d',
              skipArc2AvatarHead: true,
              isAborted,
            });
            setStatusById((prev) => ({
              ...prev,
              [wsId]: 'Mesh ready — review, then Auto-rig mesh (or Run full pipeline)',
            }));
          }
        } else if (mode === 'rig') {
          next = await runStudioPipeline(next, deps, {
            skipKinds: ['text_to_image', 'image_to_3d'],
            skipArc2AvatarHead: true,
            faceSelfieFile: composable ? faceSelfieFile : null,
            isAborted,
          });
          setStatusById((prev) => ({
            ...prev,
            [wsId]: composable ? 'Body wrap + clothing complete' : 'Auto-rig complete',
          }));
        } else if (mode === 'image') {
          next = await runStudioPipeline(next, deps, {
            until: 'text_to_image',
            forceKinds: ['text_to_image'],
            skipArc2AvatarHead: true,
            ...pipelineOpts,
          });
          setStatusById((prev) => ({
            ...prev,
            [wsId]: 'Image ready — review preview, then Generate mesh',
          }));
        } else if (mode === 'clothing' || resumeClothing) {
          next = await runStudioPipeline(next, deps, {
            skipKinds: ['text_to_image', 'image_to_3d', 'auto_rigging'],
            skipArc2AvatarHead: true,
            isAborted,
          });
          setStatusById((prev) => ({
            ...prev,
            [wsId]: 'Body wrap + clothing complete',
          }));
        } else {
          next = await runStudioPipeline(next, deps, {
            ...pipelineOpts,
            ...(resumeBodyImage
              ? {
                  skipKinds: ['text_to_image'],
                  ensureGarbedPreview: !finishedBodyImage.data?.garbedImageUrl,
                }
              : {}),
          });
          const meshNodeAfter = next.nodes.find((n) => n.kind === 'image_to_3d');
          const imageNodeAfter = next.nodes.find((n) => n.kind === 'text_to_image');
          if (
            imageNodeAfter?.status === 'completed' &&
            imageNodeAfter?.data?.imageUrl &&
            meshNodeAfter?.status !== 'completed'
          ) {
            setStatusById((prev) => ({
              ...prev,
              [wsId]: `Image ready — starting ${meshLabel}…`,
            }));
            next = await runStudioPipeline(next, deps, {
              skipKinds: ['text_to_image'],
              skipArc2AvatarHead: true,
              isAborted,
            });
          }
          setStatusById((prev) => ({
            ...prev,
            [wsId]: composable
              ? 'Body+Cloth complete — open in viewport; 3DGSavatar head attaches when SDS finishes'
              : 'Pipeline complete',
          }));
        }

        patchWorkspaceProject(wsId, next);
        if (mode === 'full') {
          setStatusById((prev) => ({ ...prev, [wsId]: 'Pipeline complete' }));
        }
      } catch (err) {
        if (
          pipelineCancelRef.current.aborted ||
          err?.cancelled ||
          err?.code === 'JOB_CANCELLED' ||
          /stopped by user/i.test(err?.message || '')
        ) {
          setErrorById((prev) => ({ ...prev, [wsId]: null }));
          setStatusById((prev) => ({ ...prev, [wsId]: 'Stopped by user' }));
        } else {
          console.error('Studio pipeline failed', err);
          const detail =
            err?.response?.data?.detail ||
            err?.response?.data?.message ||
            err?.message ||
            String(err);
          const displayErr = typeof detail === 'string' ? detail : JSON.stringify(detail);
          setErrorById((prev) => ({ ...prev, [wsId]: displayErr }));
          setStatusById((prev) => ({ ...prev, [wsId]: 'Pipeline failed' }));
        }
      } finally {
        setRunningById((prev) => ({ ...prev, [wsId]: false }));
      }
    },
    [
      createAndStartTask,
      getTask,
      getAllTasks,
      getApiEndpoint,
      taskManager,
      faceSelfieFile,
      faceSkinSwatch,
      project,
      patchWorkspaceProject,
    ],
  );

  const runningByIdRef = useRef(runningById);
  runningByIdRef.current = runningById;

  // The clothed preview is a second image job. A refresh ends the pipeline
  // that would have started it, while the body image is already saved.
  useEffect(() => {
    if (!isConnected || !activeId || !project) return undefined;
    if (userStoppedRef.current || pipelineCancelRef.current.aborted) return undefined;
    if (runningByIdRef.current[activeId]) return undefined;
    if (!studioClothedPreviewOwed(project)) return undefined;
    // A restart while the clothed preview job is still queued / running must
    // wait for that job (the heal fills its picture), not submit another.
    if (studioClothedPreviewJobPending(project, getAllTasksRef.current?.() || [])) return undefined;
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    const key = `${activeId}:${image?.data?.jobId || image?.data?.imageUrl || ''}`;
    if (!key || clothedPreviewKickKeys.has(key)) return undefined;
    clothedPreviewKickKeys.add(key);
    const wsId = activeId;
    const snapshot = project;
    setRunningById((prev) => ({ ...prev, [wsId]: true }));
    setStatusById((prev) => ({
      ...prev,
      [wsId]: 'Generating fully clothed preview image…',
    }));
    const endpoint =
      getApiEndpoint?.() || import.meta.env.VITE_API_ENDPOINT || '/__dev_dgx_proxy';
    void (async () => {
      try {
        const next = await resumeGarbedBodyPreview(snapshot, {
          createAndStartTask,
          getTask,
          listTasks: getAllTasks,
          taskManager,
          apiEndpoint: endpoint,
          onProjectChange: (proj) => patchWorkspaceProject(wsId, proj),
          onStatus: (msg) => {
            setStatusById((prev) => ({ ...prev, [wsId]: msg }));
          },
        });
        patchWorkspaceProject(wsId, next);
        const garbed = next.nodes.find((n) => n.kind === 'text_to_image')?.data;
        setStatusById((prev) => ({
          ...prev,
          [wsId]: garbed?.garbedImageUrl
            ? 'Clothed preview ready — nude body still used for mesh'
            : garbed?.garbedStatusMessage || 'Clothed preview skipped',
        }));
      } catch (err) {
        const detail = err?.message || 'Clothed preview failed';
        setStatusById((prev) => ({ ...prev, [wsId]: detail }));
        patchWorkspaceProject(wsId, (proj) => {
          const node = proj.nodes.find((n) => n.kind === 'text_to_image');
          if (!node) return proj;
          return updateNode(proj, node.id, { data: { garbedStatusMessage: detail } });
        });
      } finally {
        setRunningById((prev) => ({ ...prev, [wsId]: false }));
      }
    })();
    return undefined;
  }, [
    isConnected,
    activeId,
    project,
    createAndStartTask,
    getTask,
    getAllTasks,
    getApiEndpoint,
    taskManager,
    patchWorkspaceProject,
  ]);

  // Body+Cloth: if mesh finished (incl. after refresh / lost JS await) but wrap
  // never started, continue template_wrap + clothing once per mesh job.
  useEffect(() => {
    if (!isComposableBody || !isConnected || running) return undefined;
    if (userStoppedRef.current) return undefined;
    if (!meshReady || !meshNode) return undefined;
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    if (!rig || rig.status === 'completed' || rig.status === 'running' || rig.status === 'failed') {
      return undefined;
    }
    if (clothing?.status === 'running' || clothing?.status === 'completed') {
      return undefined;
    }
    if (studioProjectHasInFlightWork(project)) return undefined;
    const key = String(meshNode.data?.jobId || meshNode.data?.meshUrl || meshNode.id);
    if (!key || bodyClothAutoContinueRef.current.has(key)) return undefined;
    bodyClothAutoContinueRef.current.add(key);
    const t = setTimeout(() => {
      if (userStoppedRef.current) return;
      setStatusById((prev) => ({
        ...prev,
        [activeId]: 'Mesh ready — continuing wrap + clothing…',
      }));
      void runPipeline('rig', { autoContinue: true });
    }, 600);
    return () => clearTimeout(t);
  }, [
    isComposableBody,
    isConnected,
    running,
    meshReady,
    meshNode,
    project,
    activeId,
    runPipeline,
  ]);

  // Body+Cloth: rig finished but clothing never started (page stayed on the huge VRM).
  useEffect(() => {
    if (!isComposableBody || !isConnected || running) return undefined;
    if (userStoppedRef.current) return undefined;
    const rig = project.nodes.find((n) => n.kind === 'auto_rigging');
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    if (rig?.status !== 'completed' || !rig?.data?.meshUrl) return undefined;
    const accessories = Array.isArray(clothing?.data?.accessories)
      ? clothing.data.accessories
      : [];
    const results = Array.isArray(clothing?.data?.results) ? clothing.data.results : [];
    const started = results.some((r) => r?.imageUrl || r?.meshUrl || r?.traitUrl || r?.jobId);
    if (!accessories.length || started) return undefined;
    if (
      clothing?.status === 'running' ||
      clothing?.status === 'completed' ||
      clothing?.status === 'failed'
    ) {
      return undefined;
    }
    if (studioProjectHasInFlightWork(project)) return undefined;
    const key = `cloth:${String(rig.data.jobId || rig.data.meshUrl)}`;
    if (bodyClothAutoContinueRef.current.has(key)) return undefined;
    bodyClothAutoContinueRef.current.add(key);
    const t = setTimeout(() => {
      if (userStoppedRef.current) return;
      setStatusById((prev) => ({
        ...prev,
        [activeId]: 'Auto-rig ready — continuing clothing…',
      }));
      void runPipeline('clothing', { autoContinue: true });
    }, 800);
    return () => clearTimeout(t);
  }, [isComposableBody, isConnected, running, project, activeId, runPipeline]);

  // Page restart mid fresh run: the body image finished but nothing submitted
  // the mesh. Continue the chain from the mesh step, once per image job, only
  // inside a Run full pipeline fresh run, and only after the API job list
  // shows no mesh job queued or running.
  useEffect(() => {
    if (!isConnected || running || !activeId || !project) return undefined;
    if (userStoppedRef.current || pipelineCancelRef.current.aborted) return undefined;
    if (runningByIdRef.current[activeId] || meshAutoContinueBusyRef.current) return undefined;
    const pre = studioAutoContinueMeshAfterImage(project, getAllTasksRef.current?.() || []);
    if (!pre || bodyClothAutoContinueRef.current.has(`mesh:${pre.key}`)) return undefined;
    meshAutoContinueBusyRef.current = true;
    const wsId = activeId;
    void (async () => {
      try {
        try {
          await syncTasksRef.current?.();
        } catch {
          return; // API unreachable: do not guess, try again on the next change.
        }
        if (userStoppedRef.current || pipelineCancelRef.current.aborted) return;
        if (runningByIdRef.current[wsId] || activeIdRef.current !== wsId) return;
        const fresh = storeRef.current.workspaces.find((w) => w.id === wsId)?.project;
        const again = studioAutoContinueMeshAfterImage(fresh, getAllTasksRef.current?.() || []);
        if (!again || again.key !== pre.key) return;
        const k = `mesh:${again.key}`;
        if (bodyClothAutoContinueRef.current.has(k)) return;
        bodyClothAutoContinueRef.current.add(k);
        setStatusById((prev) => ({
          ...prev,
          [wsId]: 'Image ready — continuing the run from the mesh step…',
        }));
        void runPipeline('continue', { autoContinue: true });
      } finally {
        meshAutoContinueBusyRef.current = false;
      }
    })();
    return undefined;
  }, [isConnected, running, project, activeId, runPipeline]);

  const rerunClothingGarment = useCallback(
    async (accessoryIndex) => {
      const index = Number(accessoryIndex);
      if (!Number.isFinite(index) || index < 0) return;
      const wsId = activeIdRef.current;
      const currentProject =
        storeRef.current.workspaces.find((w) => w.id === wsId)?.project || project;
      const clothingNode = currentProject.nodes.find((n) => n.kind === 'appearance_clothing');
      const acc = clothingNode?.data?.accessories?.[index];
      if (!acc) return;
      const clothingResult = (clothingNode?.data?.results || []).find(
        (r) =>
          (r?.label === acc.label && r?.appearance_slot === acc.appearance_slot) ||
          (acc.object_name && r?.objectName && String(r.objectName).includes(acc.object_name)),
      );
      if (clothingLockedCardSkipsRun(acc, clothingResult)) {
        setStatusById((prev) => ({
          ...prev,
          [wsId]: `${acc.label} is locked, skipping`,
        }));
        return;
      }
      const lockedNeedsRig = clothingAccessoryIsLocked(acc);
      const uploaded = (clothingNode?.data?.results || []).some(
        (r) =>
          r?.imageSource === 'upload' &&
          r?.imageUrl &&
          r?.label === acc.label &&
          r?.appearance_slot === acc.appearance_slot,
      );

      setErrorById((prev) => ({ ...prev, [wsId]: null }));
      setRunningById((prev) => ({ ...prev, [wsId]: true }));
      setStatusById((prev) => ({
        ...prev,
        [wsId]: lockedNeedsRig
          ? `Generating the rig for ${acc.label}…`
          : `Re-running clothing: ${acc.label}…`,
      }));

      try {
        const endpoint =
          getApiEndpoint?.() || import.meta.env.VITE_API_ENDPOINT || '/__dev_dgx_proxy';
        let next = clearClothingGarmentResult(currentProject, index, {
          keepImage: uploaded || lockedNeedsRig,
        });
        patchWorkspaceProject(wsId, next);
        next = await runStudioPipeline(
          next,
          {
            createAndStartTask,
            getTask,
            listTasks: getAllTasks,
            apiEndpoint: endpoint,
            onProjectChange: (proj) => patchWorkspaceProject(wsId, proj),
            onStatus: (msg) => setStatusById((prev) => ({ ...prev, [wsId]: msg })),
          },
          {
            skipKinds: ['text_to_image', 'image_to_3d', 'auto_rigging'],
            clothingIndexes: [index],
            forceClothingIndexes: [index],
            isAborted: () => pipelineCancelRef.current.aborted,
          },
        );
        patchWorkspaceProject(wsId, next);
        setStatusById((prev) => ({
          ...prev,
          [wsId]: `Re-run complete: ${acc.label}`,
        }));
      } catch (err) {
        console.error('Clothing re-run failed', err);
        setErrorById((prev) => ({ ...prev, [wsId]: err?.message || String(err) }));
        setStatusById((prev) => ({ ...prev, [wsId]: 'Clothing re-run failed' }));
      } finally {
        setRunningById((prev) => ({ ...prev, [wsId]: false }));
      }
    },
    [
      createAndStartTask,
      getTask,
      getAllTasks,
      getApiEndpoint,
      project,
      patchWorkspaceProject,
    ],
  );

  const uploadStudioCardImage = useCallback((which, file) => {
    if (!file) return;
    void saveStudioUpload(file).then((imageUrl) => {
    setProject((prev) =>
      which === 'garbed'
        ? setStudioGarbedUploaded(prev, { imageUrl })
        : setStudioImageUploaded(prev, { imageUrl }),
    );
    const wsId = activeIdRef.current;
    setStatusById((prev) => ({
      ...prev,
      [wsId]:
        which === 'garbed'
          ? 'Clothed preview uploaded. Clothing uses this picture.'
          : 'Image uploaded. The next run uses this picture.',
    }));
    });
  }, [setProject]);

  const rerunGarbedPreview = useCallback(async () => {
    const wsId = activeIdRef.current;
    const currentProject =
      storeRef.current.workspaces.find((w) => w.id === wsId)?.project || project;
    const image = currentProject.nodes.find((n) => n.kind === 'text_to_image');
    if (!image?.data?.imageUrl) {
      setStatusById((prev) => ({
        ...prev,
        [wsId]: 'The body image has to finish before the clothed preview can run.',
      }));
      return;
    }
    if (image.data?.garbedLocked) {
      setStatusById((prev) => ({
        ...prev,
        [wsId]: 'Fully clothed preview is locked, skipping',
      }));
      return;
    }
    if (image.data?.garbedImageSource === 'upload' && image.data?.garbedImageUrl) {
      setStatusById((prev) => ({
        ...prev,
        [wsId]: 'Using the uploaded clothed preview',
      }));
      return;
    }
    setErrorById((prev) => ({ ...prev, [wsId]: null }));
    setRunningById((prev) => ({ ...prev, [wsId]: true }));
    setStatusById((prev) => ({
      ...prev,
      [wsId]: 'Re-running fully clothed preview…',
    }));
    try {
      let next = updateNode(currentProject, image.id, {
        data: {
          garbedImageUrl: null,
          garbedImageSource: null,
          garbedJobId: null,
          garbedTaskId: null,
          garbedStatusMessage: null,
        },
      });
      patchWorkspaceProject(wsId, next);
      const endpoint =
        getApiEndpoint?.() || import.meta.env.VITE_API_ENDPOINT || '/__dev_dgx_proxy';
      next = await resumeGarbedBodyPreview(next, {
        createAndStartTask,
        getTask,
        listTasks: getAllTasks,
        apiEndpoint: endpoint,
        onProjectChange: (proj) => patchWorkspaceProject(wsId, proj),
        onStatus: (msg) => setStatusById((prev) => ({ ...prev, [wsId]: msg })),
      });
      patchWorkspaceProject(wsId, next);
      setStatusById((prev) => ({
        ...prev,
        [wsId]: 'Fully clothed preview ready',
      }));
    } catch (err) {
      console.error('Clothed preview re-run failed', err);
      setErrorById((prev) => ({ ...prev, [wsId]: err?.message || String(err) }));
      setStatusById((prev) => ({ ...prev, [wsId]: 'Clothed preview re-run failed' }));
    } finally {
      setRunningById((prev) => ({ ...prev, [wsId]: false }));
    }
  }, [createAndStartTask, getTask, getAllTasks, getApiEndpoint, project, patchWorkspaceProject]);

  const uploadClothingCardImage = useCallback((accessoryIndex, file) => {
    if (!file) return;
    void saveStudioUpload(file).then((imageUrl) => {
      setProject((prev) => setClothingUploadedImage(prev, accessoryIndex, { imageUrl }));
      const wsId = activeIdRef.current;
      setStatusById((prev) => ({
        ...prev,
        [wsId]: 'Image uploaded. Run this card to rig it.',
      }));
    });
  }, [setProject]);

  const uploadStudioMeshFile = useCallback((file) => {
    if (!file) return;
    void inspectMeshFile(file).then(async (inspected) => {
      const wsId = activeIdRef.current;
      if (!inspected.ok) {
        setStatusById((prev) => ({ ...prev, [wsId]: inspected.reason }));
        return;
      }
      if (inspected.hasRig) {
        setStatusById((prev) => ({
          ...prev,
          [wsId]: 'The mesh card only accepts a 3D mesh that has no rig.',
        }));
        return;
      }
      const meshUrl = await saveStudioUpload(file);
      setProject((prev) => setStudioMeshUploaded(prev, { meshUrl }));
      setStatusById((prev) => ({ ...prev, [wsId]: '3D mesh uploaded.' }));
    });
  }, [setProject]);

  const uploadStudioRigFile = useCallback((file) => {
    if (!file) return;
    void inspectMeshFile(file).then(async (inspected) => {
      const wsId = activeIdRef.current;
      if (!inspected.ok) {
        setStatusById((prev) => ({ ...prev, [wsId]: inspected.reason }));
        return;
      }
      if (!inspected.hasRig) {
        setStatusById((prev) => ({
          ...prev,
          [wsId]: 'The auto-rig card only accepts a mesh that already has a rig.',
        }));
        return;
      }
      const meshUrl = await saveStudioUpload(file);
      setProject((prev) => setStudioRigUploaded(prev, { meshUrl }));
      setStatusById((prev) => ({ ...prev, [wsId]: 'Bone rig uploaded.' }));
    });
  }, [setProject]);

  const buildCombinedOutfitFromCards = useCallback(async () => {
    const wsId = activeIdRef.current;
    const currentProject =
      storeRef.current.workspaces.find((w) => w.id === wsId)?.project || project;
    const rigNode = currentProject?.nodes?.find((n) => n.kind === 'auto_rigging');
    const bodyJobId =
      rigNode?.data?.jobId || jobIdFromArtifactUrl(rigNode?.data?.meshUrl || '') || null;
    if (!bodyJobId) {
      setStatusById((prev) => ({
        ...prev,
        [wsId]: 'Auto-rig has to finish before the outfit can be built. The image-to-3D mesh is not used.',
      }));
      return;
    }
    const clothingNode = currentProject.nodes.find((n) => n.kind === 'appearance_clothing');
    const pieces = collectCombinedOutfitPieces(clothingNode?.data?.results || []);
    if (!pieces.length) {
      setStatusById((prev) => ({
        ...prev,
        [wsId]: 'No rigged clothing pieces on the cards yet.',
      }));
      return;
    }
    setErrorById((prev) => ({ ...prev, [wsId]: null }));
    setRunningById((prev) => ({ ...prev, [wsId]: true }));
    try {
      const endpoint =
        getApiEndpoint?.() || import.meta.env.VITE_API_ENDPOINT || '/__dev_dgx_proxy';
      const outfit = await requestCombinedOutfit({
        apiEndpoint: endpoint,
        bodyJobId,
        pieces,
        objectName: currentProject.name || 'combined-outfit',
        onStatus: (msg) => setStatusById((prev) => ({ ...prev, [wsId]: msg })),
      });
      patchWorkspaceProject(wsId, (proj) => {
        let next = proj;
        const clothing = next.nodes.find((n) => n.kind === 'appearance_clothing');
        const exportNode = next.nodes.find((n) => n.kind === 'export_asset');
        if (clothing) next = updateNode(next, clothing.id, { data: { combinedOutfit: outfit } });
        if (exportNode) {
          next = updateNode(next, exportNode.id, {
            status: 'completed',
            data: {
              combinedOutfit: outfit,
              combinedOutfitUrl: outfit.url,
              combinedOutfitError: null,
            },
          });
        }
        return next;
      });
      setStatusById((prev) => ({
        ...prev,
        [wsId]: `Combined outfit ready (${outfit.jobId})`,
      }));
    } catch (err) {
      console.error('Combined outfit build failed', err);
      setErrorById((prev) => ({ ...prev, [wsId]: err?.message || String(err) }));
      setStatusById((prev) => ({ ...prev, [wsId]: 'Combined outfit failed' }));
    } finally {
      setRunningById((prev) => ({ ...prev, [wsId]: false }));
    }
  }, [getApiEndpoint, project, patchWorkspaceProject]);

  return (
    <div className="studio-page">
      <header className="studio-page-header">
        <div className="studio-page-header-main">
          <div className="studio-page-brand">
            <Link to="/" className="studio-page-back">
              ← Viewport
            </Link>
            <h1>Clothing Studio</h1>
            <span className="studio-page-sub">
              Prompt · Canvas · Asset — local DGX via 3DAIGC-API
            </span>
          </div>
          <div className="studio-page-toolbar">
            <div className="studio-page-actions">
              <div className="studio-view-toggle" role="group" aria-label="View mode">
                <button
                  type="button"
                  className={viewMode === 'graph' ? 'active' : ''}
                  onClick={() => setViewMode('graph')}
                >
                  Graph
                </button>
                <button
                  type="button"
                  className={viewMode === 'kanban' ? 'active' : ''}
                  onClick={() => setViewMode('kanban')}
                >
                  Kanban
                </button>
              </div>
              <button type="button" className="studio-btn ghost studio-header-reset" onClick={handleReset} disabled={running}>
                Reset template
              </button>
              <span className="studio-btn-wrap studio-header-image" title={promptGatedTitle('Generate image')}>
                <button
                  type="button"
                  className="studio-btn"
                  onClick={() => void runPipeline('image')}
                  disabled={running || !isConnected || !prompt.trim()}
                >
                  {running ? 'Running…' : 'Generate image'}
                </button>
              </span>
              <span
                className="studio-btn-wrap studio-header-mesh"
                title={
                  running
                    ? 'Pipeline already running in this workspace'
                    : !isConnected
                      ? 'Connect the API (API Status) first'
                      : imageReady
                        ? isComposableBody
                          ? 'Mesh body, then template wrap + clothing fan-out'
                          : isMultiview
                            ? 'Send turnaround views to Multiview Image to 3D Mesh'
                            : 'Send reviewed image to Image to 3D Mesh'
                        : 'Generate and review an image first'
                }
              >
                <button
                  type="button"
                  className="studio-btn"
                  onClick={() => void runPipeline('mesh')}
                  disabled={running || !isConnected || !imageReady}
                >
                  {isComposableBody ? 'Generate mesh + clothing' : 'Generate mesh'}
                </button>
              </span>
              <span
                className="studio-btn-wrap studio-header-rig"
                title={
                  running
                    ? 'Pipeline already running in this workspace'
                    : !isConnected
                      ? 'Connect the API (API Status) first'
                      : meshReady
                        ? isComposableBody
                          ? 'Auto-rig body (template wrap), then clothing fan-out'
                          : 'Auto-rig the completed mesh'
                        : 'Generate a mesh first'
                }
              >
                <button
                  type="button"
                  className="studio-btn"
                  onClick={() => void runPipeline('rig')}
                  disabled={running || !isConnected || !meshReady}
                >
                  Auto-rig mesh
                </button>
              </span>
              <nav className="studio-page-nav" aria-label="Labs">
                <Link to="/xr">XR Lab</Link>
                <Link to="/companion">AI Companion Studio</Link>
              </nav>
            </div>
            <div className="studio-page-actions studio-page-actions-run">
              <span
                className={`studio-api-pill ${isConnected ? 'ok' : 'down'}`}
                title="3DAIGC-API connection"
              >
                {isConnected ? 'API connected' : 'API offline'}
              </span>
              <span className="studio-header-wallet-slot" />
              <div className="studio-run-stack">
                <span className="studio-btn-wrap" title={promptGatedTitle('Run full pipeline')}>
                  <button
                    type="button"
                    className="studio-btn primary"
                    data-testid="studio-run-full-btn"
                    onClick={() => void runPipeline('full')}
                    disabled={running || !isConnected || !prompt.trim()}
                  >
                    {running ? 'Running…' : 'Run full pipeline'}
                  </button>
                </span>
                <span
                  className="studio-btn-wrap"
                  title={
                    running
                      ? 'Pipeline already running in this workspace'
                      : !isConnected
                        ? 'Connect the API (API Status) first'
                        : canContinueLastRun
                          ? 'Keep the finished image, mesh, and rig, and continue from there'
                          : 'Finish an image or auto-rig first'
                  }
                >
                  <button
                    type="button"
                    className="studio-btn ghost"
                    data-testid="studio-continue-last-run-btn"
                    onClick={() => void runPipeline('continue')}
                    disabled={running || !isConnected || !canContinueLastRun}
                  >
                    Continue from last run.
                  </button>
                </span>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div
        ref={studioScrollRef}
        className="studio-page-body studio-page-scroll-panel"
        title="Drag to scroll Studio"
        {...studioScrollHandlers}
      >
      {(error || statusLine || running || progressBoard) && (
        <div
          className={`studio-status-banner ${error ? 'error' : ''} ${running ? 'is-running' : ''}`}
          role="status"
          aria-live="polite"
        >
          {running ? (
            <div className="studio-status-running-row">
              <span className="studio-running-dot" aria-hidden />
              <div className="studio-status-running-copy">
                <span className="studio-status-clock">{studioStatusClock(statusClock)}</span>
                <strong>Job running</strong>
              </div>
              <div className="studio-status-progress" aria-hidden>
                <div className="studio-status-progress-bar" />
              </div>
              <button
                type="button"
                className="studio-btn studio-btn-stop"
                onClick={() => void handleStopPipeline()}
                disabled={stopping}
                title="Cancel the current job where it is — do not proceed further"
                data-testid="studio-stop-job-btn"
              >
                {stopping ? 'Stopping…' : 'Stop job'}
              </button>
              <button
                type="button"
                className="studio-btn ghost"
                onClick={handleAddWorkspace}
                title="Open a new workspace while this job runs"
              >
                + New workspace
              </button>
            </div>
          ) : (
            error || statusLine
          )}
          {running || progressItems.length ? (
            <div className="studio-status-progress-board">
              {running ? (
                <span>
                  {statusLine ||
                    (runningNode
                      ? `${runningNode.label} in progress…`
                      : 'Pipeline in progress…')}
                </span>
              ) : null}
              {progressItems.map((line, index) => (
                <span key={`${index}-${line}`}>{line}</span>
              ))}
            </div>
          ) : null}
        </div>
      )}

      <nav className="studio-workspace-tabs" aria-label="Studio workspaces">
        {store.workspaces.map((ws) => {
          const isActive = ws.id === activeId;
          const isWsRunning =
            Boolean(runningById[ws.id]) || studioProjectHasInFlightWork(ws.project);
          return (
            <button
              key={ws.id}
              type="button"
              className={`studio-workspace-tab ${isActive ? 'active' : ''} ${isWsRunning ? 'is-running' : ''}`}
              onClick={() => handleSelectWorkspace(ws.id)}
              title={ws.name}
            >
              {isWsRunning ? <span className="studio-running-dot" aria-hidden /> : null}
              <span className="studio-workspace-tab-name">{ws.name || 'Workspace'}</span>
              {isWsRunning ? <span className="studio-workspace-tab-badge">Running</span> : null}
              {store.workspaces.length > 1 && !isWsRunning ? (
                <span
                  className="studio-workspace-tab-close"
                  role="button"
                  tabIndex={0}
                  aria-label={`Close ${ws.name}`}
                  onClick={(e) => handleCloseWorkspace(ws.id, e)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handleCloseWorkspace(ws.id, e);
                  }}
                >
                  ×
                </span>
              ) : null}
            </button>
          );
        })}
        <button
          type="button"
          className="studio-workspace-tab studio-workspace-tab-add"
          onClick={handleAddWorkspace}
          title="New workspace / job"
        >
          +
        </button>
      </nav>

      <section
        ref={controlsRef}
        className={`studio-page-controls ${isComposableBody ? 'is-body-cloth' : ''}`}
        style={isComposableBody ? {
          '--studio-prompt-share': `${promptShare}fr`,
          '--studio-cloth-share': `${1 - promptShare}fr`,
        } : undefined}
      >
        {isComposableBody ? (
          <div className="studio-controls-left">
            <label className="studio-field studio-controls-project">
              <span>Project name</span>
              <input
                type="text"
                value={project.name}
                onChange={handleProjectNameChange}
                disabled={running}
              />
            </label>
            <label className="studio-field studio-field-wide studio-controls-face">
              <span>Face selfie (one photo → head + body tone)</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleFaceSelfieChange}
                disabled={running}
              />
              <span className="studio-field-hint">
                One close-up selfie for Likeness, optional 3DGSavatar on the Head bone,
                and body skin tone for the neck-open mannequin. Choose engines in Image options →
                Head track. The body image is underwear-only (boxer briefs / tube bra + briefs) — outfit rows become Appearance slots.
              </span>
              {faceSelfieFile ? (
                <span className="studio-field-hint">Selfie: {faceSelfieFile.name}</span>
              ) : null}
              {faceSkinSwatch?.hex ? (
                <span className="studio-skin-swatch" title={faceSkinSwatch.phrase}>
                  <span
                    className="studio-skin-swatch-chip"
                    style={{ backgroundColor: faceSkinSwatch.hex }}
                    aria-hidden
                  />
                  <span className="studio-field-hint">
                    Body skin tone from selfie: {faceSkinSwatch.hex}
                  </span>
                </span>
              ) : null}
            </label>
          </div>
        ) : (
          <label className="studio-field studio-controls-project">
            <span>Project name</span>
            <input
              type="text"
              value={project.name}
              onChange={handleProjectNameChange}
              disabled={running}
            />
          </label>
        )}
        <div className="studio-prompt-stack studio-controls-prompt">
          <label className="studio-field studio-field-wide">
            <span>Subject prompt</span>
            <textarea
              rows={2}
              value={prompt}
              onChange={handlePromptChange}
              placeholder={
                isComposableBody
                  ? 'e.g. athletic woman, streetwear mannequin silhouette, headless…'
                  : 'e.g. dragon knight, humanoid in plate armor, T-pose…'
              }
              disabled={running}
              title={
                isComposableBody
                  ? 'Describe the body / silhouette. Clothing goes in Clothing / accessories to the right.'
                  : 'Describe the character or creature you want as a 3D mesh.'
              }
            />
            <p className="studio-mesh-hint">
              {isComposableBody ? (
                <>
                  Examples: <em>athletic woman, slim techwear body, headless mannequin</em> ·{' '}
                  <em>muscular male, cyberpunk streetwear silhouette</em> ·{' '}
                  <em>petite fantasy ranger body, soft lighting</em>. Put garments in Clothing /
                  accessories — not here.
                </>
              ) : (
                <>
                  Examples: <em>dragon knight, humanoid in ornate plate armor</em> ·{' '}
                  <em>cute stylized fox creature, bipedal</em> ·{' '}
                  <em>sci-fi android, clean white chassis, T-pose</em>.
                </>
              )}
            </p>
          </label>
          <div className="studio-template-picker" role="group" aria-label="Pipeline template">
            {STUDIO_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`studio-template-chip ${project.templateId === t.id ? 'active' : ''}`}
                title={t.description}
                disabled={running}
                onClick={() => handleSelectTemplate(t.id)}
              >
                {t.shortLabel}
              </button>
            ))}
          </div>
        </div>
        {isMageEdit ? (
          <label className="studio-field studio-field-wide studio-controls-mage">
            <span>Edit instruction (Mage-Flow-Edit)</span>
            <textarea
              rows={2}
              value={editPrompt}
              onChange={handleEditPromptChange}
              placeholder="e.g. change clothes and accessories"
              disabled={running}
            />
          </label>
        ) : null}
        {isComposableBody ? (
          <button
            type="button"
            className="studio-split-handle"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize the prompt and the clothing list"
            aria-valuemin={22}
            aria-valuemax={78}
            aria-valuenow={Math.round(promptShare * 100)}
            data-no-drag-scroll
            tabIndex={0}
            onPointerDown={onSplitPointerDown}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') {
                event.preventDefault();
                nudgeSplit(-0.04);
              } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                nudgeSplit(0.04);
              }
            }}
          />
        ) : null}
        {isComposableBody ? (
          <>
            <StudioClothingAccessoriesEditor
              accessories={clothingAccessories}
              disabled={running}
              onChangeText={(text) => setProject((prev) => setClothingText(prev, text))}
              onRandomize={handleRandomizeClothing}
            />
            <label className="studio-field studio-controls-head">
              <span>Head job id (optional override)</span>
              <input
                type="text"
                value={headJobId}
                onChange={handleHeadJobChange}
                placeholder="Existing 3DGSavatar / head job id"
                disabled={running}
              />
            </label>
          </>
        ) : null}
      </section>

      <section className={`studio-page-krea-options ${running ? 'is-locked' : ''}`}>
        <TextToImagePromptOptions
          value={promptOptions}
          onChange={running ? undefined : handlePromptOptionsChange}
          basePrompt={prompt}
        />
        <p className="studio-mesh-hint">
          {isComposableBody ? (
            <>
              <strong>Body+Cloth head track:</strong> Image options → Head track chooses{' '}
              <em>Ethnicity + Likeness</em>, <em>3DGSavatar</em>, <em>Both</em>, or <em>None</em>{' '}
              (keep generated mesh head — e.g. voxel) on the same{' '}
              <code>template_wrap</code> path. Body from text prompt; selfie only for 3DGSavatar.
              Clothing → Appearance slots.
            </>
          ) : isMultiview ? (
            <>
              <strong>Multiview pipeline:</strong> generates front / back / left / right / top /
              bottom with one shared seed, then Multiview Image to 3D Mesh. Keep Full body, T-pose, and
              Remove background. Expect ~6× single-image time.
            </>
          ) : (
            <>
              <strong>Textured mesh pipeline:</strong> one mesh-ready image (Full body, T-pose, Remove
              background, Front view recommended). Switch to <strong>6-View</strong> for a
              six-angle turnaround, or <strong>Body+Cloth</strong> for composable VRM.
            </>
          )}
        </p>
        {composedPreview ? (
          <p className="studio-composed-prompt">Will send: {composedPreview}</p>
        ) : null}
      </section>

      {isComposableBody ? (
        <StudioImagePreview
          imageUrl={garbedImageUrl}
          views={null}
          apiEndpoint={apiEndpoint}
          label="Generated Image Fully Clothed Preview"
          emptyHint={
            imageReady && !garbedImageUrl
              ? imageNode?.data?.garbedStatusMessage ||
                'Clothed preview pending or skipped — nude body still used for mesh'
              : null
          }
        />
      ) : (
        <StudioImagePreview
          imageUrl={imageUrl}
          views={imageViews}
          apiEndpoint={apiEndpoint}
        />
      )}

      <StudioStagePreviews
        project={project}
        apiEndpoint={apiEndpoint}
        running={running}
        onRerunStage={(mode) => void runPipeline(mode)}
        onImageLockChange={(locked) =>
          setProject((prev) => setStudioImageLocked(prev, locked))
        }
        onImageUpload={(file) => uploadStudioCardImage('image', file)}
        onRerunGarbed={() => void rerunGarbedPreview()}
        onGarbedLockChange={(locked) =>
          setProject((prev) => setStudioGarbedLocked(prev, locked))
        }
        onGarbedUpload={(file) => uploadStudioCardImage('garbed', file)}
        onRerunClothing={(index) => void rerunClothingGarment(index)}
        onClothingEditPromptChange={(index, text) =>
          setProject((prev) => setClothingEditPrompt(prev, index, text))
        }
        onClothingLockChange={(index, locked) =>
          setProject((prev) => setClothingLocked(prev, index, locked))
        }
        onClothingImageUpload={(index, file) => uploadClothingCardImage(index, file)}
        onMeshLockChange={(locked) =>
          setProject((prev) => setStudioStageLocked(prev, 'image_to_3d', locked))
        }
        onMeshUpload={uploadStudioMeshFile}
        onRigLockChange={(locked) =>
          setProject((prev) => setStudioStageLocked(prev, 'auto_rigging', locked))
        }
        onRigUpload={uploadStudioRigFile}
        onBuildCombinedOutfit={() => void buildCombinedOutfitFromCards()}
      />

      <main className="studio-page-main">
        {viewMode === 'graph' ? (
          <StudioGraphView
            project={project}
            apiEndpoint={apiEndpoint}
            running={running}
            onRerunClothing={(index) => void rerunClothingGarment(index)}
            onClothingEditPromptChange={(index, text) =>
              setProject((prev) => setClothingEditPrompt(prev, index, text))
            }
            onClothingLockChange={(index, locked) =>
              setProject((prev) => setClothingLocked(prev, index, locked))
            }
            onClothingImageUpload={(index, file) => uploadClothingCardImage(index, file)}
            onImageLockChange={(locked) =>
              setProject((prev) => setStudioImageLocked(prev, locked))
            }
            onImageUpload={(file) => uploadStudioCardImage('image', file)}
            onRerunImage={() => void runPipeline('image')}
            onGarbedLockChange={(locked) =>
              setProject((prev) => setStudioGarbedLocked(prev, locked))
            }
            onGarbedUpload={(file) => uploadStudioCardImage('garbed', file)}
            onRerunGarbed={() => void rerunGarbedPreview()}
            onBuildCombinedOutfit={() => void buildCombinedOutfitFromCards()}
          />
        ) : (
          <StudioKanbanView project={project} apiEndpoint={apiEndpoint} />
        )}
      </main>

      <footer className="studio-page-footer">
        {currentRigOutfitUrl ? (
          <a
            className="studio-btn primary"
            href={buildMainAppLoadMeshHref(currentRigOutfitUrl)}
            title="Combined VRM: body + head + every rigged piece"
          >
            Open outfit in viewport
          </a>
        ) : meshUrl ? (
          <a className="studio-btn primary" href={buildMainAppLoadMeshHref(meshUrl)}>
            Open mesh in viewport
          </a>
        ) : imageReady ? (
          <span className="studio-footer-hint">
            Image ready below — click <strong>Generate mesh</strong> when you are satisfied, or{' '}
            <strong>Continue from last run.</strong> Run full pipeline starts over.
          </span>
        ) : (
          <span className="studio-footer-hint">
            Generate a mesh-ready image, review it, then Generate mesh (or Run full pipeline).
          </span>
        )}
      </footer>
      </div>
    </div>
  );
}

export default function StudioPage() {
  return (
    <TaskProvider>
      <StudioPageInner />
    </TaskProvider>
  );
}
