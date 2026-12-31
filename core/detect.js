// Works out which known school trackers are installed, from the list of
// browser extensions Chrome reports. Pure - takes plain data, returns plain
// data - so it is unit-testable without a browser.
//
// Detection is name-based on purpose: extension ids change between stores and
// channels, but a tracker keeps its name. It is a heuristic, not a guarantee.

import { TRACKERS } from "./trackers.js";

export function detectTrackers(extensions, trackers = TRACKERS) {
  const list = Array.isArray(extensions) ? extensions : [];
  const found = [];
  for (const t of trackers) {
    const tokens = (t.match && t.match.length ? t.match : [t.name]).map(
      (s) => String(s).toLowerCase(),
    );
    const hit = list.some((ext) => {
      if (!ext || ext.enabled === false) return false;
      const name = String(ext.name || "").toLowerCase();
      return tokens.some((tok) => name.includes(tok));
    });
    if (hit) found.push(t);
  }
  return found;
}