import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Grid, Html, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { sampleTelemetryAtTime } from '../csv';
import { fetchObstaclesList, fetchTerrainGrid, type TerrainGrid } from '../engine';
import { useSimStore } from '../store';
import type { JsonObject, ObstacleItem, ProjectileShot, TelemetryRow } from '../types';
import { EditToolbar } from './EditToolbar';

function simToThree(x: number, y: number, z: number): [number, number, number] {
  return [x, z, -y];
}

function threeToSimXY(point: THREE.Vector3): [number, number] {
  return [point.x, -point.z];
}

function simQuatToThree(qw: number, qx: number, qy: number, qz: number): THREE.Quaternion {
  return new THREE.Quaternion(qx, qz, -qy, qw).normalize();
}

function getSection(config: JsonObject | null, key: string): JsonObject | null {
  const v = config?.[key];
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as JsonObject) : null;
}

function asXY(v: unknown): [number, number] | null {
  if (Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number') return [v[0], v[1]];
  return null;
}

/** Pickup = mission.start_xy, dropoff = last mission.waypoints entry (engine contract). */
function missionPads(config: JsonObject | null): { start: [number, number] | null; end: [number, number] | null } {
  const mission = getSection(config, 'mission');
  const start = asXY(mission?.start_xy);
  const wps = mission?.waypoints;
  const end = Array.isArray(wps) && wps.length > 0 ? asXY(wps[wps.length - 1]) : start;
  return { start, end };
}

/** Bilinear terrain height (sim Z) from the engine's grid; 0 when no grid. */
function terrainHeightAt(grid: TerrainGrid | null, x: number, y: number): number {
  if (!grid || grid.n < 2) return 0;
  const { n, size_m, heights } = grid;
  const step = size_m / (n - 1);
  const fx = Math.min(n - 1.0001, Math.max(0, (x + size_m / 2) / step));
  const fy = Math.min(n - 1.0001, Math.max(0, (y + size_m / 2) / step));
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const ax = fx - ix;
  const ay = fy - iy;
  const h = (i: number, j: number) => heights[j * n + i];
  const h0 = h(ix, iy) + (h(ix + 1, iy) - h(ix, iy)) * ax;
  const h1 = h(ix, iy + 1) + (h(ix + 1, iy + 1) - h(ix, iy + 1)) * ax;
  return h0 + (h1 - h0) * ay;
}

function sampleShotAtTime(
  points: [number, number, number, number][],
  t: number,
): [number, number, number] | null {
  if (points.length === 0) return null;
  if (t <= points[0][0]) return [points[0][1], points[0][2], points[0][3]];
  const last = points[points.length - 1];
  if (t >= last[0]) return [last[1], last[2], last[3]];

  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] <= t) lo = mid;
    else hi = mid;
  }
  const a = points[lo];
  const b = points[hi];
  const span = b[0] - a[0];
  const alpha = span > 1e-9 ? (t - a[0]) / span : 0;
  return [
    a[1] + (b[1] - a[1]) * alpha,
    a[2] + (b[2] - a[2]) * alpha,
    a[3] + (b[3] - a[3]) * alpha,
  ];
}

interface TerrainMeshProps {
  grid: TerrainGrid;
  onPointerDown: (e: ThreeEvent<PointerEvent>) => void;
  onPointerMove: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOut: () => void;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
}

