// Persists the node versions' state to state.json next to the repo root.
// The Chrome extension keeps its own copy in chrome.storage; the web server
// and the terminal CLI share this file so the two stay in sync.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULTS = { enabled: true, customDomains: [], disabledTrackers: [] };

const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "state.json");

// state.json is a trust boundary (hand-edited, or written by an older version),
// so coerce whatever is there back into the shape the app expects.
export function cleanState(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const strs = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  return {
    enabled: s.enabled !== false,
    customDomains: strs(s.customDomains),
    disabledTrackers: strs(s.disabledTrackers),
  };
}

export function loadState() {
  try {
    return cleanState(JSON.parse(readFileSync(FILE, "utf8")));
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveState(state) {
  try {
    writeFileSync(FILE, JSON.stringify(cleanState(state), null, 2) + "\n");
  } catch {
    // Read-only disk: keep running in memory rather than crashing.
  }
}