import { useEffect, useState } from 'react';
import { useSimStore } from '../store';
import type { JsonObject, JsonValue } from '../types';

function isPlainObject(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function valuesEqual(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function countDirtyLeaves(cur: JsonValue | undefined, def: JsonValue | undefined): number {
  if (isPlainObject(def)) {
    const curObj = isPlainObject(cur) ? cur : {};
    return Object.keys(def).reduce(
      (sum, key) => sum + countDirtyLeaves(curObj[key], def[key]),
      0,
    );
  }
  return valuesEqual(cur, def) ? 0 : 1;
}

function matchesFilter(key: string, val: JsonValue, query: string): boolean {
  if (!query) return true;
  if (key.toLowerCase().includes(query)) return true;
  if (isPlainObject(val)) {
    return Object.entries(val).some(([childK, childV]) => matchesFilter(childK, childV, query));
  }
  return false;
}

function ResetIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      style={{
        transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
        transition: 'transform 0.12s',
      }}
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

interface NumberInputProps {
  value: number;
  onCommit: (next: number) => void;
}

function NumberLeafInput({ value, onCommit }: NumberInputProps) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const commitIfValid = (raw: string) => {
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed)) {
      onCommit(parsed);
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      className="param-input"
      value={focused ? draft : String(value)}
      onFocus={() => {
        setFocused(true);
        setDraft(String(value));
      }}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        commitIfValid(next);
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = Number(draft);
        if (draft.trim() !== '' && Number.isFinite(parsed)) {
          onCommit(parsed);
        } else {
          setDraft(String(value));
        }
      }}
    />
  );
}

const SELECT_OPTIONS: Record<string, string[]> = {
  'mission.avoidance': ['over', 'around', 'none'],
};

interface LeafRowProps {
  label: string;
  path: string[];
  currentVal: JsonValue | undefined;
  defaultVal: JsonValue;
  onUpdate: (path: string[], value: JsonValue) => void;
  onReset: (path: string[]) => void;
}

