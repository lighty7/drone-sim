import { useEffect, useMemo, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { sampleTelemetryAtTime } from '../csv';
import { useSimStore } from '../store';
import type { TelemetryRow } from '../types';

const SPEED_OPTIONS = [0.25, 0.5, 1, 2, 4] as const;

type ChannelKey = 'battery_pct' | 'power_w' | 'thrust_n' | 'speed' | 'z';

interface ChannelSpec {
  key: ChannelKey;
  label: string;
  unit: string;
  color: string;
  decimals: number;
}

const CHANNELS: ChannelSpec[] = [
  { key: 'battery_pct', label: 'battery_pct', unit: '%', color: '#10b981', decimals: 1 },
  { key: 'power_w', label: 'power_w', unit: 'W', color: '#fb923c', decimals: 0 },
  { key: 'thrust_n', label: 'thrust_n', unit: 'N', color: '#22d3ee', decimals: 1 },
  { key: 'speed', label: 'speed', unit: 'm/s', color: '#60a5fa', decimals: 2 },
  { key: 'z', label: 'z', unit: 'm', color: '#2dd4bf', decimals: 1 },
];

function buildAlignedSeries(
  rowsA: TelemetryRow[],
  rowsB: TelemetryRow[] | null,
  key: ChannelKey,
): uPlot.AlignedData {
  if (!rowsB || rowsB.length === 0) {
    return [
      rowsA.map((r) => r.t),
      rowsA.map((r) => r[key]),
    ];
  }

  // Merge timestamps cleanly so runs with different durations/rates overlay accurately
  const tSet = new Set<number>();
  for (const r of rowsA) tSet.add(Number(r.t.toFixed(4)));
  for (const r of rowsB) tSet.add(Number(r.t.toFixed(4)));
  const times = Array.from(tSet).sort((a, b) => a - b);

  const aMin = rowsA[0]?.t ?? 0;
  const aMax = rowsA[rowsA.length - 1]?.t ?? 0;
  const bMin = rowsB[0]?.t ?? 0;
  const bMax = rowsB[rowsB.length - 1]?.t ?? 0;

  const yA: (number | null)[] = new Array(times.length);
  const yB: (number | null)[] = new Array(times.length);

  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (t >= aMin - 1e-6 && t <= aMax + 1e-6) {
      yA[i] = sampleTelemetryAtTime(rowsA, t)?.[key] ?? null;
    } else {
      yA[i] = null;
    }
    if (t >= bMin - 1e-6 && t <= bMax + 1e-6) {
      yB[i] = sampleTelemetryAtTime(rowsB, t)?.[key] ?? null;
    } else {
      yB[i] = null;
    }
  }

  return [times, yA, yB];
}

interface ChannelChartProps {
  spec: ChannelSpec;
  rowsA: TelemetryRow[];
  rowsB: TelemetryRow[] | null;
  currentTime: number;
  valA: number | null;
  valB: number | null;
  onSeek: (t: number) => void;
}

function ChannelChart({
  spec,
  rowsA,
  rowsB,
  currentTime,
  valA,
  valB,
  onSeek,
}: ChannelChartProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const timeRef = useRef(currentTime);
  const onSeekRef = useRef(onSeek);
  timeRef.current = currentTime;
  onSeekRef.current = onSeek;

  const hasB = Boolean(rowsB && rowsB.length > 0);

  const alignedData = useMemo(
    () => buildAlignedSeries(rowsA, rowsB, spec.key),
    [rowsA, rowsB, spec.key],
  );

  // Create/recreate uPlot when data structure or series count changes
  useEffect(() => {
    const host = hostRef.current;
    if (!host || rowsA.length === 0) return;

    const width = Math.max(120, host.clientWidth);
    const height = Math.max(80, host.clientHeight);

    const series: uPlot.Series[] = [
      {},
      {
        label: 'A',
        stroke: spec.color,
        width: 1.5,
      },
    ];
    if (hasB) {
      series.push({
        label: 'B',
        stroke: '#f59e0b',
        width: 1.3,
        dash: [4, 3],
      });
    }

    const opts: uPlot.Options = {
      width,
      height,
      pxAlign: 0,
      legend: { show: false },
      cursor: {
        y: false,
        points: { show: false },
        drag: { x: false, y: false },
      },
      scales: {
        x: { time: false },
      },
      axes: [
        {
          stroke: '#64748b',
          grid: { stroke: '#1b2430', width: 1 },
          ticks: { stroke: '#232e3d', width: 1 },
          font: '9px ui-monospace, monospace',
          size: 20,
          values: (_u, vals) => vals.map((v) => `${Math.round(v)}s`),
        },
        {
          stroke: '#64748b',
          grid: { stroke: '#1b2430', width: 1 },
          ticks: { stroke: '#232e3d', width: 1 },
          font: '9px ui-monospace, monospace',
          size: 40,
        },
      ],
      series,
      hooks: {
        draw: [
          (u) => {
            const t = timeRef.current;
            const xMin = u.scales.x.min;
            const xMax = u.scales.x.max;
            if (xMin === undefined || xMax === undefined || t < xMin || t > xMax) return;
            const cx = u.valToPos(t, 'x', true);
            const { top, height: plotH } = u.bbox;
            const ctx = u.ctx;
            ctx.save();
            ctx.strokeStyle = '#e2e8f0';
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(cx, top);
            ctx.lineTo(cx, top + plotH);
            ctx.stroke();
            ctx.restore();
          },
        ],
      },
    };

    const chart = new uPlot(opts, alignedData, host);
    plotRef.current = chart;

    const seekFromMouse = (clientX: number) => {
      const rect = chart.over.getBoundingClientRect();
      if (rect.width <= 0) return;
      const relX = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const tVal = chart.posToVal(relX, 'x');
      if (Number.isFinite(tVal)) {
        onSeekRef.current(tVal);
      }
    };

    let dragging = false;
    const handleMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      dragging = true;
      seekFromMouse(e.clientX);
    };
    const handleMouseMove = (e: MouseEvent) => {
      if (!dragging) return;
      seekFromMouse(e.clientX);
    };
    const handleMouseUp = () => {
      dragging = false;
    };

    chart.over.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 40 || rect.height < 40) return;
      chart.setSize({
        width: Math.floor(rect.width),
        height: Math.floor(rect.height),
      });
    });
    observer.observe(host);

    return () => {
      observer.disconnect();
      chart.over.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      chart.destroy();
      plotRef.current = null;
    };
  }, [alignedData, hasB, spec.color]);

  // Redraw playhead cursor on timeline scrub/playback
  useEffect(() => {
    plotRef.current?.redraw(false);
  }, [currentTime]);

  return (
    <div className="plot-card">
      <div className="plot-card-header">
        <span className="plot-title">
          {spec.label} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({spec.unit})</span>
        </span>
        <span className="plot-values">
          <span className="plot-val-a" style={{ color: spec.color }}>
            {valA !== null ? valA.toFixed(spec.decimals) : '--'}
          </span>
          {hasB && (
            <span className="plot-val-b">
              {valB !== null ? valB.toFixed(spec.decimals) : '--'}
            </span>
          )}
        </span>
      </div>
      <div ref={hostRef} className="plot-canvas-host" />
    </div>
  );
}

