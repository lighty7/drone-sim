import { useSimStore } from '../store';
import type { ProjectileShot } from '../types';

function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function shotToCsv(shot: ProjectileShot): string {
  const lines = ['t,x,y,z'];
  for (const [t, x, y, z] of shot.points) {
    lines.push(`${t.toFixed(4)},${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`);
  }
  return lines.join('\n');
}

export function ProjectileDock() {
  const shots = useSimStore((s) => s.shots);
  const activeShotId = useSimStore((s) => s.activeShotId);
  const shotTime = useSimStore((s) => s.shotTime);
  const isPlayingShot = useSimStore((s) => s.isPlayingShot);
  const selectShot = useSimStore((s) => s.selectShot);
  const deleteShot = useSimStore((s) => s.deleteShot);
  const clearShots = useSimStore((s) => s.clearShots);
  const setShotTime = useSimStore((s) => s.setShotTime);
  const setIsPlayingShot = useSimStore((s) => s.setIsPlayingShot);

  const activeShot = shots.find((sh) => sh.id === activeShotId) ?? shots[shots.length - 1] ?? null;
  const maxTime = activeShot ? Math.max(0.01, activeShot.summary.flight_time_s) : 0.01;

  const handleExportShotsJson = () => {
    if (shots.length === 0) return;
    const payload = shots.map((sh) => ({
      index: sh.index,
      color: sh.color,
      config: sh.config,
      summary: sh.summary,
      hit: sh.hit,
      points: sh.points,
    }));
    downloadFile('projectile-shots.json', JSON.stringify(payload, null, 2), 'application/json');
  };

  return (
    <section className="bottom-dock">
      <div className="timeline-bar">
        <button
          type="button"
          className={`btn ${isPlayingShot ? 'btn-active' : 'btn-primary'}`}
          disabled={!activeShot}
          onClick={() => {
            if (!activeShot) return;
            if (!isPlayingShot && shotTime >= maxTime - 1e-3) {
              setShotTime(0);
            }
            setIsPlayingShot(!isPlayingShot);
          }}
        >
          {isPlayingShot ? 'Pause' : 'Play'}
        </button>

        <button
          type="button"
          className="btn"
          disabled={!activeShot}
          onClick={() => {
            setShotTime(0);
            setIsPlayingShot(true);
          }}
        >
          Replay
        </button>

        <input
          type="range"
          className="time-scrubber"
          min={0}
          max={maxTime}
          step={0.01}
          disabled={!activeShot}
          value={Math.min(maxTime, Math.max(0, shotTime))}
          onChange={(e) => {
            setIsPlayingShot(false);
            setShotTime(Number(e.target.value));
          }}
        />

        <span className="time-readout">
          {shotTime.toFixed(2)}s / {activeShot ? activeShot.summary.flight_time_s.toFixed(2) : '0.00'}s
        </span>

        <button
          type="button"
          className="btn"
          disabled={shots.length === 0}
          onClick={handleExportShotsJson}
        >
          Export Shots JSON
        </button>

        <button
          type="button"
          className="btn"
          disabled={shots.length === 0}
          onClick={clearShots}
        >
          Clear Shots
        </button>
      </div>

      <div className="shots-table-wrap">
        {shots.length === 0 ? (
          <div className="shots-empty">
            No shots yet. Set launch parameters or click ground to aim, then press Launch.
          </div>
        ) : (
          <table className="shots-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Mode</th>
                <th>Launch</th>
                <th>Elev</th>
                <th>Azim</th>
                <th>Range</th>
                <th>Flight</th>
                <th>Max Z</th>
                <th>Impact</th>
                <th>Hit</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {shots.map((sh) => {
                const isActive = activeShot?.id === sh.id;
                return (
                  <tr
                    key={sh.id}
                    className={isActive ? 'active-shot-row' : ''}
                    onClick={() => selectShot(sh.id)}
                  >
                    <td>
                      <span className="shot-dot" style={{ background: sh.color }} />
                      {sh.index}
                    </td>
                    <td>{sh.config.trebuchet.enabled ? 'Treb' : 'Direct'}</td>
                    <td>{sh.summary.launch_speed_mps.toFixed(1)} m/s</td>
                    <td>{sh.config.elevation_deg.toFixed(1)} deg</td>
                    <td>{sh.config.azimuth_deg.toFixed(1)} deg</td>
                    <td>{sh.summary.range_m.toFixed(1)} m</td>
                    <td>{sh.summary.flight_time_s.toFixed(2)} s</td>
                    <td>{sh.summary.max_height_m.toFixed(1)} m</td>
                    <td>{sh.summary.impact_speed_mps.toFixed(1)} m/s</td>
                    <td>{sh.hit}</td>
                    <td className="shot-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => downloadFile(`shot-${sh.index}.csv`, shotToCsv(sh), 'text/csv')}
                      >
                        CSV
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        onClick={() => deleteShot(sh.id)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
