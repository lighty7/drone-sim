import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Grid, Html, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { sampleTelemetryAtTime } from '../csv';
import { fetchTerrainGrid, type TerrainGrid } from '../engine';
import { useSimStore } from '../store';
import type { JsonObject, TelemetryRow } from '../types';

function simToThree(x: number, y: number, z: number): [number, number, number] {
  return [x, z, -y];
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

function TerrainMesh({ grid }: { grid: TerrainGrid }) {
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
    <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <meshStandardMaterial color="#2a3b4a" roughness={0.95} metalness={0.05} />
    </mesh>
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
      {/* Vertical drop line and ground shadow ring */}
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
        {/* Central chassis */}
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

        {/* Forward nose cone (+X) */}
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

        {/* 4 Arms + Motors + Spinning Rotors */}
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

interface SceneProps {
  followCam: boolean;
  resetToken: number;
}

function SceneContent({ followCam, resetToken }: SceneProps) {
  const runA = useSimStore((s) => s.runA);
  const runB = useSimStore((s) => s.runB);
  const currentTime = useSimStore((s) => s.currentTime);
  const config = useSimStore((s) => s.config);

  const [terrain, setTerrain] = useState<TerrainGrid | null>(null);
  const worldKey = JSON.stringify(config?.world ?? null);
  useEffect(() => {
    if (!config) return;
    let cancelled = false;
    fetchTerrainGrid(config)
      .then((g) => !cancelled && setTerrain(g))
      .catch(() => !cancelled && setTerrain(null));
    return () => {
      cancelled = true;
    };
    // Terrain depends only on the world section.
  }, [worldKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const worldSize = (() => {
    const v = getSection(config, 'world')?.size_m;
    return typeof v === 'number' && v > 0 ? v : 1000;
  })();
  const half = worldSize / 2;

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

  // Reset camera view when requested
  useEffect(() => {
    const midX = (pickupPos[0] + dropoffPos[0]) * 0.5;
    const midZ = (pickupPos[2] + dropoffPos[2]) * 0.5;
    camera.position.set(midX, 300, midZ + 560);
    if (controlsRef.current) {
      controlsRef.current.target.set(midX, 20, midZ);
      controlsRef.current.update();
    }
    prevTargetRef.current = null;
  }, [resetToken, camera, pickupPos, dropoffPos]);

  // Snap target when followCam turns on
  useEffect(() => {
    if (!followCam) {
      prevTargetRef.current = null;
      return;
    }
    if (sampleA && controlsRef.current) {
      const [tx, ty, tz] = simToThree(sampleA.x, sampleA.y, sampleA.z);
      const nextVec = new THREE.Vector3(tx, ty, tz);
      const offset = camera.position.clone().sub(controlsRef.current.target);
      if (offset.length() > 140) {
        offset.setLength(75);
      }
      controlsRef.current.target.copy(nextVec);
      camera.position.copy(nextVec).add(offset);
      controlsRef.current.update();
      prevTargetRef.current = nextVec;
    }
  }, [followCam]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame(() => {
    if (!followCam || !sampleA || !controlsRef.current) return;
    const [tx, ty, tz] = simToThree(sampleA.x, sampleA.y, sampleA.z);
    const currentPos = new THREE.Vector3(tx, ty, tz);
    if (prevTargetRef.current) {
      const delta = currentPos.clone().sub(prevTargetRef.current);
      camera.position.add(delta);
      controlsRef.current.target.add(delta);
      controlsRef.current.update();
    }
    prevTargetRef.current = currentPos;
  });

  return (
    <>
      <color attach="background" args={['#080c11']} />
      <fog attach="fog" args={['#080c11', 900, 2400]} />

      <ambientLight intensity={0.65} />
      <directionalLight
        position={[220, 380, 180]}
        intensity={1.35}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />

      {/* Ground: engine heightmap when available (wasm), else flat plane (mock) */}
      {terrain ? (
        <TerrainMesh grid={terrain} />
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
          <planeGeometry args={[worldSize, worldSize]} />
          <meshStandardMaterial color="#0d131b" roughness={0.95} metalness={0.05} />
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

      {/* Pickup & Dropoff Markers */}
      <PadMarker position={pickupPos} label="PICKUP" color="#10b981" kind="pickup" />
      <PadMarker position={dropoffPos} label="DROPOFF" color="#f59e0b" kind="dropoff" />

      {/* Flight Paths */}
      {pathB.length >= 2 && (
        <Line points={pathB} color="#f59e0b" lineWidth={1.6} dashed dashSize={6} gapSize={4} />
      )}
      {pathA.length >= 2 && (
        <Line points={pathA} color="#22d3ee" lineWidth={2} />
      )}

      {/* Drones */}
      {sampleB && <DroneMesh sample={sampleB} ghost />}
      {sampleA && <DroneMesh sample={sampleA} />}

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        maxPolarAngle={Math.PI * 0.495}
        minDistance={6}
        maxDistance={1500}
      />
    </>
  );
}

export function Viewport3D() {
  const runA = useSimStore((s) => s.runA);
  const runB = useSimStore((s) => s.runB);
  const currentTime = useSimStore((s) => s.currentTime);
  const followCam = useSimStore((s) => s.followCam);
  const setFollowCam = useSimStore((s) => s.setFollowCam);
  const [resetToken, setResetToken] = useState(0);

  const sampleA = useMemo(
    () => (runA ? sampleTelemetryAtTime(runA.rows, currentTime) : null),
    [runA, currentTime],
  );

  return (
    <div className="viewport-wrap">
      <Canvas shadows camera={{ position: [0, 210, 360], fov: 45, near: 0.5, far: 4000 }}>
        <SceneContent followCam={followCam} resetToken={resetToken} />
      </Canvas>

      {sampleA && (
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
        <button
          type="button"
          className={`btn ${followCam ? 'btn-active' : ''}`}
          onClick={() => setFollowCam(!followCam)}
        >
          Follow Cam
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setFollowCam(false);
            setResetToken((n) => n + 1);
          }}
        >
          Reset View
        </button>
      </div>

      <div className="viewport-legend">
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
        <span className="legend-item">1000 x 1000 m</span>
      </div>
    </div>
  );
}
