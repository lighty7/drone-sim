import { useEffect, useState } from 'react';
import { useSimStore } from '../store';
import type { ProjectileConfig } from '../types';

function ResetIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

function NumField({
  label,
  value,
  defaultValue,
  disabled,
  onChange,
  onReset,
}: {
  label: string;
  value: number;
  defaultValue: number;
  disabled?: boolean;
  onChange: (v: number) => void;
  onReset: () => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const dirty = value !== defaultValue;

  return (
    <div className="param-leaf">
      <span className={`param-label ${dirty ? 'modified' : ''}`}>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        className="param-input"
        disabled={disabled}
        value={focused ? draft : String(value)}
        onFocus={() => {
          setFocused(true);
          setDraft(String(value));
        }}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const n = Number(raw);
          if (raw.trim() !== '' && Number.isFinite(n)) onChange(n);
        }}
        onBlur={() => {
          setFocused(false);
          const n = Number(draft);
          if (draft.trim() !== '' && Number.isFinite(n)) onChange(n);
          else setDraft(String(value));
        }}
      />
      <button
        type="button"
        className={`reset-leaf-btn ${dirty ? 'dirty' : ''}`}
        disabled={!dirty}
        title={`Reset ${label} to ${defaultValue}`}
        onClick={onReset}
      >
        <ResetIcon />
      </button>
    </div>
  );
}

