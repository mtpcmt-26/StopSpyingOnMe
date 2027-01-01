// The popup UI. Reads/writes chrome.storage.local and nudges the background
// worker to re-apply the block rules after every change.
//
// StopSpyingOnMe never enumerates, disables, or modifies other installed
// extensions. It only controls its own blocking rules.
import { TRACKERS } from "../core/trackers.js";
import { normalizeDomain } from "../core/rules.js";

const DEFAULTS = { enabled: true, customDomains: [], disabledTrackers: [] };

const $ = (sel) => document.querySelector(sel);

let state = null; // latest storage snapshot

function readState() {
  return chrome.storage.local.get(DEFAULTS).then((s) => ({
    enabled: s.enabled !== false,
    customDomains: Array.isArray(s.customDomains) ? s.customDomains : [],
    disabledTrackers: Array.isArray(s.disabledTrackers)
      ? s.disabledTrackers
      : [],
  }));
}

// Write, then re-render from the fresh snapshot so the UI never goes stale.
async function commit(patch) {
  await chrome.storage.local.set(patch);
  await refresh();
}

async function refresh() {
  state = await readState();
  render();
}

function renderStatus() {
  const el = $("#status");
  const on = state.enabled;
  el.classList.toggle("off", !on);
  el.textContent = "";
  const dot = document.createElement("span");
  dot.className = "dot";
  const text = document.createElement("span");
  text.textContent = on
    ? "Protection on — tracker websites are blocked"
    : "Protection off — tracker websites are not blocked";
  el.append(dot, text);
}

function renderToggle() {
  const btn = $("#toggle");
  const on = state.enabled;
  btn.textContent = on ? "Turn off" : "Turn on";
  btn.setAttribute("aria-pressed", String(on));
}

function renderTrackerList() {
  const list = $("#tracker-list");
  list.textContent = "";
  for (const t of TRACKERS) {
    const li = document.createElement("li");
    const label = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = !state.disabledTrackers.includes(t.id);
    cb.addEventListener("change", () => {
      const dis = new Set(state.disabledTrackers);
      if (cb.checked) dis.delete(t.id);
      else dis.add(t.id);
      commit({ disabledTrackers: [...dis] });
    });
    const span = document.createElement("span");
    span.textContent = t.name;
    label.append(cb, span);
    li.appendChild(label);
    list.appendChild(li);
  }
}

function renderCustomList() {
  const list = $("#custom-list");
  list.textContent = "";
  for (const dom of state.customDomains) {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.className = "dom";
    span.textContent = dom;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "×";
    btn.setAttribute("aria-label", "Stop blocking " + dom);
    btn.addEventListener("click", () => {
      commit({ customDomains: state.customDomains.filter((d) => d !== dom) });
    });
    li.append(span, btn);
    list.appendChild(li);
  }
}

function render() {
  if (!state) return;
  renderStatus();
  renderToggle();
  renderTrackerList();
  renderCustomList();
}

async function addCustom() {
  const input = $("#custom-input");
  const dom = normalizeDomain(input.value);
  input.value = "";
  input.focus();
  if (!dom) return;
  if (!state.customDomains.includes(dom)) {
    await commit({ customDomains: [...state.customDomains, dom] });
  }
}

async function init() {
  $("#toggle").addEventListener("click", () => {
    commit({ enabled: !state.enabled });
  });
  $("#custom-add").addEventListener("click", addCustom);
  $("#custom-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") addCustom();
  });
  $("#reset").addEventListener("click", () => {
    commit({ enabled: true, customDomains: [], disabledTrackers: [] });
  });

  // Keep the popup in sync when the hotkey flips the switch from outside.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") refresh();
  });

  await refresh();
}

init().catch((err) => {
  console.error("Failed to initialize popup:", err);
});
