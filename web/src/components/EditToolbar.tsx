import { useEffect, useState } from 'react';
import { useSimStore } from '../store';
import type { EditTool, ForestConfig, JsonObject, ObstacleItem } from '../types';

function readForest(config: JsonObject | null): ForestConfig {
  const world = config?.world;
  const f =
    world && typeof world === 'object' && !Array.isArray(world)
      ? (world as JsonObject).forest
      : undefined;
  const obj = f && typeof f === 'object' && !Array.isArray(f) ? (f as JsonObject) : {};
  const n = (k: string, def: number) => (typeof obj[k] === 'number' ? (obj[k] as number) : def);
  return {
    enabled: Boolean(obj.enabled),
    count: n('count', 40),
    seed: n('seed', 1),
    min_height: n('min_height', 8),
    max_height: n('max_height', 22),
    radius_min: n('radius_min', 1.5),
    radius_max: n('radius_max', 4.0),
    center_x: n('center_x', 0),
    center_y: n('center_y', 0),
    extent: n('extent', 350),
  };
}

function readExplicitObstacles(config: JsonObject | null): ObstacleItem[] {
  const world = config?.world;
  const obs =
    world && typeof world === 'object' && !Array.isArray(world)
      ? (world as JsonObject).obstacles
      : undefined;
  return Array.isArray(obs) ? (obs as unknown as ObstacleItem[]) : [];
}

function readFeaturesCount(config: JsonObject | null): number {
  const world = config?.world;
  const terrain =
    world && typeof world === 'object' && !Array.isArray(world)
      ? (world as JsonObject).terrain
      : undefined;
  const features =
    terrain && typeof terrain === 'object' && !Array.isArray(terrain)
      ? (terrain as JsonObject).features
      : undefined;
  return Array.isArray(features) ? features.length : 0;
}

const TOOL_BUTTONS: Array<{ id: EditTool; label: string }> = [
  { id: 'none', label: 'Pan' },
  { id: 'raise', label: 'Raise' },
  { id: 'lower', label: 'Lower' },
  { id: 'flatten', label: 'Flatten' },
  { id: 'place_tree', label: 'Tree' },
  { id: 'place_building', label: 'Building' },
  { id: 'place_box', label: 'Box' },
  { id: 'place_cylinder', label: 'Cylinder' },
  { id: 'select_obstacle', label: 'Select' },
  { id: 'move_pickup', label: 'Pickup' },
  { id: 'move_dropoff', label: 'Dropoff' },
];

