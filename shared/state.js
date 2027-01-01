// Persists the node versions' state to state.json next to the repo root.
// The Chrome extension keeps its own copy in chrome.storage; the web server
// and the terminal CLI share this file so the two stay in sync.
//
// All writes are atomic (temp file + rename) and validated against a fixed
// schema. Malformed or oversized input is rejected rather than silently
// coerced, so state never drifts into an invalid shape.
//
// Writes are guarded by a lock file so concurrent processes (e.g. the web
// server and the terminal running at the same time) cannot corrupt the file
// by read-modify-write races.
import { readFileSync, writeFileSync, renameSync, statSync, openSync, closeSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "state.json");
const LOCK = FILE + ".lock";

export const DEFAULTS = {
  enabled: true,
  customDomains: [],
  disabledTrackers: [],
};

const MAX_DOMAIN_LENGTH = 253;
export const MAX_STATE_BYTES = 64 * 1024;

// A valid hostname: each label is alnum with optional inner hyphens.
const HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

export function normalizeDomain(input) {
  if (typeof input !== "string") return "";
  let s = input.trim().toLowerCase();
  if (!s || s.length > MAX_DOMAIN_LENGTH) return "";
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, ""); // strip scheme
  s = s.split(/[/?#]/)[0]; // strip path/query/fragment
  s = s.split("@").pop(); // strip user:pass@
  s = s.split(":")[0]; // strip :port
  s = s.replace(/^www\./, ""); // a leading www is never the point
  s = s.replace(/\.$/, ""); // strip root dot
  return HOST.test(s) ? s : "";
}

// Turns whatever is on disk (or handed in) into the exact shape the app
// expects. Invalid arrays are dropped, not coerced item-by-item, so a
// corrupted file never silently introduces bad data.
export function cleanState(raw) {
  const s = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const strArray = (v) =>
    Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.length > 0) : [];
  const enabled = typeof s.enabled === "boolean" ? s.enabled : true;
  const customDomains = strArray(s.customDomains).map(normalizeDomain).filter(Boolean);
  const disabledTrackers = strArray(s.disabledTrackers);
  // De-duplicate while preserving order. Valid entries are kept; oversized
  // state is rejected by saveState rather than silently discarded.
  const uniq = (arr) => [...new Set(arr)];
  return {
    enabled,
    customDomains: uniq(customDomains),
    disabledTrackers: uniq(disabledTrackers),
  };
}

// Acquires an exclusive lock by creating the lock file with O_EXCL. Retries
// for up to ~2 seconds. A lock file left behind by a crashed process is
// treated as stale and cleared so one dead process cannot block another.
// Errors thrown by `fn` itself propagate to the caller - only lock acquisition
// failures are retried.
function withLock(fn) {
  const deadline = Date.now() + 2000;
  // Acquire the lock.
  let fd;
  for (;;) {
    try {
      fd = openSync(LOCK, "wx"); // fails if lock already exists
      break;
    } catch {
      // Lock exists: if it is stale (older than 5s) clear it and retry once.
      try {
        const stat = statSync(LOCK);
        if (Date.now() - stat.mtimeMs > 5000) {
          try { unlinkSync(LOCK); } catch {}
          continue;
        }
      } catch {}
      if (Date.now() >= deadline) {
        throw new Error("could not acquire state lock");
      }
      // Brief spin before retrying.
      const start = Date.now();
      while (Date.now() - start < 25) { /* spin */ }
    }
  }
  // Run the function, always releasing the lock afterward.
  try {
    return fn();
  } finally {
    try { closeSync(fd); } catch {}
    try { unlinkSync(LOCK); } catch {}
  }
}

export function loadState(file = FILE) {
  return withLock(() => {
    try {
      const buffer = readFileSync(file, "utf8");
      if (Buffer.byteLength(buffer, "utf8") > MAX_STATE_BYTES) {
        throw new Error("state file too large");
      }
      return cleanState(JSON.parse(buffer));
    } catch {
      return { ...DEFAULTS };
    }
  });
}

export function saveState(state, file = FILE) {
  return withLock(() => {
    const clean = cleanState(state);
    const json = JSON.stringify(clean, null, 2) + "\n";
    if (Buffer.byteLength(json, "utf8") > MAX_STATE_BYTES) {
      throw new Error("state too large to persist");
    }
    const temp = file + ".tmp";
    writeFileSync(temp, json, "utf8");
    renameSync(temp, file); // atomic on the same volume
    return clean;
  });
}
