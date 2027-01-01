// StopSpyingOnMe - in-browser (localhost) version.
//
// One process, three jobs:
//   1. a blocking proxy  - point your browser at this port and tracker domains
//                          get cut off while everything else flows through;
//   2. a web dashboard   - served at http://localhost:PORT for you to watch and
//                          toggle;
//   3. a tiny JSON API   - the dashboard talks to it to change state.
//
// Run with:  node server.js
import { createProxyServer } from "./shared/proxy.js";
import { makeBlocker } from "./shared/blocked.js";
import { loadState, saveState } from "./shared/state.js";
import { TRACKERS, trackerForHost } from "./core/trackers.js";
import { normalizeDomain } from "./core/rules.js";
import { detectSystem } from "./shared/system.js";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, "web", "public");
const PORT = Number(process.env.PORT) || 8787;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

let state = loadState();
let blocker = makeBlocker(state);
const counts = new Map(); // tracker id -> blocked requests seen
let totalBlocked = 0;

function rebuild() {
  blocker = makeBlocker(state);
}

function onEvent(host, blocked) {
  if (!blocked) return;
  totalBlocked++;
  const t = trackerForHost(host);
  if (t) counts.set(t.id, (counts.get(t.id) || 0) + 1);
}

function statePayload() {
  return {
    enabled: state.enabled,
    customDomains: state.customDomains,
    disabledTrackers: state.disabledTrackers,
    totalBlocked,
    trackers: TRACKERS.map((t) => ({
      id: t.id,
      name: t.name,
      disabled: state.disabledTrackers.includes(t.id),
      blocked: counts.get(t.id) || 0,
    })),
  };
}

function commit(patch) {
  state = { ...state, ...patch };
  saveState(state);
  rebuild();
}

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "content-type": "application/json; charset=utf-8" });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      try {
        resolve(JSON.parse(raw || "{}"));
      } catch {
        resolve({});
      }
    });
  });
}

async function serveStatic(pathname, res) {
  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const file = normalize(join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) return sendJSON(res, 404, { error: "not found" });
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error("not a file");
    const ext = file.slice(file.lastIndexOf("."));
    res.writeHead(200, { "content-type": TYPES[ext] || "application/octet-stream" });
    const stream = createReadStream(file);
    stream.on("error", () => {
      if (!res.headersSent) sendJSON(res, 404, { error: "not found" });
      else res.end();
    });
    stream.pipe(res);
  } catch {
    sendJSON(res, 404, { error: "not found" });
  }
}

async function routeDirect(req, res) {
  // A browser that proxies localhost sends absolute URLs even for our own
  // dashboard, so pull the path back out of whatever we were given.
  let url = req.url || "/";
  if (/^https?:\/\//i.test(url)) {
    try {
      url = new URL(url).pathname + new URL(url).search;
    } catch {}
  }
  const path = url.split("?")[0];

  if (path === "/api/state" && req.method === "GET") return sendJSON(res, 200, statePayload());
  if (path === "/api/system" && req.method === "GET") return sendJSON(res, 200, { system: detectSystem() });

  if (path.startsWith("/api/") && req.method === "POST") {
    const body = await readBody(req);
    if (path === "/api/toggle") {
      commit({ enabled: !state.enabled });
      return sendJSON(res, 200, statePayload());
    }
    if (path === "/api/custom") {
      const dom = normalizeDomain(body.domain);
      if (!dom) return sendJSON(res, 400, { error: "that is not a website address" });
      if (!state.customDomains.includes(dom)) commit({ customDomains: [...state.customDomains, dom] });
      return sendJSON(res, 200, statePayload());
    }
    if (path === "/api/custom/remove") {
      commit({ customDomains: state.customDomains.filter((d) => d !== body.domain) });
      return sendJSON(res, 200, statePayload());
    }
    if (path === "/api/tracker") {
      const off = Boolean(body.disabled);
      const rest = state.disabledTrackers.filter((id) => id !== body.id);
      commit({ disabledTrackers: off ? [...rest, body.id] : rest });
      return sendJSON(res, 200, statePayload());
    }
    if (path === "/api/reset") {
      totalBlocked = 0;
      counts.clear();
      commit({ enabled: true, customDomains: [], disabledTrackers: [] });
      return sendJSON(res, 200, statePayload());
    }
    return sendJSON(res, 404, { error: "not found" });
  }

  return serveStatic(path, res);
}

const server = createProxyServer({
  isBlocked: (host) => blocker(host),
  onEvent,
  onDirect: routeDirect,
  selfHosts: new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]),
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Try: PORT=8788 node server.js`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, () => {
  console.log("");
  console.log("  StopSpyingOnMe is running.");
  console.log("");
  console.log(`  Dashboard   http://localhost:${PORT}`);
  console.log(`  Proxy       localhost:${PORT}  (point your browser at it)`);
  console.log("");
  console.log("  Chrome / Edge:  chrome --proxy-server=http://localhost:" + PORT);
  console.log("  Firefox:        Settings > Network proxy > Manual proxy > localhost " + PORT);
  console.log("");
  console.log("  Press Ctrl+C to stop.");
  console.log("");
});