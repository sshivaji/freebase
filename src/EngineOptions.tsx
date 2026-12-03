import { useEffect, useRef, useState } from "react";
import { BrowserEngine, type EngineMode, type UciOption } from "./engine";
import { optionConstraint, checkedParameters, type EngineParameters } from "./engine-options";

export function EngineOptions({ mode, value, onApply, disabled }: {
  mode: EngineMode; value: EngineParameters; onApply: (value: EngineParameters) => void; disabled: boolean;
}) {
  const [options, setOptions] = useState<UciOption[] | null>(null);
  const [draft, setDraft] = useState(value), [loading, setLoading] = useState(false), [message, setMessage] = useState("");
  const worker = useRef<BrowserEngine | null>(null);
  useEffect(() => () => { worker.current?.close(); worker.current = null; }, []);
  const load = async () => {
    setLoading(true); setMessage("");
    const engine = new BrowserEngine(mode); worker.current = engine;
    try { const fields = await engine.describe(); if (worker.current === engine) setOptions(fields); }
    catch (error) { if (worker.current === engine) setMessage(error instanceof Error ? error.message : String(error)); }
    finally { if (worker.current === engine) { setLoading(false); worker.current = null; } engine.close(); }
  };
  const change = (name: string, value: string) => { setDraft((old) => ({ ...old, [name]: value })); setMessage(""); };
  return <details className="fb-advanced-engine">
    <summary>Advanced engine options</summary>
    <p className="fb-muted">Analysis parameters reported by the selected engine. Whole-game analysis also uses saved parameters; practice uses its own strength control.</p>
    {!options && <button disabled={loading || disabled} onClick={() => void load()}>{loading ? "Reading engine options…" : "Load engine options"}</button>}
    {options && <>
      <div className="fb-uci-fields">
        {options.filter((option) => !optionConstraint(option)).map((option) => {
          const current = draft[option.name] ?? option.default ?? "";
          return <label key={option.name}>
            <span>{option.name}</span>
            {option.type === "check" ? <input disabled={disabled} type="checkbox" checked={current === "true"} onChange={(event) => change(option.name, String(event.target.checked))} />
              : option.type === "combo" ? <select disabled={disabled} value={current} onChange={(event) => change(option.name, event.target.value)}>{option.choices.map((choice) => <option key={choice}>{choice}</option>)}</select>
                : <input disabled={disabled} type={option.type === "spin" ? "number" : "text"} min={option.min} max={option.max} step={1} value={current} onChange={(event) => change(option.name, event.target.value)} />}
          </label>;
        })}
      </div>
      {options.every(optionConstraint) && <p>No additional adjustable parameters in this browser build.</p>}
      <div className="fb-actions">
        <button disabled={disabled} onClick={() => {
          try {
            const checked = checkedParameters(options, draft);
            const changed = Object.fromEntries(Object.entries(checked).filter(([name, v]) => v !== options.find((option) => option.name === name)?.default));
            onApply(changed); setDraft(changed); setMessage("Engine options applied.");
          } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
        }}>Apply engine options</button>
        <button disabled={disabled} onClick={() => { setDraft({}); onApply({}); setMessage("Engine defaults restored."); }}>Reset engine options</button>
      </div>
      <details><summary>Other advertised options</summary>
        <ul>{options.filter(optionConstraint).map((option) => <li key={option.name}><strong>{option.name}</strong>: {optionConstraint(option)}</li>)}</ul>
      </details>
    </>}
    {message && <p role="status">{message}</p>}
  </details>;
}