function TerrainMesh({ grid, onPointerDown, onPointerMove, onPointerOut, onClick }: TerrainMeshProps) {
  const geometry = useMemo(() => {
    const { n, size_m, heights } = grid;
    const geo = new THREE.PlaneGeometry(size_m, size_m, n - 1, n - 1);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    // PlaneGeometry row 0 is local +Y (= sim +y after the -90deg X rotation); grid row iy is sim y ascending.
    for (let row = 0; row < n; row++) {
      for (let ix = 0; ix < n; ix++) {
        const iy = n - 1 - row;
        pos.setZ(row * n + ix, heights[iy * n + ix]);
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }, [grid]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh
      geometry={geometry}
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerOut={onPointerOut}
      onClick={onClick}
    >
      <meshStandardMaterial color="#2a3b4a" roughness={0.95} metalness={0.05} side={THREE.DoubleSide} />
    </mesh>
  );
}

function ObstacleMeshItem({
  obs,
  baseZ,
  selected,
  selectable,
  onSelect,
}: {
  obs: ObstacleItem;
  baseZ: number;
  selected: boolean;
  selectable: boolean;
  onSelect: (e: ThreeEvent<MouseEvent>) => void;
}) {
  const [px, py, pz] = simToThree(obs.x, obs.y, baseZ);

  return (
    <group
      position={[px, py, pz]}
      onClick={(e) => {
        if (selectable && e.delta <= 5) {
          onSelect(e);
        }
      }}
    >
      {obs.kind === 'tree' && (() => {
        const r = Math.max(0.5, obs.radius);
        const h = Math.max(1, obs.height);
        const trunkH = h * 0.35;
        const canopyH = h * 0.7;
        const trunkR = Math.max(0.25, r * 0.22);
        return (
          <>
            <mesh position={[0, trunkH * 0.5, 0]} castShadow>
              <cylinderGeometry args={[trunkR * 0.85, trunkR, trunkH, 8]} />
              <meshStandardMaterial color="#6b4423" roughness={0.9} />
            </mesh>
            <mesh position={[0, trunkH + canopyH * 0.45, 0]} castShadow>
              <coneGeometry args={[r, canopyH, 12]} />
              <meshStandardMaterial
                color={selected ? '#22d3ee' : '#1f6f43'}
                roughness={0.85}
              />
            </mesh>
          </>
        );
      })()}

      {(obs.kind === 'building' || obs.kind === 'box') && (() => {
        const w = Math.max(0.5, obs.half_x * 2);
        const d = Math.max(0.5, obs.half_y * 2);
        const h = Math.max(0.5, obs.height);
        const color = selected ? '#22d3ee' : obs.kind === 'building' ? '#475569' : '#9a6b3b';
        return (
          <mesh position={[0, h * 0.5, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial color={color} roughness={0.75} metalness={0.15} />
          </mesh>
        );
      })()}

      {obs.kind === 'cylinder' && (() => {
        const r = Math.max(0.5, obs.radius);
        const h = Math.max(0.5, obs.height);
        return (
          <mesh position={[0, h * 0.5, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[r, r, h, 20]} />
            <meshStandardMaterial
              color={selected ? '#22d3ee' : '#64748b'}
              roughness={0.7}
              metalness={0.25}
            />
          </mesh>
        );
      })()}

      {selected && (
        <mesh position={[0, 0.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry
            args={[
              Math.max(obs.radius, obs.half_x, obs.half_y, 2) + 1.2,
              Math.max(obs.radius, obs.half_x, obs.half_y, 2) + 2.4,
              28,
            ]}
          />
          <meshBasicMaterial color="#22d3ee" side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  );
}

interface DroneMeshProps {
  sample: TelemetryRow;
  ghost?: boolean;
}

function DroneMesh({ sample, ghost = false }: DroneMeshProps) {
  const rotorRefs = useRef<Array<THREE.Mesh | null>>([null, null, null, null]);
  const pos = simToThree(sample.x, sample.y, sample.z);
  const quat = useMemo(
    () => simQuatToThree(sample.qw, sample.qx, sample.qy, sample.qz),
    [sample.qw, sample.qx, sample.qy, sample.qz],
  );

  useFrame((_, delta) => {
    const speeds = [sample.w1, sample.w2, sample.w3, sample.w4];
    for (let i = 0; i < 4; i++) {
      const m = rotorRefs.current[i];
      if (!m) continue;
      const dir = i % 2 === 0 ? 1 : -1;
      const omega = Math.max(4, Math.min(35, speeds[i] * 0.03));
      m.rotation.y += dir * omega * delta;
    }
  });

  const bodyColor = ghost ? '#f59e0b' : '#cbd5e1';
  const accentColor = ghost ? '#fbbf24' : '#22d3ee';
  const opacity = ghost ? 0.45 : 1;
  const armAngles = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];
  const armRadius = 1.9;

  return (
    <group>
      {!ghost && (
        <>
          <Line
            points={[
              [pos[0], Math.max(0.05, pos[1]), pos[2]],
              [pos[0], 0.05, pos[2]],
            ]}
            color="#38bdf8"
            lineWidth={1}
            transparent
            opacity={0.45}
            dashed
            dashSize={2}
            gapSize={1.5}
          />
          <mesh position={[pos[0], 0.06, pos[2]]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.6, 2.2, 24]} />
            <meshBasicMaterial color="#22d3ee" transparent opacity={0.45} />
          </mesh>
        </>
      )}

      <group position={pos} quaternion={quat}>
        <mesh castShadow={!ghost}>
          <boxGeometry args={[1.4, 0.42, 0.9]} />
          <meshStandardMaterial
            color={bodyColor}
            metalness={0.5}
            roughness={0.35}
            transparent={ghost}
            opacity={opacity}
          />
        </mesh>

        <mesh position={[0.95, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
          <coneGeometry args={[0.26, 0.55, 8]} />
          <meshStandardMaterial
            color={accentColor}
            emissive={accentColor}
            emissiveIntensity={0.4}
            transparent={ghost}
            opacity={opacity}
          />
        </mesh>

        {armAngles.map((angle, idx) => {
          const ax = Math.cos(angle) * armRadius;
          const az = Math.sin(angle) * armRadius;
          return (
            <group key={idx}>
              <mesh
                position={[ax * 0.5, 0, az * 0.5]}
                rotation={[0, -angle, 0]}
                castShadow={!ghost}
              >
                <boxGeometry args={[armRadius, 0.14, 0.16]} />
                <meshStandardMaterial
                  color="#475569"
                  metalness={0.6}
                  roughness={0.4}
                  transparent={ghost}
                  opacity={opacity}
                />
              </mesh>

              <mesh position={[ax, 0.14, az]} castShadow={!ghost}>
                <cylinderGeometry args={[0.22, 0.24, 0.28, 12]} />
                <meshStandardMaterial
                  color="#1e293b"
                  metalness={0.7}
                  roughness={0.3}
                  transparent={ghost}
                  opacity={opacity}
                />
              </mesh>

              <mesh
                ref={(el) => {
                  rotorRefs.current[idx] = el;
                }}
                position={[ax, 0.34, az]}
              >
                <boxGeometry args={[1.65, 0.03, 0.16]} />
                <meshStandardMaterial
                  color={accentColor}
                  transparent
                  opacity={ghost ? 0.35 : 0.72}
                />
              </mesh>

              <mesh position={[ax, 0.33, az]} rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.78, 0.85, 24]} />
                <meshBasicMaterial
                  color={accentColor}
                  transparent
                  opacity={ghost ? 0.25 : 0.4}
                  side={THREE.DoubleSide}
                />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}

interface PadMarkerProps {
  position: [number, number, number];
  label: string;
  color: string;
  kind: 'pickup' | 'dropoff';
}

function PadMarker({ position, label, color, kind }: PadMarkerProps) {
  return (
    <group position={position}>
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[3.5, 5.0, 32]} />
        <meshBasicMaterial color={color} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.07, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.8, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.35} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 5, 0]}>
        <cylinderGeometry args={[0.18, 0.18, 10, 8]} />
        <meshBasicMaterial color={color} transparent opacity={0.7} />
      </mesh>
      <Html position={[0, 12, 0]} center distanceFactor={280}>
        <div className={`marker-label ${kind}`}>{label}</div>
      </Html>
    </group>
  );
}

function CrashMarker({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh>
        <sphereGeometry args={[2.0, 16, 16]} />
        <meshBasicMaterial color="#ef4444" transparent opacity={0.85} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[3.2, 4.6, 24]} />
        <meshBasicMaterial color="#ef4444" side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 7, 0]}>
        <cylinderGeometry args={[0.2, 0.2, 14, 8]} />
        <meshBasicMaterial color="#ef4444" transparent opacity={0.8} />
      </mesh>
      <Html position={[0, 16, 0]} center distanceFactor={280}>
        <div className="marker-label crash">CRASH</div>
      </Html>
    </group>
  );
}

function ProjectileOverlay({
  shots,
  activeShot,
  shotTime,
  terrain,
  origin,
  azimuthDeg,
}: {
  shots: ProjectileShot[];
  activeShot: ProjectileShot | null;
  shotTime: number;
  terrain: TerrainGrid | null;
  origin: [number, number, number];
  azimuthDeg: number;
}) {
  const ox = origin[0];
  const oy = origin[1];
  const oz = terrainHeightAt(terrain, ox, oy) + origin[2];
  const originThree = simToThree(ox, oy, oz);
  const azRad = (azimuthDeg * Math.PI) / 180;
  const aimEndX = ox + Math.cos(azRad) * 140;
  const aimEndY = oy + Math.sin(azRad) * 140;
  const aimEndThree = simToThree(aimEndX, aimEndY, terrainHeightAt(terrain, aimEndX, aimEndY) + 0.5);

  const animatedPos = useMemo(() => {
    if (!activeShot) return null;
    const p = sampleShotAtTime(activeShot.points, shotTime);
    return p ? simToThree(p[0], p[1], p[2]) : null;
  }, [activeShot, shotTime]);

  return (
    <group>
      {/* Origin marker & aim direction ray */}
      <mesh position={originThree}>
        <sphereGeometry args={[1.4, 14, 14]} />
        <meshBasicMaterial color="#38bdf8" />
      </mesh>
      <Line
        points={[originThree, aimEndThree]}
        color="#38bdf8"
        lineWidth={1.6}
        dashed
        dashSize={6}
        gapSize={4}
      />
      <Html position={[originThree[0], originThree[1] + 8, originThree[2]]} center distanceFactor={280}>
        <div className="marker-label">LAUNCH</div>
      </Html>

      {/* All shot trajectories & landing markers */}
      {shots.map((sh) => {
        const isActive = activeShot?.id === sh.id;
        const pts = sh.points.map((p) => simToThree(p[1], p[2], p[3]));
        const land = simToThree(sh.summary.landing[0], sh.summary.landing[1], sh.summary.landing[2]);
        return (
          <group key={sh.id}>
            {pts.length >= 2 && (
              <Line
                points={pts}
                color={sh.color}
                lineWidth={isActive ? 2.5 : 1.5}
                transparent
                opacity={isActive ? 1 : 0.65}
              />
            )}
            <mesh position={[land[0], land[1] + 0.25, land[2]]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[isActive ? 2.8 : 1.8, isActive ? 4.4 : 2.8, 24]} />
              <meshBasicMaterial color={sh.color} side={THREE.DoubleSide} />
            </mesh>
            {isActive && (
              <Html position={[land[0], land[1] + 10, land[2]]} center distanceFactor={280}>
                <div className="marker-label" style={{ borderColor: sh.color, color: sh.color }}>
                  #{sh.index} ({sh.summary.range_m.toFixed(0)}m)
                </div>
              </Html>
            )}
          </group>
        );
      })}

      {/* Animated projectile sphere */}
      {animatedPos && activeShot && (
        <group position={animatedPos}>
          <mesh castShadow>
            <sphereGeometry args={[1.8, 16, 16]} />
            <meshStandardMaterial
              color={activeShot.color}
              emissive={activeShot.color}
              emissiveIntensity={0.6}
            />
          </mesh>
          <Line
            points={[
              [0, 0, 0],
              [0, -Math.max(0, animatedPos[1]), 0],
            ]}
            color={activeShot.color}
            lineWidth={1}
            transparent
            opacity={0.45}
            dashed
            dashSize={2}
            gapSize={2}
          />
        </group>
      )}
    </group>
  );
}

function FlyCameraController({ active }: { active: boolean }) {
  const { camera, gl } = useThree();
  const keysRef = useRef<Set<string>>(new Set());
  const yawRef = useRef(0);
  const pitchRef = useRef(0);
  const draggingRef = useRef(false);
  const lastPtrRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    if (!active) {
      if (document.pointerLockElement === gl.domElement) {
        document.exitPointerLock?.();
      }
      keysRef.current.clear();
      draggingRef.current = false;
      return;
    }

    const euler = new THREE.Euler(0, 0, 0, 'YXZ').setFromQuaternion(camera.quaternion);
    pitchRef.current = THREE.MathUtils.clamp(euler.x, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
    yawRef.current = euler.y;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keysRef.current.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const dom = gl.domElement;
    const sens = 0.0024;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      draggingRef.current = true;
      lastPtrRef.current = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = () => {
      draggingRef.current = false;
    };
    const onDoubleClick = () => {
      try {
        if (document.pointerLockElement !== dom) {
          dom.requestPointerLock?.();
        } else {
          document.exitPointerLock?.();
        }
      } catch {
        // Ignore pointer lock rejection
      }
    };
    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === dom) {
        yawRef.current -= e.movementX * sens;
        pitchRef.current = THREE.MathUtils.clamp(
          pitchRef.current - e.movementY * sens,
          -Math.PI / 2 + 0.02,
          Math.PI / 2 - 0.02,
        );
      } else if (draggingRef.current) {
        const dx = e.clientX - lastPtrRef.current.x;
        const dy = e.clientY - lastPtrRef.current.y;
        lastPtrRef.current = { x: e.clientX, y: e.clientY };
        yawRef.current -= dx * sens;
        pitchRef.current = THREE.MathUtils.clamp(
          pitchRef.current - dy * sens,
          -Math.PI / 2 + 0.02,
          Math.PI / 2 - 0.02,
        );
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('mousemove', onMouseMove);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('mousemove', onMouseMove);
    };
  }, [active, camera, gl]);

  useFrame((_, delta) => {
    if (!active) return;
    const euler = new THREE.Euler(pitchRef.current, yawRef.current, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler);

    const keys = keysRef.current;
    const speed =
      keys.has('ShiftLeft') || keys.has('ShiftRight') ? 240 : 75;
    const step = speed * Math.min(0.1, delta);

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const move = new THREE.Vector3();

    if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(forward);
    if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(forward);
    if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right);
    if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right);
    if (keys.has('KeyE') || keys.has('Space')) move.y += 1;
    if (keys.has('KeyQ') || keys.has('KeyC')) move.y -= 1;

    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(step);
      camera.position.add(move);
    }
  });

  return null;
}