export function TimelinePlots() {
  const runA = useSimStore((s) => s.runA);
  const runB = useSimStore((s) => s.runB);
  const currentTime = useSimStore((s) => s.currentTime);
  const isPlaying = useSimStore((s) => s.isPlaying);
  const playbackSpeed = useSimStore((s) => s.playbackSpeed);

  const setCurrentTime = useSimStore((s) => s.setCurrentTime);
  const setIsPlaying = useSimStore((s) => s.setIsPlaying);
  const togglePlay = useSimStore((s) => s.togglePlay);
  const setPlaybackSpeed = useSimStore((s) => s.setPlaybackSpeed);

  const rowsA = runA?.rows ?? [];
  const rowsB = runB?.rows ?? null;

  const tMin = rowsA[0]?.t ?? 0;
  const tMaxA = rowsA[rowsA.length - 1]?.t ?? 0;
  const tMaxB = rowsB && rowsB.length > 0 ? rowsB[rowsB.length - 1].t : 0;
  const tMax = Math.max(tMaxA, tMaxB, tMin + 0.01);

  const sampleA = useMemo(() => sampleTelemetryAtTime(rowsA, currentTime), [rowsA, currentTime]);
  const sampleB = useMemo(
    () => (rowsB ? sampleTelemetryAtTime(rowsB, currentTime) : null),
    [rowsB, currentTime],
  );

  const handleSeek = (t: number) => {
    const clamped = Math.max(tMin, Math.min(tMax, t));
    setCurrentTime(clamped);
  };

  return (
    <section className="bottom-dock">
      <div className="timeline-bar">
        <button
          type="button"
          className={`btn ${isPlaying ? 'btn-active' : 'btn-primary'}`}
          disabled={rowsA.length === 0}
          onClick={() => {
            if (!isPlaying && currentTime >= tMax - 1e-3) {
              setCurrentTime(tMin);
            }
            togglePlay();
          }}
        >
          {isPlaying ? 'Pause' : 'Play'}
        </button>

        <button
          type="button"
          className="btn"
          disabled={rowsA.length === 0}
          onClick={() => {
            setIsPlaying(false);
            setCurrentTime(tMin);
          }}
        >
          Reset
        </button>

        <input
          type="range"
          className="time-scrubber"
          min={tMin}
          max={tMax}
          step={0.01}
          disabled={rowsA.length === 0}
          value={Math.min(tMax, Math.max(tMin, currentTime))}
          onChange={(e) => {
            setIsPlaying(false);
            handleSeek(Number(e.target.value));
          }}
        />

        <span className="time-readout">
          {currentTime.toFixed(2)}s / {tMax.toFixed(2)}s
        </span>

        <div className="speed-group" aria-label="Playback speed">
          {SPEED_OPTIONS.map((spd) => (
            <button
              key={spd}
              type="button"
              className={`speed-btn ${playbackSpeed === spd ? 'active' : ''}`}
              onClick={() => setPlaybackSpeed(spd)}
            >
              {spd}x
            </button>
          ))}
        </div>
      </div>

      <div className="plots-grid">
        {CHANNELS.map((spec) => (
          <ChannelChart
            key={spec.key}
            spec={spec}
            rowsA={rowsA}
            rowsB={rowsB}
            currentTime={currentTime}
            valA={sampleA ? sampleA[spec.key] : null}
            valB={sampleB ? sampleB[spec.key] : null}
            onSeek={(t) => {
              setIsPlaying(false);
              handleSeek(t);
            }}
          />
        ))}
      </div>
    </section>
  );
}
