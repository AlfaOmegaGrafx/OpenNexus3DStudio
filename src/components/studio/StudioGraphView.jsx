import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import StudioFlowNode from './StudioFlowNode.jsx';
import { toReactFlowElements } from '../../library/studioGraph.js';

const nodeTypes = { studio: StudioFlowNode };

function nodeVisualKey(node) {
  const d = node?.data || {};
  const p = d.payload || {};
  return [
    node.id,
    d.status,
    d.displayStatus,
    d.statusMessage,
    d.timingLine,
    d.clothingProgress,
    d.running ? '1' : '0',
    node.style?.width ?? '',
    p.imageUrl || '',
    p.imageSource || '',
    p.locked ? '1' : '0',
    p.meshUrl || '',
    p.garbedImageUrl || '',
    p.garbedImageSource || '',
    p.garbedLocked ? '1' : '0',
    d.garbedImageUrl || '',
    Array.isArray(p.results) ? p.results.length : 0,
    Array.isArray(d.clothingAccessories)
      ? d.clothingAccessories.map((a) => `${a?.editPrompt || ''}:${a?.locked ? 1 : 0}`).join('^')
      : '',
    Array.isArray(p.results)
      ? p.results.map((r) => `${r?.imageSource || ''}:${r?.imageUrl || ''}`).join('^')
      : '',
    typeof d.onClothingEditPromptChange === 'function' ? '1' : '0',
    typeof d.onClothingLockChange === 'function' ? '1' : '0',
    typeof d.onClothingImageUpload === 'function' ? '1' : '0',
  ].join('|');
}

function edgesVisualKey(edges) {
  return (edges || [])
    .map((e) => `${e.id}:${e.className || ''}:${e.animated ? 1 : 0}`)
    .join(';');
}

function StudioGraphViewInner({
  project,
  apiEndpoint,
  running = false,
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
}) {
  const onRerunRef = useRef(onRerunClothing);
  onRerunRef.current = onRerunClothing;
  const stableRerun = useCallback((...args) => {
    onRerunRef.current?.(...args);
  }, []);
  const onEditRef = useRef(onClothingEditPromptChange);
  onEditRef.current = onClothingEditPromptChange;
  const stableEdit = useCallback((...args) => {
    onEditRef.current?.(...args);
  }, []);
  const onLockRef = useRef(onClothingLockChange);
  onLockRef.current = onClothingLockChange;
  const stableLock = useCallback((...args) => {
    onLockRef.current?.(...args);
  }, []);
  const onUploadRef = useRef(onClothingImageUpload);
  onUploadRef.current = onClothingImageUpload;
  const stableUpload = useCallback((...args) => {
    onUploadRef.current?.(...args);
  }, []);
  const onBuildRef = useRef(onBuildCombinedOutfit);
  onBuildRef.current = onBuildCombinedOutfit;
  const stableBuild = useCallback((...args) => {
    onBuildRef.current?.(...args);
  }, []);
  const onImageLockRef = useRef(onImageLockChange);
  onImageLockRef.current = onImageLockChange;
  const stableImageLock = useCallback((...args) => {
    onImageLockRef.current?.(...args);
  }, []);
  const onImageUploadRef = useRef(onImageUpload);
  onImageUploadRef.current = onImageUpload;
  const stableImageUpload = useCallback((...args) => {
    onImageUploadRef.current?.(...args);
  }, []);
  const onRerunImageRef = useRef(onRerunImage);
  onRerunImageRef.current = onRerunImage;
  const stableRerunImage = useCallback((...args) => {
    onRerunImageRef.current?.(...args);
  }, []);
  const onGarbedLockRef = useRef(onGarbedLockChange);
  onGarbedLockRef.current = onGarbedLockChange;
  const stableGarbedLock = useCallback((...args) => {
    onGarbedLockRef.current?.(...args);
  }, []);
  const onGarbedUploadRef = useRef(onGarbedUpload);
  onGarbedUploadRef.current = onGarbedUpload;
  const stableGarbedUpload = useCallback((...args) => {
    onGarbedUploadRef.current?.(...args);
  }, []);
  const onRerunGarbedRef = useRef(onRerunGarbed);
  onRerunGarbedRef.current = onRerunGarbed;
  const stableRerunGarbed = useCallback((...args) => {
    onRerunGarbedRef.current?.(...args);
  }, []);

  const elements = useMemo(
    () =>
      toReactFlowElements(project, {
        apiEndpoint,
        running,
        onRerunClothing: stableRerun,
        onClothingEditPromptChange: stableEdit,
        onClothingLockChange: stableLock,
        onClothingImageUpload: stableUpload,
        onBuildCombinedOutfit: stableBuild,
        onImageLockChange: stableImageLock,
        onImageUpload: stableImageUpload,
        onRerunImage: stableRerunImage,
        onGarbedLockChange: stableGarbedLock,
        onGarbedUpload: stableGarbedUpload,
        onRerunGarbed: stableRerunGarbed,
      }),
    [project, apiEndpoint, running, stableRerun, stableEdit, stableLock, stableUpload, stableBuild, stableImageLock, stableImageUpload, stableRerunImage, stableGarbedLock, stableGarbedUpload, stableRerunGarbed],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(elements.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(elements.edges);
  const { fitView } = useReactFlow();
  const fittedKeyRef = useRef('');

  useEffect(() => {
    setNodes((prev) => {
      const next = elements.nodes.map((en) => {
        const prevNode = prev.find((p) => p.id === en.id);
        return {
          ...en,
          position: prevNode?.position || en.position,
          data: { ...en.data },
        };
      });
      if (
        prev.length === next.length &&
        prev.every((p, i) => nodeVisualKey(p) === nodeVisualKey(next[i]))
      ) {
        return prev;
      }
      return next;
    });

    setEdges((prev) => {
      if (edgesVisualKey(prev) === edgesVisualKey(elements.edges)) {
        return prev;
      }
      return elements.edges;
    });
  }, [elements, setNodes, setEdges]);

  // Fit once per workspace/template — continuous fitView prop caused the flowchart flicker.
  useEffect(() => {
    const key = `${project?.id || ''}|${project?.templateId || ''}|${project?.name || ''}`;
    if (!key || fittedKeyRef.current === key) return;
    fittedKeyRef.current = key;
    const t = window.setTimeout(() => {
      fitView({ padding: 0.18, maxZoom: 1, duration: 0 });
    }, 50);
    return () => window.clearTimeout(t);
  }, [project?.id, project?.templateId, project?.name, fitView]);

  return (
    <div className="studio-graph-host" data-no-drag-scroll>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        defaultEdgeOptions={{
          type: 'smoothstep',
        }}
        colorMode="dark"
        nodesDraggable
        nodesConnectable={false}
        elementsSelectable
        proOptions={{ hideAttribution: true }}
        minZoom={0.35}
        maxZoom={1.5}
      >
        <Background gap={18} color="#2a3140" />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable style={{ background: '#12151c' }} />
      </ReactFlow>
    </div>
  );
}

export default function StudioGraphView(props) {
  return (
    <ReactFlowProvider>
      <StudioGraphViewInner {...props} />
    </ReactFlowProvider>
  );
}