function SceneContent() {
  const activeTab = useSimStore((s) => s.activeTab);
  const runA = useSimStore((s) => s.runA);
  const runB = useSimStore((s) => s.runB);
  const currentTime = useSimStore((s) => s.currentTime);
  const config = useSimStore((s) => s.config);
  const cameraMode = useSimStore((s) => s.cameraMode);
  const resetViewToken = useSimStore((s) => s.resetViewToken);
  const topViewToken = useSimStore((s) => s.topViewToken);

  const editMode = useSimStore((s) => s.editMode);
  const editTool = useSimStore((s) => s.editTool);
  const brushRadius = useSimStore((s) => s.brushRadius);
  const brushStrength = useSimStore((s) => s.brushStrength);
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
  const selectedObstacleIndex = useSimStore((s) => s.selectedObstacleIndex);

  const appendTerrainFeature = useSimStore((s) => s.appendTerrainFeature);
  const addObstacle = useSimStore((s) => s.addObstacle);
  const setSelectedObstacleIndex = useSimStore((s) => s.setSelectedObstacleIndex);
  const setPickupXY = useSimStore((s) => s.setPickupXY);
  const setDropoffXY = useSimStore((s) => s.setDropoffXY);

  const projectileConfig = useSimStore((s) => s.projectileConfig);
  const shots = useSimStore((s) => s.shots);
  const activeShotId = useSimStore((s) => s.activeShotId);
  const shotTime = useSimStore((s) => s.shotTime);
  const setProjectileAzimuth = useSimStore((s) => s.setProjectileAzimuth);

  const [terrain, setTerrain] = useState<TerrainGrid | null>(null);
  const [obstacles, setObstacles] = useState<ObstacleItem[]>([]);
  const [isDraggingEdit, setIsDraggingEdit] = useState(false);
  const [hoverSimPos, setHoverSimPos] = useState<[number, number] | null>(null);

  const activeDragToolRef = useRef<'brush' | 'pickup' | 'dropoff' | null>(null);
  const lastStampRef = useRef<[number, number] | null>(null);

  const worldKey = JSON.stringify(config?.world ?? null);

  // Debounced fetch of terrain_grid and obstacles_list on world edits
  useEffect(() => {
    if (!config) return;
    let cancelled = false;
    const terrainTimer = window.setTimeout(() => {
      fetchTerrainGrid(config)
        .then((g) => {
          if (!cancelled) setTerrain(g);
        })
        .catch(() => {
          if (!cancelled) setTerrain(null);
        });
    }, 100);

    const obsTimer = window.setTimeout(() => {
      fetchObstaclesList(config)
        .then((list) => {
          if (!cancelled) setObstacles(list);
        })
        .catch(() => {
          if (!cancelled) setObstacles([]);
        });
    }, 70);

    return () => {
      cancelled = true;
      window.clearTimeout(terrainTimer);
      window.clearTimeout(obsTimer);
    };
  }, [worldKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clear edit drag state on global pointerup
  useEffect(() => {
    const onUp = () => {
      if (activeDragToolRef.current !== null) {
        activeDragToolRef.current = null;
        lastStampRef.current = null;
        setIsDraggingEdit(false);
      }
    };
    window.addEventListener('pointerup', onUp);
    return () => window.removeEventListener('pointerup', onUp);
  }, []);

  const worldSize = (() => {
    const w = getSection(config, 'world');
    const v = w?.size_m ?? w?.size_x_m;
    return typeof v === 'number' && v > 0 ? v : 1000;
  })();
  const half = worldSize / 2;

  const explicitObstacleCount = (() => {
    const raw = getSection(config, 'world')?.obstacles;
    return Array.isArray(raw) ? raw.length : 0;
  })();

  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const prevTargetRef = useRef<THREE.Vector3 | null>(null);
  const { camera } = useThree();

  const pathA = useMemo<[number, number, number][]>(
    () => (runA ? runA.rows.map((r) => simToThree(r.x, r.y, r.z)) : []),
    [runA],
  );

  const pathB = useMemo<[number, number, number][]>(
    () => (runB ? runB.rows.map((r) => simToThree(r.x, r.y, r.z)) : []),
    [runB],
  );

  const sampleA = useMemo(
    () => (runA ? sampleTelemetryAtTime(runA.rows, currentTime) : null),
    [runA, currentTime],
  );

  const sampleB = useMemo(
    () => (runB ? sampleTelemetryAtTime(runB.rows, currentTime) : null),
    [runB, currentTime],
  );

  const crashPos = useMemo<[number, number, number] | null>(() => {
    if (!runA?.metrics.crashed || runA.rows.length === 0) return null;
    const last = runA.rows[runA.rows.length - 1];
    return simToThree(last.x, last.y, last.z);
  }, [runA]);

  const pads = useMemo(() => missionPads(config), [config]);

  const pickupPos = useMemo<[number, number, number]>(() => {
    const first = runA?.rows[0];
    const [px, py] = pads.start ?? [first?.x ?? 0, first?.y ?? 0];
    return simToThree(px, py, terrainHeightAt(terrain, px, py));
  }, [pads, runA, terrain]);

  const dropoffPos = useMemo<[number, number, number]>(() => {
    const last = runA?.rows[runA.rows.length - 1];
    const [dx, dy] = pads.end ?? [last?.x ?? 0, last?.y ?? 0];
    return simToThree(dx, dy, terrainHeightAt(terrain, dx, dy));
  }, [pads, runA, terrain]);

  const activeShot = useMemo(
    () => shots.find((sh) => sh.id === activeShotId) ?? shots[shots.length - 1] ?? null,
    [shots, activeShotId],
  );

  const worldBorderPoints = useMemo<[number, number, number][]>(
    () => [
      [-half, 0.1, -half],
      [half, 0.1, -half],
      [half, 0.1, half],
      [-half, 0.1, half],
      [-half, 0.1, -half],
    ],
    [half],
  );

  // Reset view when requested
  useEffect(() => {
    const midX = (pickupPos[0] + dropoffPos[0]) * 0.5;
    const midZ = (pickupPos[2] + dropoffPos[2]) * 0.5;
    camera.position.set(midX, 300, midZ + 560);
    if (controlsRef.current) {
      controlsRef.current.target.set(midX, 20, midZ);
      controlsRef.current.update();
    }
    prevTargetRef.current = null;
  }, [resetViewToken]); // eslint-disable-line react-hooks/exhaustive-deps

  // Top-down view when requested
  useEffect(() => {
    if (topViewToken === 0) return;
    const midX = (pickupPos[0] + dropoffPos[0]) * 0.5;
    const midZ = (pickupPos[2] + dropoffPos[2]) * 0.5;
    camera.position.set(midX, 880, midZ + 0.01);
    if (controlsRef.current) {
      controlsRef.current.target.set(midX, 0, midZ);
      controlsRef.current.update();
    }
    prevTargetRef.current = null;
  }, [topViewToken]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow target (drone in sim tab, projectile in projectile tab)
  const getFollowPoint = (): THREE.Vector3 | null => {
    if (activeTab === 'projectile' && activeShot) {
      const p = sampleShotAtTime(activeShot.points, shotTime);
      if (!p) return null;
      const [tx, ty, tz] = simToThree(p[0], p[1], p[2]);
      return new THREE.Vector3(tx, ty, tz);
    }
    if (sampleA) {
      const [tx, ty, tz] = simToThree(sampleA.x, sampleA.y, sampleA.z);
      return new THREE.Vector3(tx, ty, tz);
    }
    return null;
  };

  useEffect(() => {
    if (cameraMode !== 'follow') {
      prevTargetRef.current = null;
      return;
    }
    const nextVec = getFollowPoint();
    if (nextVec && controlsRef.current) {
      const offset = camera.position.clone().sub(controlsRef.current.target);
      if (offset.length() > 140) {
        offset.setLength(75);
      }
      controlsRef.current.target.copy(nextVec);
      camera.position.copy(nextVec).add(offset);
      controlsRef.current.update();
      prevTargetRef.current = nextVec;
    }
  }, [cameraMode]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame(() => {
    if (cameraMode !== 'follow' || !controlsRef.current) return;
    const currentPos = getFollowPoint();
    if (!currentPos) return;
    if (prevTargetRef.current) {
      const delta = currentPos.clone().sub(prevTargetRef.current);
      camera.position.add(delta);
      controlsRef.current.target.add(delta);
      controlsRef.current.update();
    }
    prevTargetRef.current = currentPos;
  });

  const stampBrush = (sx: number, sy: number) => {
    const kind = editTool === 'lower' ? 'pit' : editTool === 'flatten' ? 'flat' : 'hill';
    appendTerrainFeature({
      kind,
      x: Number(sx.toFixed(1)),
      y: Number(sy.toFixed(1)),
      radius: brushRadius,
      height: brushStrength,
    });
    lastStampRef.current = [sx, sy];
  };

  const handleGroundPointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0 || cameraMode === 'fly') return;
    if (activeTab !== 'sim' || !editMode) return;
    const [sx, sy] = threeToSimXY(e.point);
    if (editTool === 'raise' || editTool === 'lower' || editTool === 'flatten') {
      e.stopPropagation();
      activeDragToolRef.current = 'brush';
      setIsDraggingEdit(true);
      stampBrush(sx, sy);
    } else if (editTool === 'move_pickup') {
      e.stopPropagation();
      activeDragToolRef.current = 'pickup';
      setIsDraggingEdit(true);
      setPickupXY(sx, sy);
    } else if (editTool === 'move_dropoff') {
      e.stopPropagation();
      activeDragToolRef.current = 'dropoff';
      setIsDraggingEdit(true);
      setDropoffXY(sx, sy);
    }
  };

  const handleGroundPointerMove = (e: ThreeEvent<PointerEvent>) => {
    const [sx, sy] = threeToSimXY(e.point);
    if (activeTab === 'sim' && editMode && (editTool === 'raise' || editTool === 'lower' || editTool === 'flatten')) {
      setHoverSimPos([sx, sy]);
    } else if (hoverSimPos !== null) {
      setHoverSimPos(null);
    }

    const dragKind = activeDragToolRef.current;
    if (!dragKind) return;
    e.stopPropagation();
    if (dragKind === 'brush') {
      const last = lastStampRef.current;
      if (!last || Math.hypot(sx - last[0], sy - last[1]) >= Math.max(4, brushRadius * 0.35)) {
        stampBrush(sx, sy);
      }
    } else if (dragKind === 'pickup') {
      setPickupXY(sx, sy);
    } else if (dragKind === 'dropoff') {
      setDropoffXY(sx, sy);
    }
  };

  const handleGroundClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.button !== 0 || e.delta > 5 || cameraMode === 'fly') return;
    const [sx, sy] = threeToSimXY(e.point);
    const rx = Number(sx.toFixed(1));
    const ry = Number(sy.toFixed(1));

    if (activeTab === 'projectile') {
      if (!projectileConfig) return;
      const dx = sx - projectileConfig.origin[0];
      const dy = sy - projectileConfig.origin[1];
      if (Math.hypot(dx, dy) > 0.1) {
        setProjectileAzimuth((Math.atan2(dy, dx) * 180) / Math.PI);
      }
      return;
    }

    if (!editMode) return;
    if (editTool === 'place_tree') {
      addObstacle({
        kind: 'tree',
        x: rx,
        y: ry,
        radius: placeTreeRadius,
        height: placeTreeHeight,
        half_x: 0,
        half_y: 0,
      });
    } else if (editTool === 'place_cylinder') {
      addObstacle({
        kind: 'cylinder',
        x: rx,
        y: ry,
        radius: placeCylinderRadius,
        height: placeCylinderHeight,
        half_x: 0,
        half_y: 0,
      });
    } else if (editTool === 'place_building') {
      addObstacle({
        kind: 'building',
        x: rx,
        y: ry,
        radius: 0,
        height: placeBuildingHeight,
        half_x: placeBuildingHalfX,
        half_y: placeBuildingHalfY,
      });
    } else if (editTool === 'place_box') {
      addObstacle({
        kind: 'box',
        x: rx,
        y: ry,
        radius: 0,
        height: placeBoxHeight,
        half_x: placeBoxHalfX,
        half_y: placeBoxHalfY,
      });
    } else if (editTool === 'select_obstacle') {
      setSelectedObstacleIndex(null);
    }
  };

  const brushRingColor =
    editTool === 'lower' ? '#f59e0b' : editTool === 'flatten' ? '#a855f7' : '#22d3ee';

  return (
    <>
      <color attach="background" args={['#080c11']} />
      <fog attach="fog" args={['#080c11', 1200, 3200]} />

      <ambientLight intensity={0.65} />
      <directionalLight
        position={[220, 380, 180]}
        intensity={1.35}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />

      {/* Ground: heightmap from terrain_grid when available, else flat clickable plane */}
      {terrain ? (
        <TerrainMesh
          grid={terrain}
          onPointerDown={handleGroundPointerDown}
          onPointerMove={handleGroundPointerMove}
          onPointerOut={() => setHoverSimPos(null)}
          onClick={handleGroundClick}
        />
      ) : (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, 0]}
          receiveShadow
          onPointerDown={handleGroundPointerDown}
          onPointerMove={handleGroundPointerMove}
          onPointerOut={() => setHoverSimPos(null)}
          onClick={handleGroundClick}
        >
          <planeGeometry args={[worldSize, worldSize]} />
          <meshStandardMaterial color="#0d131b" roughness={0.95} metalness={0.05} side={THREE.DoubleSide} />
        </mesh>
      )}

      {!terrain && (
        <Grid
          args={[worldSize, worldSize]}
          position={[0, 0.03, 0]}
          cellSize={20}
          cellThickness={0.5}
          cellColor="#182230"
          sectionSize={100}
          sectionThickness={1}
          sectionColor="#29384a"
          fadeDistance={1600}
          fadeStrength={1.2}
        />
      )}

      <Line points={worldBorderPoints} color="#334155" lineWidth={1.2} />

      {/* Brush preview ring */}
      {hoverSimPos && activeTab === 'sim' && editMode && (
        <mesh
          position={simToThree(
            hoverSimPos[0],
            hoverSimPos[1],
            terrainHeightAt(terrain, hoverSimPos[0], hoverSimPos[1]) + 0.35,
          )}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[Math.max(1, brushRadius - 1.2), brushRadius, 40]} />
          <meshBasicMaterial color={brushRingColor} transparent opacity={0.85} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Obstacles from obstacles_list (explicit + forest) */}
      {obstacles.map((obs, idx) => (
        <ObstacleMeshItem
          key={`${obs.kind}-${idx}-${obs.x.toFixed(1)}-${obs.y.toFixed(1)}`}
          obs={obs}
          baseZ={terrainHeightAt(terrain, obs.x, obs.y)}
          selected={activeTab === 'sim' && editMode && idx < explicitObstacleCount && idx === selectedObstacleIndex}
          selectable={activeTab === 'sim' && editMode && editTool === 'select_obstacle'}
          onSelect={(e) => {
            e.stopPropagation();
            setSelectedObstacleIndex(idx < explicitObstacleCount ? idx : null);
          }}
        />
      ))}

      {/* Sim View objects */}
      {activeTab === 'sim' && (
        <>
          <PadMarker position={pickupPos} label="PICKUP" color="#10b981" kind="pickup" />
          <PadMarker position={dropoffPos} label="DROPOFF" color="#f59e0b" kind="dropoff" />

          {pathB.length >= 2 && (
            <Line points={pathB} color="#f59e0b" lineWidth={1.6} dashed dashSize={6} gapSize={4} />
          )}
          {pathA.length >= 2 && <Line points={pathA} color="#22d3ee" lineWidth={2} />}

          {crashPos && <CrashMarker position={crashPos} />}

          {sampleB && <DroneMesh sample={sampleB} ghost />}
          {sampleA && <DroneMesh sample={sampleA} />}
        </>
      )}

      {/* Projectile View objects */}
      {activeTab === 'projectile' && projectileConfig && (
        <ProjectileOverlay
          shots={shots}
          activeShot={activeShot}
          shotTime={shotTime}
          terrain={terrain}
          origin={projectileConfig.origin}
          azimuthDeg={projectileConfig.azimuth_deg}
        />
      )}

      <FlyCameraController active={cameraMode === 'fly'} />

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enabled={cameraMode !== 'fly' && !isDraggingEdit}
        enableDamping
        dampingFactor={0.08}
        enableRotate
        enablePan
        enableZoom
        screenSpacePanning
        minPolarAngle={0}
        maxPolarAngle={Math.PI}
        minDistance={4}
        maxDistance={2500}
      />
    </>
  );
}

