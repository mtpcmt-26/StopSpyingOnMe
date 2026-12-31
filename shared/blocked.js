// Which hostnames the node versions (web server / terminal CLI) block.
// Pure - no node:* - so it can be unit-tested without opening a socket.
import { TRACKERS, domainsFor } from "../core/trackers.js";
import { normalizeDomain } from "../core/rules.js";

// The full list of domains to block for a state object: every domain of every
// enabled tracker, plus any one-off domains the user added.
export function blockedDomains(state) {
  const s = state || {};
  const disabled = new Set(s.disabledTrackers || []);
  const enabledIds = TRACKERS.filter((t) => !disabled.has(t.id)).map((t) => t.id);
  const custom = (s.customDomains || []).map(normalizeDomain).filter(Boolean);
  return [...new Set([...domainsFor(enabledIds), ...custom])];
}

// A predicate isBlocked(host) -> boolean that honors state.enabled. When
// protection is off it blocks nothing, so the caller can keep proxying.
export function makeBlocker(state) {
  const s = state || {};
  if (s.enabled === false) return () => false;
  const domains = blockedDomains(s);
  return (host) => {
    const h = String(host || "").toLowerCase();
    if (!h) return false;
    return domains.some((d) => h === d || h.endsWith("." + d));
  };
}