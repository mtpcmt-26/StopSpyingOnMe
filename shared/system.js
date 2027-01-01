// System-level tracker detection: what school tracking software is actually
// installed or running on this machine, checked without admin rights.
//
// Everything we find gets its internet cut by the proxy (protection ON).
// Uninstalling an app or a school policy extension still needs an admin -
// blocking their domains neutralizes them without one.
//
// The scan is a heuristic, not a guarantee: it matches names, and anything
// renamed or hidden can slip past. Each source is tried independently, so one
// unreadable directory never breaks the whole check.
import { execFileSync } from "node:child_process";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { TRACKERS } from "../core/trackers.js";

// Match a machine name (a process, an app, an extension) to a tracker we know.
// Case-insensitive, either direction; tracker names are distinctive enough.
export function trackerForName(input, trackers = TRACKERS) {
  const n = String(input || "").toLowerCase();
  const words = n.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
  for (const t of trackers) {
    const key = (t.name + " " + t.id).toLowerCase();
    if (n.includes(t.name.toLowerCase())) return t;
    const tokens = key.split(/[^a-z0-9]+/);
    if (words.some((w) => tokens.includes(w))) return t;
  }
  return null;
}

function run(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  } catch {
    return "";
  }
}

function scanProcesses() {
  const out = platform() === "win32" ? run("tasklist", ["/nh", "/fo", "csv"]) : run("ps", ["-ax", "-o", "comm="]);
  const found = [];
  for (const line of out.split("\n")) {
    const name =
      platform() === "win32"
        ? (line.split(",")[0] || "").replace(/"/g, "")
        : line.trim();
    if (!name) continue;
    const t = trackerForName(name);
    if (t) found.push({ source: "process", name, tracker: t });
  }
  return found;
}

function scanApps() {
  const roots =
    platform() === "darwin"
      ? ["/Applications"]
      : platform() === "win32"
        ? [join("C:", "Program Files"), join("C:", "Program Files (x86)")]
        : [];
  const found = [];
  for (const root of roots) {
    let names;
    try {
      names = readdirSync(root);
    } catch {
      continue;
    }
    for (const n of names) {
      const t = trackerForName(n.replace(/\.app$/i, ""));
      if (t) found.push({ source: "application", name: n, tracker: t });
    }
  }
  return found;
}

// Chrome extensions live in the user's own profile - readable without admin.
function scanExtensions() {
  const base =
    platform() === "darwin"
      ? join(homedir(), "Library/Application Support/Google/Chrome")
      : platform() === "win32"
        ? join(process.env.LOCALAPPDATA || "", "Google/Chrome/User Data")
        : join(homedir(), ".config/google-chrome");
  const found = [];
  let profiles;
  try {
    profiles = readdirSync(base);
  } catch {
    return found;
  }
  for (const p of profiles) {
    let ids;
    try {
      ids = readdirSync(join(base, p, "Extensions"));
    } catch {
      continue;
    }
    for (const id of ids) {
      const idDir = join(base, p, "Extensions", id);
      let versions;
      try {
        versions = readdirSync(idDir);
      } catch {
        continue;
      }
      let manifest;
      try {
        manifest = JSON.parse(readFileSync(join(idDir, versions[0], "manifest.json"), "utf8"));
      } catch {
        continue;
      }
      const name = manifest.name || "";
      if (!name || name.startsWith("__")) continue; // localized message placeholder
      const t = trackerForName(name);
      if (t) found.push({ source: "extension", name, tracker: t, detail: id });
    }
  }
  return found;
}

// One finding per (source, tracker). Anything unreadable is silently skipped -
// no admin rights are needed for any of this.
export function detectSystem() {
  const found = [];
  const seen = new Set();
  for (const f of [...scanProcesses(), ...scanApps(), ...scanExtensions()]) {
    const key = f.source + "|" + (f.tracker ? f.tracker.id : f.name);
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(f);
  }
  return found;
}