export function Viewport3D() {
  const activeTab = useSimStore((s) => s.activeTab);
  const runA = useSimStore((s) => s.runA);
  const runB = useSimStore((s) => s.runB);
  const currentTime = useSimStore((s) => s.currentTime);
  const cameraMode = useSimStore((s) => s.cameraMode);
  const setCameraMode = useSimStore((s) => s.setCameraMode);
  const triggerTopDown = useSimStore((s) => s.triggerTopDown);
  const triggerResetView = useSimStore((s) => s.triggerResetView);
  const editMode = useSimStore((s) => s.editMode);
  const setEditMode = useSimStore((s) => s.setEditMode);
  const shots = useSimStore((s) => s.shots);

  const sampleA = useMemo(
    () => (runA ? sampleTelemetryAtTime(runA.rows, currentTime) : null),
    [runA, currentTime],
  );

  return (
    <div className="viewport-wrap">
      <Canvas shadows camera={{ position: [0, 210, 360], fov: 45, near: 0.5, far: 5000 }}>
        <SceneContent />
      </Canvas>

      {/* The edit toolbar takes the HUD's top-left slot while editing. */}
      {activeTab === 'sim' && sampleA && !editMode && (
        <div className="viewport-hud">
          <div className="hud-cell">
            <span>T</span>
            {sampleA.t.toFixed(2)}s
          </div>
          <div className="hud-cell">
            <span>XYZ</span>
            {sampleA.x.toFixed(1)}, {sampleA.y.toFixed(1)}, {sampleA.z.toFixed(1)}m
          </div>
          <div className="hud-cell">
            <span>SPD</span>
            {sampleA.speed.toFixed(2)}m/s
          </div>
          <div className="hud-cell">
            <span>THRUST</span>
            {sampleA.thrust_n.toFixed(1)}N
          </div>
          <div className="hud-cell">
            <span>PWR</span>
            {sampleA.power_w.toFixed(0)}W
          </div>
          <div className="hud-cell">
            <span>BATT</span>
            {sampleA.battery_pct.toFixed(1)}%
          </div>
        </div>
      )}

      <div className="viewport-controls">
        <div className="cam-btn-group" role="group" aria-label="Camera modes">
          <button
            type="button"
            className={`btn ${cameraMode === 'orbit' ? 'btn-active' : ''}`}
            onClick={() => setCameraMode('orbit')}
          >
            Orbit
          </button>
          <button
            type="button"
            className={`btn ${cameraMode === 'fly' ? 'btn-active' : ''}`}
            onClick={() => setCameraMode('fly')}
            title="WASD+QE move, Shift faster, drag or double-click for pointer lock"
          >
            Fly
          </button>
          <button
            type="button"
            className={`btn ${cameraMode === 'top' ? 'btn-active' : ''}`}
            onClick={triggerTopDown}
          >
            Top-down
          </button>
          <button
            type="button"
            className={`btn ${cameraMode === 'follow' ? 'btn-active' : ''}`}
            onClick={() => setCameraMode(cameraMode === 'follow' ? 'orbit' : 'follow')}
          >
            Follow drone
          </button>
          <button type="button" className="btn" onClick={triggerResetView}>
            Reset view
          </button>
        </div>

        {activeTab === 'sim' && (
          <button
            type="button"
            className={`btn ${editMode ? 'btn-amber' : ''}`}
            onClick={() => setEditMode(!editMode)}
          >
            {editMode ? 'Exit Edit' : 'Edit Terrain'}
          </button>
        )}
      </div>

      {cameraMode === 'fly' && (
        <div className="fly-hint">
          Fly: WASD + QE move, Shift = faster, drag or double-click for mouse lock (Esc unlock)
        </div>
      )}

      {activeTab === 'sim' && <EditToolbar />}

      <div className="viewport-legend">
        {activeTab === 'sim' ? (
          <>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: '#22d3ee' }} />
              Run A
            </span>
            {runB && (
              <span className="legend-item">
                <span className="legend-swatch" style={{ background: '#f59e0b' }} />
                Run B
              </span>
            )}
            {runA?.metrics.crashed && (
              <span className="legend-item">
                <span className="legend-swatch" style={{ background: '#ef4444' }} />
                Crash
              </span>
            )}
          </>
        ) : (
          <span className="legend-item">
            Shots: {shots.length} (click ground to aim)
          </span>
        )}
        <span className="legend-item">1000 x 1000 m</span>
      </div>
    </div>
  );
}
