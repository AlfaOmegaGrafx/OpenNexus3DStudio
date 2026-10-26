import React, { useState } from 'react';
import {
  getDefaultModelForFeature,
  getModelsForTaskType,
  isQuadRemeshModel,
  PIPELINE_MESH_DECIMATION_MAX,
  PIPELINE_MESH_DECIMATION_TARGET,
} from '../library/aiModelsCatalog.js';

const fieldStyle = {
  width: '100%',
  boxSizing: 'border-box',
  background: 'rgba(21, 24, 31, 0.72)',
  color: '#e8edf5',
  border: '1px solid rgba(138, 153, 180, 0.35)',
  borderRadius: 5,
  padding: '2px 4px',
};

const RETOPO_MODELS = getModelsForTaskType('mesh-retopology');
const UV_MODELS = getModelsForTaskType('mesh-uv-unwrapping');

/**
 * Same model dropdowns as the task panel. Feature fields stay stacked,
 * so Instant Meshes smoothing and AutoUV island size stay on screen
 * while another model is selected.
 */
export default function AdjusterMeshTools({ disabled = false, onRun }) {
  const [retopo, setRetopo] = useState(
    () => getDefaultModelForFeature('mesh-retopology') || RETOPO_MODELS[0]?.value || '',
  );
  const [uv, setUv] = useState(
    () => getDefaultModelForFeature('mesh-uv-unwrapping') || UV_MODELS[0]?.value || '',
  );
  const [faces, setFaces] = useState(PIPELINE_MESH_DECIMATION_TARGET);
  const [smooth, setSmooth] = useState(2);
  const [cone, setCone] = useState(50);
  const [islands, setIslands] = useState(80);

  const runRetopo = () => {
    if (disabled || typeof onRun !== 'function' || !retopo) return;
    if (retopo === 'instant_meshes_retopology') {
      const ok = window.confirm(
        'Instant Meshes rebuilds the surface. Textures are not kept, and thin parts such as fingers can open holes. Continue?',
      );
      if (!ok) return;
    }
    if (retopo === 'autoremesher_retopology') {
      const ok = window.confirm(
        'Quad Retopology rebuilds the surface. Textures and UVs are not kept. Continue?',
      );
      if (!ok) return;
    }
    const modelParameters = { target_face_count: faces };
    if (retopo === 'instant_meshes_retopology') modelParameters.smooth_iterations = smooth;
    onRun({
      taskType: 'mesh-retopology',
      model_preference: retopo,
      output_format: isQuadRemeshModel(retopo) ? 'obj' : 'glb',
      target_face_count: faces,
      model_parameters: modelParameters,
    });
  };

  const runUv = () => {
    if (disabled || typeof onRun !== 'function' || !uv) return;
    const modelParameters = {};
    if (uv === 'autouv_uv_unwrapping') {
      modelParameters.max_cone_deg = cone;
      modelParameters.refine_target_faces = islands;
    }
    onRun({
      taskType: 'mesh-uv-unwrapping',
      model_preference: uv,
      output_format: 'glb',
      model_parameters: modelParameters,
    });
  };

  return (
    <div className="m2m-field">
      <label>3D Mesh Retopology</label>
      <select value={retopo} disabled={disabled} onChange={(e) => setRetopo(e.target.value)}>
        {RETOPO_MODELS.map((model) => (
          <option key={model.value} value={model.value}>{model.label}</option>
        ))}
      </select>
      <label>
        {isQuadRemeshModel(retopo) ? 'Target quads' : 'Target triangles'}
        <input
          type="number"
          min={1000}
          max={PIPELINE_MESH_DECIMATION_MAX}
          step={1000}
          value={faces}
          disabled={disabled}
          onChange={(e) => setFaces(Number(e.target.value) || PIPELINE_MESH_DECIMATION_TARGET)}
          style={fieldStyle}
        />
      </label>
      <label>
        Smooth iterations
        <input
          type="number"
          min={0}
          max={10}
          step={1}
          value={smooth}
          disabled={disabled}
          onChange={(e) => setSmooth(Number(e.target.value) || 0)}
          style={fieldStyle}
        />
      </label>
      <div className="m2m-toolbar">
        <button type="button" disabled={disabled} onClick={runRetopo}>
          Run retopo
        </button>
      </div>

      <label>UV Unwrapping</label>
      <select value={uv} disabled={disabled} onChange={(e) => setUv(e.target.value)}>
        {UV_MODELS.map((model) => (
          <option key={model.value} value={model.value}>{model.label}</option>
        ))}
      </select>
      <label>
        Curvature cap
        <input
          type="number"
          min={15}
          max={89}
          step={1}
          value={cone}
          disabled={disabled}
          onChange={(e) => setCone(Number(e.target.value) || 50)}
          style={fieldStyle}
        />
      </label>
      <label>
        Island size
        <input
          type="number"
          min={8}
          max={2000}
          step={1}
          value={islands}
          disabled={disabled}
          onChange={(e) => setIslands(Number(e.target.value) || 80)}
          style={fieldStyle}
        />
      </label>
      <div className="m2m-toolbar">
        <button type="button" disabled={disabled} onClick={runUv}>
          Run UV
        </button>
      </div>
    </div>
  );
}
