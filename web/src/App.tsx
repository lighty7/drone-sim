import { useEffect } from 'react';
import { MetricsModal } from './components/MetricsModal';
import { ParamPanel } from './components/ParamPanel';
import { ProjectileDock } from './components/ProjectileDock';
import { ProjectilePanel } from './components/ProjectilePanel';
import { TimelinePlots } from './components/TimelinePlots';
import { TopBar } from './components/TopBar';
import { Viewport3D } from './components/Viewport3D';
import { useSimStore } from './store';

export function App() {
  const bootstrap = useSimStore((s) => s.bootstrap);
  const activeTab = useSimStore((s) => s.activeTab);
  const runError = useSimStore((s) => s.runError);
  const validationErrors = useSimStore((s) => s.validationErrors);
  const clearErrors = useSimStore((s) => s.clearErrors);

  const isPlaying = useSimStore((s) => s.isPlaying);
  const playbackSpeed = useSimStore((s) => s.playbackSpeed);
  const runA = useSimStore((s) => s.runA);
  const runB = useSimStore((s) => s.runB);
  const setCurrentTime = useSimStore((s) => s.setCurrentTime);
  const setIsPlaying = useSimStore((s) => s.setIsPlaying);

  const isPlayingShot = useSimStore((s) => s.isPlayingShot);
  const shots = useSimStore((s) => s.shots);
  const activeShotId = useSimStore((s) => s.activeShotId);
  const setShotTime = useSimStore((s) => s.setShotTime);
  const setIsPlayingShot = useSimStore((s) => s.setIsPlayingShot);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!isPlaying || !runA || runA.rows.length === 0) return;

    const tMin = runA.rows[0].t;
    const tMaxA = runA.rows[runA.rows.length - 1].t;
    const tMaxB = runB && runB.rows.length > 0 ? runB.rows[runB.rows.length - 1].t : 0;
    const tMax = Math.max(tMaxA, tMaxB);

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dtReal = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      const cur = useSimStore.getState().currentTime;
      const next = Math.max(tMin, cur + dtReal * playbackSpeed);
      if (next >= tMax) {
        setCurrentTime(tMax);
        setIsPlaying(false);
        return;
      }
      setCurrentTime(next);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackSpeed, runA, runB, setCurrentTime, setIsPlaying]);

  useEffect(() => {
    if (activeTab !== 'projectile' || !isPlayingShot) return;
    const activeShot = shots.find((sh) => sh.id === activeShotId) ?? shots[shots.length - 1] ?? null;
    if (!activeShot || activeShot.points.length === 0) return;

    const tMax = activeShot.summary.flight_time_s;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dtReal = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      const cur = useSimStore.getState().shotTime;
      const next = cur + dtReal;
      if (next >= tMax) {
        setShotTime(tMax);
        setIsPlayingShot(false);
        return;
      }
      setShotTime(next);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [activeTab, isPlayingShot, shots, activeShotId, setShotTime, setIsPlayingShot]);

  return (
    <div className="app-shell">
      <TopBar />

      {(runError || validationErrors.length > 0) && (
        <div className="error-banner" role="alert">
          <div>
            <strong>{runError ?? 'Validation Error'}</strong>
            {validationErrors.length > 0 && (
              <ul className="error-list">
                {validationErrors.slice(0, 8).map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
                {validationErrors.length > 8 && (
                  <li>...and {validationErrors.length - 8} more</li>
                )}
              </ul>
            )}
          </div>
          <button type="button" className="btn" onClick={clearErrors}>
            Dismiss
          </button>
        </div>
      )}

      <main className="workspace-main">
        {activeTab === 'sim' ? <ParamPanel /> : <ProjectilePanel />}
        <div className="center-column">
          <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex' }}>
            <Viewport3D />
            {activeTab === 'sim' && <MetricsModal />}
          </div>
          {activeTab === 'sim' ? <TimelinePlots /> : <ProjectileDock />}
        </div>
      </main>
    </div>
  );
}

export default App;
