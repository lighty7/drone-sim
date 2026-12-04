import { useSimStore } from '../store';

interface MetricRowSpec {
  label: string;
  aVal: string;
  bVal: string;
  deltaStr: string;
  deltaClass?: string;
}

function fmtDelta(a: number, b: number, decimals: number, unit: string): { str: string; cls: string } {
  const diff = a - b;
  const sign = diff > 0 ? '+' : '';
  const cls = Math.abs(diff) < 1e-6 ? '' : diff > 0 ? 'delta-pos' : 'delta-neg';
  return { str: `${sign}${diff.toFixed(decimals)}${unit}`, cls };
}

export function MetricsModal() {
  const runA = useSimStore((s) => s.runA);
  const runB = useSimStore((s) => s.runB);
  const showComparePanel = useSimStore((s) => s.showComparePanel);
  const setShowComparePanel = useSimStore((s) => s.setShowComparePanel);

  if (!runA || !runB || !showComparePanel) return null;

  const a = runA.metrics;
  const b = runB.metrics;

  const rows: MetricRowSpec[] = [
    (() => {
      const d = fmtDelta(a.duration_s, b.duration_s, 2, 's');
      return {
        label: 'Duration',
        aVal: `${a.duration_s.toFixed(2)} s`,
        bVal: `${b.duration_s.toFixed(2)} s`,
        deltaStr: d.str,
        deltaClass: d.cls,
      };
    })(),
    (() => {
      const d = fmtDelta(a.distance_m, b.distance_m, 1, 'm');
      return {
        label: 'Distance',
        aVal: `${a.distance_m.toFixed(1)} m`,
        bVal: `${b.distance_m.toFixed(1)} m`,
        deltaStr: d.str,
        deltaClass: d.cls,
      };
    })(),
    (() => {
      const d = fmtDelta(a.energy_wh, b.energy_wh, 2, 'Wh');
      return {
        label: 'Energy Used',
        aVal: `${a.energy_wh.toFixed(2)} Wh`,
        bVal: `${b.energy_wh.toFixed(2)} Wh`,
        deltaStr: d.str,
        deltaClass: d.cls,
      };
    })(),
    (() => {
      const d = fmtDelta(a.battery_end_pct, b.battery_end_pct, 2, '%');
      return {
        label: 'Battery End',
        aVal: `${a.battery_end_pct.toFixed(2)} %`,
        bVal: `${b.battery_end_pct.toFixed(2)} %`,
        deltaStr: d.str,
        deltaClass: d.cls,
      };
    })(),
    (() => {
      const d = fmtDelta(a.max_speed_mps, b.max_speed_mps, 2, 'm/s');
      return {
        label: 'Max Speed',
        aVal: `${a.max_speed_mps.toFixed(2)} m/s`,
        bVal: `${b.max_speed_mps.toFixed(2)} m/s`,
        deltaStr: d.str,
        deltaClass: d.cls,
      };
    })(),
    (() => {
      const d = fmtDelta(a.max_z_m, b.max_z_m, 1, 'm');
      return {
        label: 'Max Altitude',
        aVal: `${a.max_z_m.toFixed(1)} m`,
        bVal: `${b.max_z_m.toFixed(1)} m`,
        deltaStr: d.str,
        deltaClass: d.cls,
      };
    })(),
    (() => {
      const d = fmtDelta(a.mean_power_w, b.mean_power_w, 1, 'W');
      return {
        label: 'Mean Power',
        aVal: `${a.mean_power_w.toFixed(1)} W`,
        bVal: `${b.mean_power_w.toFixed(1)} W`,
        deltaStr: d.str,
        deltaClass: d.cls,
      };
    })(),
    {
      label: 'Obstacle Hits',
      aVal: String(a.obstacle_hits),
      bVal: String(b.obstacle_hits),
      deltaStr: fmtDelta(a.obstacle_hits, b.obstacle_hits, 0, '').str,
      deltaClass: fmtDelta(a.obstacle_hits, b.obstacle_hits, 0, '').cls,
    },
    {
      label: 'Crashed',
      aVal: a.crashed ? 'YES' : 'NO',
      bVal: b.crashed ? 'YES' : 'NO',
      deltaStr: a.crashed === b.crashed ? 'SAME' : 'DIFF',
    },
    {
      label: 'Delivered',
      aVal: a.delivered ? 'YES' : 'NO',
      bVal: b.delivered ? 'YES' : 'NO',
      deltaStr: a.delivered === b.delivered ? 'SAME' : 'DIFF',
    },
  ];

  return (
    <div className="compare-overlay">
      <div className="compare-header">
        <span>Run A vs Run B Comparison</span>
        <button
          type="button"
          className="btn"
          style={{ height: 20, padding: '0 6px', fontSize: 10 }}
          onClick={() => setShowComparePanel(false)}
        >
          Close
        </button>
      </div>
      <table className="compare-table">
        <thead>
          <tr>
            <th>Metric</th>
            <th style={{ color: '#22d3ee' }}>Run A</th>
            <th style={{ color: '#f59e0b' }}>Run B</th>
            <th>Delta (A-B)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td>{r.label}</td>
              <td>{r.aVal}</td>
              <td>{r.bVal}</td>
              <td className={r.deltaClass}>{r.deltaStr}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
