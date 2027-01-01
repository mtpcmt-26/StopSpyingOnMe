// The popup UI. Reads/writes chrome.storage.local and nudges the background
// worker to re-apply the block rules after every change.
import { TRACKERS } from "../core/trackers.js";
import { normalizeDomain } from "../core/rules.js";

const DEFAULTS = { enabled: true, customDomains: [], disabledTrackers: [] };

const $ = (sel) => document.querySelector(sel);

let state = null; // latest storage snapshot
// Trackers found in this browser, paired with the extension id that matched.
let detected = [];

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

function isDetected(tracker) {
  return detected.some((d) => d.id === tracker.id);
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
    ? "Protected — trackers can't see you"
    : "Off — trackers can see you";
  el.append(dot, text);
}

function renderToggle() {
  const btn = $("#toggle");
  const on = state.enabled;
  btn.textContent = on ? "Turn OFF" : "Turn ON";
  btn.setAttribute("aria-pressed", String(on));
}

function renderFound() {
  const list = $("#found-list");
  list.textContent = "";
  if (detected.length === 0) {
    const li = document.createElement("li");
    li.className = "found-empty";
    li.textContent =
      "We didn't spot a school tracker in your browser — but StopSpyingOnMe still blocks all of their websites just in case.";
    list.appendChild(li);
    return;
  }
  for (const t of detected) {
    const paused = state.disabledTrackers.includes(t.id);
    const li = document.createElement("li");
    const check = document.createElement("span");
    check.className = "check";
    check.textContent = paused ? "⏸" : "✓";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = t.name;
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = paused ? "paused" : "blocking";
    li.append(check, name, tag);
    if (t.extId) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Disable extension";
      btn.addEventListener("click", () => {
        chrome.management
          .setEnabled(t.extId, false)
          .then(() => {
            toast("Disabled " + t.name);
            detected = detected.filter((d) => d.extId !== t.extId);
            renderFound();
          })
          .catch(() => {
            toast("Can't remove " + t.name + " - your school installed it (needs an admin).");
          });
      });
      li.append(btn);
    }
    list.appendChild(li);
  }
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
    span.textContent = t.name + (isDetected(t) ? "  (found)" : "");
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
    btn.setAttribute("aria-label", "Remove " + dom);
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
  renderFound();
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

  // Detection is informational; run it once while the popup is open.
  try {
    const exts = await chrome.management.getAll();
    detected = buildDetected(exts);
  } catch {
    detected = [];
  }

  await refresh();
}

// Pair each known tracker with the browser extension that matched it, so the
// popup can offer to disable user-installed tracking extensions.
function buildDetected(exts) {
  const out = [];
  for (const t of TRACKERS) {
    const tokens = (t.match && t.match.length ? t.match : [t.name]).map((s) => String(s).toLowerCase());
    const hit = exts.find((ext) => {
      if (!ext || ext.enabled === false) return false;
      const name = String(ext.name || "").toLowerCase();
      return tokens.some((tok) => name.includes(tok));
    });
    if (hit) out.push({ id: t.id, name: t.name, extId: hit.id });
  }
  return out;
}

function toast(msg) {
  const t = document.createElement("p");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

init();