export function ProjectilePanel() {
  const def = useSimStore((s) => s.defaultProjectileConfig);
  const cfg = useSimStore((s) => s.projectileConfig);
  const isLaunching = useSimStore((s) => s.isLaunchingProjectile);
  const projectileError = useSimStore((s) => s.projectileError);
  const shots = useSimStore((s) => s.shots);
  const activeShotId = useSimStore((s) => s.activeShotId);

  const setProjectileConfig = useSimStore((s) => s.setProjectileConfig);
  const resetProjectileConfig = useSimStore((s) => s.resetProjectileConfig);
  const launchProjectile = useSimStore((s) => s.launchProjectile);

  if (!def || !cfg) {
    return (
      <aside className="param-panel">
        <div className="panel-header">
          <span className="panel-title">Projectile</span>
        </div>
        <div style={{ padding: 12, color: 'var(--text-muted)' }}>
          Loading default_projectile_config()...
        </div>
      </aside>
    );
  }

  const update = (patch: Partial<ProjectileConfig>) => {
    setProjectileConfig({ ...cfg, ...patch });
  };

  const updateOrigin = (idx: 0 | 1 | 2, val: number) => {
    const nextOrigin: [number, number, number] = [...cfg.origin] as [number, number, number];
    nextOrigin[idx] = val;
    update({ origin: nextOrigin });
  };

  const updateTreb = (patch: Partial<ProjectileConfig['trebuchet']>) => {
    update({ trebuchet: { ...cfg.trebuchet, ...patch } });
  };

  const isDirty = JSON.stringify(cfg) !== JSON.stringify(def);
  const activeShot = shots.find((sh) => sh.id === activeShotId) ?? shots[shots.length - 1] ?? null;

  return (
    <aside className="param-panel">
      <div className="panel-header">
        <span className="panel-title">Projectile</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="btn"
            disabled={!isDirty}
            onClick={resetProjectileConfig}
          >
            Reset
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isLaunching}
            onClick={() => void launchProjectile()}
          >
            {isLaunching ? 'Launching...' : 'Launch'}
          </button>
        </div>
      </div>

      <div className="param-tree">
        <div className="proj-aim-hint">
          Click on the 3D ground to set aim azimuth.
        </div>

        {projectileError && (
          <div className="proj-error">{projectileError}</div>
        )}

        <section className="param-section">
          <div className="param-section-header" style={{ cursor: 'default' }}>
            <span className="param-section-title">Ballistics</span>
          </div>
          <div className="param-section-body">
            <NumField
              label="mass_kg"
              value={cfg.mass_kg}
              defaultValue={def.mass_kg}
              onChange={(v) => update({ mass_kg: v })}
              onReset={() => update({ mass_kg: def.mass_kg })}
            />
            <NumField
              label={cfg.trebuchet.enabled ? 'speed_mps (treb)' : 'speed_mps'}
              value={cfg.speed_mps}
              defaultValue={def.speed_mps}
              disabled={cfg.trebuchet.enabled}
              onChange={(v) => update({ speed_mps: v })}
              onReset={() => update({ speed_mps: def.speed_mps })}
            />
            <NumField
              label="elevation_deg"
              value={cfg.elevation_deg}
              defaultValue={def.elevation_deg}
              onChange={(v) => update({ elevation_deg: v })}
              onReset={() => update({ elevation_deg: def.elevation_deg })}
            />
            <NumField
              label="azimuth_deg"
              value={cfg.azimuth_deg}
              defaultValue={def.azimuth_deg}
              onChange={(v) => update({ azimuth_deg: v })}
              onReset={() => update({ azimuth_deg: def.azimuth_deg })}
            />
            <NumField
              label="origin.x"
              value={cfg.origin[0]}
              defaultValue={def.origin[0]}
              onChange={(v) => updateOrigin(0, v)}
              onReset={() => updateOrigin(0, def.origin[0])}
            />
            <NumField
              label="origin.y"
              value={cfg.origin[1]}
              defaultValue={def.origin[1]}
              onChange={(v) => updateOrigin(1, v)}
              onReset={() => updateOrigin(1, def.origin[1])}
            />
            <NumField
              label="origin.z_agl"
              value={cfg.origin[2]}
              defaultValue={def.origin[2]}
              onChange={(v) => updateOrigin(2, v)}
              onReset={() => updateOrigin(2, def.origin[2])}
            />
            <NumField
              label="drag_cd"
              value={cfg.drag_cd}
              defaultValue={def.drag_cd}
              onChange={(v) => update({ drag_cd: v })}
              onReset={() => update({ drag_cd: def.drag_cd })}
            />
            <NumField
              label="area_m2"
              value={cfg.area_m2}
              defaultValue={def.area_m2}
              onChange={(v) => update({ area_m2: v })}
              onReset={() => update({ area_m2: def.area_m2 })}
            />
            <div className="param-leaf">
              <span className={`param-label ${cfg.use_environment !== def.use_environment ? 'modified' : ''}`}>
                use_environment
              </span>
              <div className="param-checkbox-wrap">
                <input
                  type="checkbox"
                  className="param-checkbox"
                  checked={cfg.use_environment}
                  onChange={(e) => update({ use_environment: e.target.checked })}
                />
              </div>
              <button
                type="button"
                className={`reset-leaf-btn ${cfg.use_environment !== def.use_environment ? 'dirty' : ''}`}
                disabled={cfg.use_environment === def.use_environment}
                onClick={() => update({ use_environment: def.use_environment })}
              >
                <ResetIcon />
              </button>
            </div>
            <NumField
              label="dt"
              value={cfg.dt}
              defaultValue={def.dt}
              onChange={(v) => update({ dt: v })}
              onReset={() => update({ dt: def.dt })}
            />
            <NumField
              label="max_time_s"
              value={cfg.max_time_s}
              defaultValue={def.max_time_s}
              onChange={(v) => update({ max_time_s: v })}
              onReset={() => update({ max_time_s: def.max_time_s })}
            />
          </div>
        </section>

        <section className="param-section">
          <div className="param-section-header" style={{ cursor: 'default' }}>
            <span className="param-section-title">Trebuchet</span>
          </div>
          <div className="param-section-body">
            <div className="param-leaf">
              <span
                className={`param-label ${
                  cfg.trebuchet.enabled !== def.trebuchet.enabled ? 'modified' : ''
                }`}
              >
                enabled
              </span>
              <div className="param-checkbox-wrap">
                <input
                  type="checkbox"
                  className="param-checkbox"
                  checked={cfg.trebuchet.enabled}
                  onChange={(e) => updateTreb({ enabled: e.target.checked })}
                />
              </div>
              <button
                type="button"
                className={`reset-leaf-btn ${
                  cfg.trebuchet.enabled !== def.trebuchet.enabled ? 'dirty' : ''
                }`}
                disabled={cfg.trebuchet.enabled === def.trebuchet.enabled}
                onClick={() => updateTreb({ enabled: def.trebuchet.enabled })}
              >
                <ResetIcon />
              </button>
            </div>
            <NumField
              label="counterweight_kg"
              value={cfg.trebuchet.counterweight_kg}
              defaultValue={def.trebuchet.counterweight_kg}
              disabled={!cfg.trebuchet.enabled}
              onChange={(v) => updateTreb({ counterweight_kg: v })}
              onReset={() => updateTreb({ counterweight_kg: def.trebuchet.counterweight_kg })}
            />
            <NumField
              label="drop_height_m"
              value={cfg.trebuchet.drop_height_m}
              defaultValue={def.trebuchet.drop_height_m}
              disabled={!cfg.trebuchet.enabled}
              onChange={(v) => updateTreb({ drop_height_m: v })}
              onReset={() => updateTreb({ drop_height_m: def.trebuchet.drop_height_m })}
            />
            <NumField
              label="efficiency"
              value={cfg.trebuchet.efficiency}
              defaultValue={def.trebuchet.efficiency}
              disabled={!cfg.trebuchet.enabled}
              onChange={(v) => updateTreb({ efficiency: v })}
              onReset={() => updateTreb({ efficiency: def.trebuchet.efficiency })}
            />
            <NumField
              label="arm_ratio"
              value={cfg.trebuchet.arm_ratio}
              defaultValue={def.trebuchet.arm_ratio}
              disabled={!cfg.trebuchet.enabled}
              onChange={(v) => updateTreb({ arm_ratio: v })}
              onReset={() => updateTreb({ arm_ratio: def.trebuchet.arm_ratio })}
            />
          </div>
        </section>

        {activeShot && (
          <section className="param-section">
            <div className="param-section-header" style={{ cursor: 'default' }}>
              <span className="param-section-title">
                <span
                  className="shot-dot"
                  style={{ background: activeShot.color }}
                />
                Shot #{activeShot.index} Result
              </span>
              <span className={`status-pill ${activeShot.hit === 'ground' ? 'ok' : activeShot.hit === 'obstacle' ? 'warn' : 'danger'}`}>
                {activeShot.hit}
              </span>
            </div>
            <div className="param-section-body proj-metrics-grid">
              <div>
                <span>Range</span>
                <strong>{activeShot.summary.range_m.toFixed(2)} m</strong>
              </div>
              <div>
                <span>Flight Time</span>
                <strong>{activeShot.summary.flight_time_s.toFixed(2)} s</strong>
              </div>
              <div>
                <span>Max Height</span>
                <strong>{activeShot.summary.max_height_m.toFixed(2)} m</strong>
              </div>
              <div>
                <span>Impact Speed</span>
                <strong>{activeShot.summary.impact_speed_mps.toFixed(2)} m/s</strong>
              </div>
              <div>
                <span>Launch Speed</span>
                <strong>{activeShot.summary.launch_speed_mps.toFixed(2)} m/s</strong>
              </div>
              <div>
                <span>Hit Type</span>
                <strong>{activeShot.hit}</strong>
              </div>
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
