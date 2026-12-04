import { useRef, type ChangeEvent } from 'react';
import { useSimStore } from '../store';

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke later: some browsers (Firefox) drop the download if revoked synchronously.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TopBar() {
  const engineMode = useSimStore((s) => s.engineMode);
  const activeTab = useSimStore((s) => s.activeTab);
  const setActiveTab = useSimStore((s) => s.setActiveTab);
  const config = useSimStore((s) => s.config);
  const isRunning = useSimStore((s) => s.isRunning);
  const runA = useSimStore((s) => s.runA);
  const runB = useSimStore((s) => s.runB);
  const showComparePanel = useSimStore((s) => s.showComparePanel);
  const shots = useSimStore((s) => s.shots);
  const activeShotId = useSimStore((s) => s.activeShotId);

  const importConfigJson = useSimStore((s) => s.importConfigJson);
  const runSimulation = useSimStore((s) => s.runSimulation);
  const loadCsvAsRun = useSimStore((s) => s.loadCsvAsRun);
  const pinRunAToB = useSimStore((s) => s.pinRunAToB);
  const clearRunB = useSimStore((s) => s.clearRunB);
  const setShowComparePanel = useSimStore((s) => s.setShowComparePanel);

  const configInputRef = useRef<HTMLInputElement>(null);
  const csvAInputRef = useRef<HTMLInputElement>(null);
  const csvBInputRef = useRef<HTMLInputElement>(null);

  const handleImportConfig = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    importConfigJson(text);
  };

  const handleCsvUpload = async (slot: 'A' | 'B', e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    loadCsvAsRun(slot, text, file.name);
  };

  const handleExportConfig = () => {
    if (!config) return;
    downloadTextFile('sim-config.json', JSON.stringify(config, null, 2), 'application/json');
  };

  const handleDownloadCsv = () => {
    if (!runA?.csv) return;
    downloadTextFile('telemetry-run-a.csv', runA.csv, 'text/csv');
  };

  const m = runA?.metrics;
  const activeShot = shots.find((sh) => sh.id === activeShotId) ?? shots[shots.length - 1] ?? null;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22d3ee" strokeWidth="2">
            <path d="M12 2v4m0 12v4M2 12h4m12 0h4" />
            <circle cx="12" cy="12" r="3" />
            <circle cx="5" cy="5" r="2" />
            <circle cx="19" cy="5" r="2" />
            <circle cx="5" cy="19" r="2" />
            <circle cx="19" cy="19" r="2" />
          </svg>
          <span>UAV SIM</span>
        </div>

        <span className="engine-badge" title="Active simulation backend">
          <span className={`engine-dot ${engineMode}`} />
          {engineMode}
        </span>

        <div className="tab-group" role="tablist" aria-label="Workspace mode">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sim'}
            className={`tab-btn ${activeTab === 'sim' ? 'active' : ''}`}
            onClick={() => setActiveTab('sim')}
          >
            Sim View
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'projectile'}
            className={`tab-btn ${activeTab === 'projectile' ? 'active' : ''}`}
            onClick={() => setActiveTab('projectile')}
          >
            Projectile
          </button>
        </div>

        {activeTab === 'sim' && m && (
          <div className="summary-strip">
            <span className="summary-item">
              T: <strong>{m.duration_s.toFixed(1)}s</strong>
            </span>
            <span className="summary-item">
              DIST: <strong>{m.distance_m.toFixed(1)}m</strong>
            </span>
            <span className="summary-item">
              ENERGY: <strong>{m.energy_wh.toFixed(2)}Wh</strong>
            </span>
            <span className="summary-item">
              BATT: <strong>{m.battery_end_pct.toFixed(1)}%</strong>
            </span>
            <span className="summary-item">
              HITS: <strong>{m.obstacle_hits}</strong>
            </span>
            <span className={`status-pill ${m.crashed ? 'danger' : m.delivered ? 'ok' : 'warn'}`}>
              {m.crashed ? 'CRASHED' : m.delivered ? 'DELIVERED' : 'INCOMPLETE'}
            </span>
          </div>
        )}

        {activeTab === 'projectile' && activeShot && (
          <div className="summary-strip">
            <span className="summary-item">
              SHOT #{activeShot.index}
            </span>
            <span className="summary-item">
              RNG: <strong>{activeShot.summary.range_m.toFixed(1)}m</strong>
            </span>
            <span className="summary-item">
              TOF: <strong>{activeShot.summary.flight_time_s.toFixed(2)}s</strong>
            </span>
            <span className="summary-item">
              MAX Z: <strong>{activeShot.summary.max_height_m.toFixed(1)}m</strong>
            </span>
            <span className={`status-pill ${activeShot.hit === 'ground' ? 'ok' : activeShot.hit === 'obstacle' ? 'warn' : 'danger'}`}>
              {activeShot.hit.toUpperCase()}
            </span>
          </div>
        )}
      </div>

      <div className="topbar-right">
        <input
          ref={configInputRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={handleImportConfig}
        />
        <input
          ref={csvAInputRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => handleCsvUpload('A', e)}
        />
        <input
          ref={csvBInputRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => handleCsvUpload('B', e)}
        />

        <button
          type="button"
          className="btn"
          disabled={!config}
          onClick={() => configInputRef.current?.click()}
        >
          Import JSON
        </button>
        <button type="button" className="btn" disabled={!config} onClick={handleExportConfig}>
          Export JSON
        </button>

        {activeTab === 'sim' && (
          <>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!config || isRunning}
              onClick={() => void runSimulation()}
            >
              {isRunning ? 'Running...' : 'Run'}
            </button>

            <button type="button" className="btn" disabled={!runA} onClick={handleDownloadCsv}>
              Download CSV
            </button>

            <div className="divider-v" />

            <button type="button" className="btn" onClick={() => csvAInputRef.current?.click()}>
              Load A CSV
            </button>
            <button type="button" className="btn" onClick={() => csvBInputRef.current?.click()}>
              Load B CSV
            </button>
            <button
              type="button"
              className="btn"
              disabled={!runA}
              onClick={pinRunAToB}
              title="Snapshot current Run A as Baseline Run B for comparison"
            >
              Pin A to B
            </button>

            {runB && (
              <>
                <button
                  type="button"
                  className={`btn ${showComparePanel ? 'btn-amber' : ''}`}
                  onClick={() => setShowComparePanel(!showComparePanel)}
                >
                  A/B Metrics
                </button>
                <button type="button" className="btn" onClick={clearRunB}>
                  Clear B
                </button>
              </>
            )}
          </>
        )}
      </div>
    </header>
  );
}
