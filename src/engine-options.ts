import type { UciOption, EngineMode } from "./engine";
export type EngineParameters = Record<string, string>;

export function optionConstraint(option: UciOption): string | null {
  if (["Hash", "MultiPV", "Skill Level"].includes(option.name)) return "Use the main engine controls.";
  if (/threads/i.test(option.name)) return "This browser build uses one search thread.";
  if (/chess960/i.test(option.name)) return "Only standard chess is supported.";
  if (/syzygy|gaviota|path|file|directory|network/i.test(option.name)) return "Uses bundled files; local file paths are not available.";
  if (/^ponder$/i.test(option.name)) return "Background pondering is not used.";
  if (/^minimal$/i.test(option.name)) return "Detailed output is required for analysis.";
  if (option.type === "button") return "Search again starts a fresh engine and clears its hash.";
  if (!["spin", "check", "combo", "string"].includes(option.type)) return "This option type is not supported.";
  return null;
}

export function checkedParameters(options: UciOption[], values: EngineParameters): EngineParameters {
  const checked: EngineParameters = {};
  for (const [name, value] of Object.entries(values)) {
    const option = options.find((item) => item.name === name);
    if (!option) throw new Error(`Engine does not advertise the option ${name}`);
    const constraint = optionConstraint(option);
    if (constraint) throw new Error(`${name}: ${constraint}`);
    if (typeof value !== "string" || /[\r\n\0]/.test(value) || value.length > 1024) throw new Error(`Invalid ${name} value`);
    if (option.type === "spin") {
      const n = Number(value);
      if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(n) || n < (option.min ?? -Infinity) || n > (option.max ?? Infinity))
        throw new Error(`${name} must be an integer from ${option.min ?? "−∞"} to ${option.max ?? "∞"}`);
    } else if (option.type === "check" && !["true", "false"].includes(value)) throw new Error(`${name} must be true or false`);
    else if (option.type === "combo" && !option.choices.includes(value)) throw new Error(`Choose a supported ${name} value`);
    checked[name] = value;
  }
  return checked;
}

export function savedAnalysisParameters(mode: EngineMode): EngineParameters {
  try {
    const value = JSON.parse(localStorage.getItem(`freebase.analysisOptions.${mode}`) || "{}");
    if (value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every((v) => typeof v === "string")) return value;
  } catch { /* Optional preference. */ }
  return {};
}
export function saveAnalysisParameters(mode: EngineMode, values: EngineParameters) {
  try { localStorage.setItem(`freebase.analysisOptions.${mode}`, JSON.stringify(values)); } catch { /* Still applies in this panel. */ }
}
