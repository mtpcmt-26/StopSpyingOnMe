// The engine. A Manifest V3 service worker: it owns the block rules and the
// toolbar badge, and keeps them in sync with the settings in chrome.storage.
//
// apply() is idempotent and serialized, so it is safe to call from every
// trigger (install, browser start, hotkey, popup, storage change, worker wake)
// without the calls fighting each other.
//
// ON  = the configured blocking rules are installed.
// OFF = those rules are removed.
// The badge always reflects the actual active state.

import { TRACKERS, domainsFor } from "./core/trackers.js";
import { buildBlockRules, normalizeDomain } from "./core/rules.js";

const DEFAULTS = { enabled: true, customDomains: [], disabledTrackers: [] };

async function getState() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return {
    enabled: stored.enabled !== false,
    customDomains: Array.isArray(stored.customDomains) ? stored.customDomains : [],
    disabledTrackers: Array.isArray(stored.disabledTrackers) ? stored.disabledTrackers : [],
  };
}

// Builds the current block rule set from the enabled trackers and custom
// domains. Returns [] when protection is OFF (nothing to block).
async function buildCurrentRules() {
  const state = await getState();
  const enabledIds = TRACKERS.filter(
    (t) => !state.disabledTrackers.includes(t.id),
  ).map((t) => t.id);
  const domains = [
    ...new Set([
      ...domainsFor(enabledIds),
      ...(state.customDomains || []).map(normalizeDomain).filter(Boolean),
    ]),
  ];
  return buildBlockRules(domains);
}

async function runApply() {
  const state = await getState();
  const rules = state.enabled ? await buildCurrentRules() : [];

  const current = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: current.map((r) => r.id),
    addRules: rules,
  });

  await chrome.action.setBadgeText({ text: state.enabled ? "ON" : "OFF" });
  await chrome.action.setBadgeBackgroundColor({
    color: state.enabled ? "#2ea44f" : "#6b7280",
  });
  await chrome.action.setTitle({
    title: state.enabled
      ? "StopSpyingOnMe — tracker websites are blocked (ON)"
      : "StopSpyingOnMe — tracker websites are not blocked (OFF)",
  });
}

// Serialize so the last call always wins with the freshest state. Surface
// failures so a rule update that errors is never reported as success.
let queue = Promise.resolve();
let lastError = null;
function apply() {
  queue = queue.then(runApply).catch((err) => {
    lastError = err;
    throw err;
  });
  return queue;
}

function lastApplyError() {
  return lastError;
}

chrome.runtime.onInstalled.addListener(() => {
  apply();
});

chrome.runtime.onStartup.addListener(() => {
  apply();
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle") return;
  const state = await getState();
  await chrome.storage.local.set({ enabled: !state.enabled });
  await apply();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local") apply();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "apply") return false;
  apply().then(() => sendResponse({ ok: true })).catch((err) => {
    sendResponse({ ok: false, error: String(err && err.message || err) });
  });
  return true; // keep the channel open for the async reply
});

// Reconcile whenever the worker (re)starts, in case settings changed while it
// was asleep. Dynamic rules survive browser restarts, so this is a safety net.
apply();

export { lastApplyError };