export function EditToolbar() {
  const editMode = useSimStore((s) => s.editMode);
  const editTool = useSimStore((s) => s.editTool);
  const setEditTool = useSimStore((s) => s.setEditTool);
  const brushRadius = useSimStore((s) => s.brushRadius);
  const setBrushRadius = useSimStore((s) => s.setBrushRadius);
  const brushStrength = useSimStore((s) => s.brushStrength);
  const setBrushStrength = useSimStore((s) => s.setBrushStrength);

  const placeTreeRadius = useSimStore((s) => s.placeTreeRadius);
  const placeTreeHeight = useSimStore((s) => s.placeTreeHeight);
  const placeBuildingHalfX = useSimStore((s) => s.placeBuildingHalfX);
  const placeBuildingHalfY = useSimStore((s) => s.placeBuildingHalfY);
  const placeBuildingHeight = useSimStore((s) => s.placeBuildingHeight);
  const placeBoxHalfX = useSimStore((s) => s.placeBoxHalfX);
  const placeBoxHalfY = useSimStore((s) => s.placeBoxHalfY);
  const placeBoxHeight = useSimStore((s) => s.placeBoxHeight);
  const placeCylinderRadius = useSimStore((s) => s.placeCylinderRadius);
  const placeCylinderHeight = useSimStore((s) => s.placeCylinderHeight);
  const setPlaceSize = useSimStore((s) => s.setPlaceSize);

  const selectedObstacleIndex = useSimStore((s) => s.selectedObstacleIndex);
  const removeObstacle = useSimStore((s) => s.removeObstacle);
  const clearExplicitObstacles = useSimStore((s) => s.clearExplicitObstacles);
  const undoTerrainFeature = useSimStore((s) => s.undoTerrainFeature);
  const clearTerrainFeatures = useSimStore((s) => s.clearTerrainFeatures);
  const updateForest = useSimStore((s) => s.updateForest);
  const regenerateForest = useSimStore((s) => s.regenerateForest);
  const config = useSimStore((s) => s.config);

  const [showForest, setShowForest] = useState(false);

  const obstacles = readExplicitObstacles(config);
  const selectedObs =
    selectedObstacleIndex !== null && selectedObstacleIndex >= 0 && selectedObstacleIndex < obstacles.length
      ? obstacles[selectedObstacleIndex]
      : null;
  const featureCount = readFeaturesCount(config);
  const forest = readForest(config);

  // Keyboard Delete / Backspace removes selected obstacle
  useEffect(() => {
    if (!editMode || selectedObstacleIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeObstacle(selectedObstacleIndex);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editMode, selectedObstacleIndex, removeObstacle]);

  if (!editMode) return null;

  const isBrush = editTool === 'raise' || editTool === 'lower' || editTool === 'flatten';

  return (
    <div className="edit-toolbar">
      <div className="edit-tool-row">
        {TOOL_BUTTONS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`btn btn-xs ${editTool === t.id ? 'btn-active' : ''}`}
            onClick={() => setEditTool(t.id)}
          >
            {t.label}
          </button>
        ))}
        <button
          type="button"
          className={`btn btn-xs ${showForest ? 'btn-active' : ''}`}
          onClick={() => setShowForest((v) => !v)}
        >
          Forest{forest.enabled ? ` (${forest.count})` : ''}
        </button>
      </div>

      {isBrush && (
        <div className="edit-subrow">
          <label className="edit-slider-label">
            <span>Radius {brushRadius}m</span>
            <input
              type="range"
              min={10}
              max={200}
              step={5}
              value={brushRadius}
              onChange={(e) => setBrushRadius(Number(e.target.value))}
            />
          </label>
          <label className="edit-slider-label">
            <span>
              {editTool === 'flatten' ? `Target Z ${brushStrength}m` : `Strength ${brushStrength}m`}
            </span>
            <input
              type="range"
              min={editTool === 'flatten' ? -10 : 1}
              max={50}
              step={1}
              value={brushStrength}
              onChange={(e) => setBrushStrength(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className="btn btn-xs"
            disabled={featureCount === 0}
            onClick={undoTerrainFeature}
          >
            Undo ({featureCount})
          </button>
          <button
            type="button"
            className="btn btn-xs"
            disabled={featureCount === 0}
            onClick={clearTerrainFeatures}
          >
            Clear Terrain
          </button>
        </div>
      )}

      {editTool === 'place_tree' && (
        <div className="edit-subrow">
          <span className="edit-hint">Click ground to place Tree:</span>
          <label className="edit-num-label">
            R (m)
            <input
              type="number"
              className="edit-num-input"
              min={0.5}
              step={0.5}
              value={placeTreeRadius}
              onChange={(e) => setPlaceSize('placeTreeRadius', Math.max(0.5, Number(e.target.value) || 1))}
            />
          </label>
          <label className="edit-num-label">
            H (m)
            <input
              type="number"
              className="edit-num-input"
              min={1}
              step={1}
              value={placeTreeHeight}
              onChange={(e) => setPlaceSize('placeTreeHeight', Math.max(1, Number(e.target.value) || 5))}
            />
          </label>
        </div>
      )}

      {editTool === 'place_cylinder' && (
        <div className="edit-subrow">
          <span className="edit-hint">Click ground to place Cylinder:</span>
          <label className="edit-num-label">
            R (m)
            <input
              type="number"
              className="edit-num-input"
              min={0.5}
              step={0.5}
              value={placeCylinderRadius}
              onChange={(e) =>
                setPlaceSize('placeCylinderRadius', Math.max(0.5, Number(e.target.value) || 1))
              }
            />
          </label>
          <label className="edit-num-label">
            H (m)
            <input
              type="number"
              className="edit-num-input"
              min={1}
              step={1}
              value={placeCylinderHeight}
              onChange={(e) =>
                setPlaceSize('placeCylinderHeight', Math.max(1, Number(e.target.value) || 5))
              }
            />
          </label>
        </div>
      )}

      {editTool === 'place_building' && (
        <div className="edit-subrow">
          <span className="edit-hint">Click ground to place Building:</span>
          <label className="edit-num-label">
            Half X
            <input
              type="number"
              className="edit-num-input"
              min={1}
              step={1}
              value={placeBuildingHalfX}
              onChange={(e) =>
                setPlaceSize('placeBuildingHalfX', Math.max(1, Number(e.target.value) || 5))
              }
            />
          </label>
          <label className="edit-num-label">
            Half Y
            <input
              type="number"
              className="edit-num-input"
              min={1}
              step={1}
              value={placeBuildingHalfY}
              onChange={(e) =>
                setPlaceSize('placeBuildingHalfY', Math.max(1, Number(e.target.value) || 5))
              }
            />
          </label>
          <label className="edit-num-label">
            H (m)
            <input
              type="number"
              className="edit-num-input"
              min={1}
              step={1}
              value={placeBuildingHeight}
              onChange={(e) =>
                setPlaceSize('placeBuildingHeight', Math.max(1, Number(e.target.value) || 10))
              }
            />
          </label>
        </div>
      )}

      {editTool === 'place_box' && (
        <div className="edit-subrow">
          <span className="edit-hint">Click ground to place Box:</span>
          <label className="edit-num-label">
            Half X
            <input
              type="number"
              className="edit-num-input"
              min={0.5}
              step={0.5}
              value={placeBoxHalfX}
              onChange={(e) => setPlaceSize('placeBoxHalfX', Math.max(0.5, Number(e.target.value) || 2))}
            />
          </label>
          <label className="edit-num-label">
            Half Y
            <input
              type="number"
              className="edit-num-input"
              min={0.5}
              step={0.5}
              value={placeBoxHalfY}
              onChange={(e) => setPlaceSize('placeBoxHalfY', Math.max(0.5, Number(e.target.value) || 2))}
            />
          </label>
          <label className="edit-num-label">
            H (m)
            <input
              type="number"
              className="edit-num-input"
              min={1}
              step={1}
              value={placeBoxHeight}
              onChange={(e) => setPlaceSize('placeBoxHeight', Math.max(1, Number(e.target.value) || 5))}
            />
          </label>
        </div>
      )}

      {editTool === 'select_obstacle' && (
        <div className="edit-subrow">
          {selectedObs ? (
            <>
              <span className="edit-hint">
                Selected #{selectedObstacleIndex}: {selectedObs.kind} ({selectedObs.x.toFixed(1)},{' '}
                {selectedObs.y.toFixed(1)}, h={selectedObs.height.toFixed(1)}m)
              </span>
              <button
                type="button"
                className="btn btn-xs btn-danger"
                onClick={() => selectedObstacleIndex !== null && removeObstacle(selectedObstacleIndex)}
              >
                Delete
              </button>
            </>
          ) : (
            <span className="edit-hint">
              Click an obstacle to select ({obstacles.length} explicit).
            </span>
          )}
          {obstacles.length > 0 && (
            <button type="button" className="btn btn-xs" onClick={clearExplicitObstacles}>
              Clear All ({obstacles.length})
            </button>
          )}
        </div>
      )}

      {(editTool === 'move_pickup' || editTool === 'move_dropoff') && (
        <div className="edit-subrow">
          <span className="edit-hint">
            Click or drag on ground to move {editTool === 'move_pickup' ? 'Pickup (mission.start_xy)' : 'Dropoff (last waypoint)'}.
          </span>
        </div>
      )}

      {showForest && (
        <div className="edit-forest-grid">
          <label className="edit-check-label">
            <input
              type="checkbox"
              checked={forest.enabled}
              onChange={(e) => updateForest({ enabled: e.target.checked })}
            />
            Enabled
          </label>
          <label className="edit-num-label">
            Count
            <input
              type="number"
              className="edit-num-input"
              min={0}
              max={1000}
              value={forest.count}
              onChange={(e) => updateForest({ count: Math.max(0, Number(e.target.value) || 0) })}
            />
          </label>
          <label className="edit-num-label">
            Min H
            <input
              type="number"
              className="edit-num-input"
              min={1}
              value={forest.min_height}
              onChange={(e) => updateForest({ min_height: Math.max(1, Number(e.target.value) || 1) })}
            />
          </label>
          <label className="edit-num-label">
            Max H
            <input
              type="number"
              className="edit-num-input"
              min={1}
              value={forest.max_height}
              onChange={(e) => updateForest({ max_height: Math.max(1, Number(e.target.value) || 1) })}
            />
          </label>
          <label className="edit-num-label">
            R Min
            <input
              type="number"
              className="edit-num-input"
              min={0.5}
              step={0.5}
              value={forest.radius_min}
              onChange={(e) => updateForest({ radius_min: Math.max(0.5, Number(e.target.value) || 0.5) })}
            />
          </label>
          <label className="edit-num-label">
            R Max
            <input
              type="number"
              className="edit-num-input"
              min={0.5}
              step={0.5}
              value={forest.radius_max}
              onChange={(e) => updateForest({ radius_max: Math.max(0.5, Number(e.target.value) || 0.5) })}
            />
          </label>
          <label className="edit-num-label">
            Center X
            <input
              type="number"
              className="edit-num-input"
              value={forest.center_x}
              onChange={(e) => updateForest({ center_x: Number(e.target.value) || 0 })}
            />
          </label>
          <label className="edit-num-label">
            Center Y
            <input
              type="number"
              className="edit-num-input"
              value={forest.center_y}
              onChange={(e) => updateForest({ center_y: Number(e.target.value) || 0 })}
            />
          </label>
          <label className="edit-num-label">
            Extent
            <input
              type="number"
              className="edit-num-input"
              min={10}
              value={forest.extent}
              onChange={(e) => updateForest({ extent: Math.max(10, Number(e.target.value) || 100) })}
            />
          </label>
          <label className="edit-num-label">
            Seed
            <input
              type="number"
              className="edit-num-input"
              value={forest.seed}
              onChange={(e) => updateForest({ seed: Math.floor(Number(e.target.value) || 1) })}
            />
          </label>
          <button type="button" className="btn btn-xs btn-primary" onClick={regenerateForest}>
            Regenerate
          </button>
        </div>
      )}
    </div>
  );
}