function LeafRow({ label, path, currentVal, defaultVal, onUpdate, onReset }: LeafRowProps) {
  const effectiveVal = currentVal !== undefined ? currentVal : defaultVal;
  const isDirty = !valuesEqual(effectiveVal, defaultVal);
  const pathKey = path.join('.');
  const selectOptions = SELECT_OPTIONS[pathKey];
  const isExpression = path[0] === 'expressions' && typeof defaultVal === 'string';

  if (isExpression) {
    return (
      <div className="param-leaf expr-leaf">
        <div className="expr-leaf-top">
          <span className={`param-label ${isDirty ? 'modified' : ''}`} title={path.join('.')}>
            {label}
          </span>
          <button
            type="button"
            className={`reset-leaf-btn ${isDirty ? 'dirty' : ''}`}
            disabled={!isDirty}
            title={`Reset ${path.join('.')} to default`}
            onClick={() => onReset(path)}
          >
            <ResetIcon />
          </button>
        </div>
        <textarea
          className="param-textarea"
          rows={2}
          placeholder="empty = use selected model"
          value={typeof effectiveVal === 'string' ? effectiveVal : ''}
          onChange={(e) => onUpdate(path, e.target.value)}
        />
      </div>
    );
  }

  return (
    <div className="param-leaf">
      <span className={`param-label ${isDirty ? 'modified' : ''}`} title={path.join('.')}>
        {label}
      </span>

      {typeof defaultVal === 'boolean' ? (
        <div className="param-checkbox-wrap">
          <input
            type="checkbox"
            className="param-checkbox"
            checked={Boolean(effectiveVal)}
            onChange={(e) => onUpdate(path, e.target.checked)}
          />
        </div>
      ) : selectOptions ? (
        <select
          className="param-input"
          value={typeof effectiveVal === 'string' ? effectiveVal : String(defaultVal)}
          onChange={(e) => onUpdate(path, e.target.value)}
        >
          {selectOptions.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      ) : typeof defaultVal === 'number' ? (
        <NumberLeafInput
          value={typeof effectiveVal === 'number' ? effectiveVal : defaultVal}
          onCommit={(num) => onUpdate(path, num)}
        />
      ) : (
        typeof defaultVal === 'string' ? (
          <input
            type="text"
            className="param-input"
            value={typeof effectiveVal === 'string' ? effectiveVal : ''}
            onChange={(e) => onUpdate(path, e.target.value)}
          />
        ) : (
          <input
            key={JSON.stringify(effectiveVal)}
            type="text"
            className="param-input"
            defaultValue={JSON.stringify(effectiveVal)}
            onBlur={(e) => {
              try {
                onUpdate(path, JSON.parse(e.target.value) as JsonValue);
              } catch {
                e.target.value = JSON.stringify(effectiveVal);
              }
            }}
          />
        )
      )}

      <button
        type="button"
        className={`reset-leaf-btn ${isDirty ? 'dirty' : ''}`}
        disabled={!isDirty}
        title={`Reset ${path.join('.')} to ${JSON.stringify(defaultVal)}`}
        onClick={() => onReset(path)}
      >
        <ResetIcon />
      </button>
    </div>
  );
}

interface SubGroupProps {
  name: string;
  path: string[];
  curObj: JsonObject;
  defObj: JsonObject;
  filter: string;
  onUpdate: (path: string[], value: JsonValue) => void;
  onReset: (path: string[]) => void;
}

function SubGroup({ name, path, curObj, defObj, filter, onUpdate, onReset }: SubGroupProps) {
  const [open, setOpen] = useState(true);
  const entries = Object.entries(defObj).filter(([k, v]) => matchesFilter(k, v, filter));
  if (entries.length === 0) return null;

  return (
    <div className="param-subgroup">
      <button
        type="button"
        className="param-subgroup-header"
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronIcon open={open} />
        <span>{name}</span>
      </button>
      {open &&
        entries.map(([key, defVal]) => {
          const nextPath = [...path, key];
          const curVal = curObj[key];
          if (isPlainObject(defVal)) {
            return (
              <SubGroup
                key={key}
                name={key}
                path={nextPath}
                curObj={isPlainObject(curVal) ? curVal : {}}
                defObj={defVal}
                filter={filter}
                onUpdate={onUpdate}
                onReset={onReset}
              />
            );
          }
          return (
            <LeafRow
              key={key}
              label={key}
              path={nextPath}
              currentVal={curVal}
              defaultVal={defVal}
              onUpdate={onUpdate}
              onReset={onReset}
            />
          );
        })}
    </div>
  );
}

interface TopSectionProps {
  name: string;
  curObj: JsonObject;
  defObj: JsonObject;
  filter: string;
  onUpdate: (path: string[], value: JsonValue) => void;
  onReset: (path: string[]) => void;
}

function TopSection({ name, curObj, defObj, filter, onUpdate, onReset }: TopSectionProps) {
  const [open, setOpen] = useState(true);
  const dirtyCount = countDirtyLeaves(curObj, defObj);
  const entries = Object.entries(defObj).filter(([k, v]) => matchesFilter(k, v, filter));

  if (entries.length === 0 && filter) return null;

  return (
    <section className="param-section">
      <button
        type="button"
        className="param-section-header"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="param-section-title">
          <ChevronIcon open={open} />
          <span>{name}</span>
        </span>
        {dirtyCount > 0 && <span className="dirty-count">{dirtyCount}</span>}
      </button>

      {open && (
        <div className="param-section-body">
          {entries.map(([key, defVal]) => {
            const nextPath = [name, key];
            const curVal = curObj[key];
            if (isPlainObject(defVal)) {
              return (
                <SubGroup
                  key={key}
                  name={key}
                  path={nextPath}
                  curObj={isPlainObject(curVal) ? curVal : {}}
                  defObj={defVal}
                  filter={filter}
                  onUpdate={onUpdate}
                  onReset={onReset}
                />
              );
            }
            return (
              <LeafRow
                key={key}
                label={key}
                path={nextPath}
                currentVal={curVal}
                defaultVal={defVal}
                onUpdate={onUpdate}
                onReset={onReset}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

export function ParamPanel() {
  const defaultConfig = useSimStore((s) => s.defaultConfig);
  const config = useSimStore((s) => s.config);
  const updateLeaf = useSimStore((s) => s.updateLeaf);
  const resetLeaf = useSimStore((s) => s.resetLeaf);
  const resetAllConfig = useSimStore((s) => s.resetAllConfig);
  const [filter, setFilter] = useState('');

  if (!defaultConfig || !config) {
    return (
      <aside className="param-panel">
        <div className="panel-header">
          <span className="panel-title">Parameters</span>
        </div>
        <div style={{ padding: 12, color: 'var(--text-muted)' }}>Loading default_config()...</div>
      </aside>
    );
  }

  const totalDirty = countDirtyLeaves(config, defaultConfig);
  const normalizedFilter = filter.trim().toLowerCase();

  return (
    <aside className="param-panel">
      <div className="panel-header">
        <span className="panel-title">Parameters</span>
        <button
          type="button"
          className="btn"
          disabled={totalDirty === 0}
          onClick={resetAllConfig}
          title="Reset all parameters to default_config()"
        >
          Reset All{totalDirty > 0 ? ` (${totalDirty})` : ''}
        </button>
      </div>

      <div className="param-search-wrap">
        <input
          type="text"
          className="param-search"
          placeholder="Filter parameters..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      <div className="param-tree">
        {Object.entries(defaultConfig).map(([sectionKey, defVal]) => {
          if (isPlainObject(defVal)) {
            const curVal = config[sectionKey];
            return (
              <TopSection
                key={sectionKey}
                name={sectionKey}
                curObj={isPlainObject(curVal) ? curVal : {}}
                defObj={defVal}
                filter={normalizedFilter}
                onUpdate={updateLeaf}
                onReset={resetLeaf}
              />
            );
          }

          if (normalizedFilter && !sectionKey.toLowerCase().includes(normalizedFilter)) {
            return null;
          }

          return (
            <div key={sectionKey} className="param-section" style={{ padding: '6px 8px' }}>
              <LeafRow
                label={sectionKey}
                path={[sectionKey]}
                currentVal={config[sectionKey]}
                defaultVal={defVal}
                onUpdate={updateLeaf}
                onReset={resetLeaf}
              />
            </div>
          );
        })}
      </div>
    </aside>
  );
}
