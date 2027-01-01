// StopSpyingOnMe - in-browser (localhost) version.
//
// One process, three jobs:
//   1. a loopback-only blocking proxy - point your browser at this port and
//      tracker domains get cut off while everything else flows through;
//   2. a web dashboard - served at http://localhost:PORT to watch and toggle;
//   3. a tiny JSON API - the dashboard talks to it to change state.
//
// The proxy is bound to loopback only and never forwards to private,
// loopback, link-local, or reserved network addresses. It is not an open
// proxy and it is not reachable from other machines.
//
// Run with:  node server.js
import http from "node:http";
import net from "node:net";
import { createProxyServer } from "./shared/proxy.js";
import { makeBlocker } from "./shared/blocked.js";
import { loadState, saveState } from "./shared/state.js";
import { TRACKERS, trackerForHost } from "./core/trackers.js";
import { normalizeDomain } from "./core/rules.js";
import {
  stripHopByHopHeaders,
  isLoopbackAddress,
  allowedOrigins,
  originAllowed,
  validateDestination,
  MAX_BODY_BYTES,
} from "./shared/security.js";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Bind only when run directly (`node server.js`), so tests can import the
// server object without opening a listener.
function isMainModule() {
  return resolve(process.argv[1] || "") === resolve(fileURLToPath(import.meta.url));
}

// --- Configuration and state (initialized before anything can start) ------

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, "web", "public");
const PORT = Number(process.env.PORT) || 8787;
const SOCKET_TIMEOUT_MS = 30 * 1000;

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

function sendError(res, code, message) {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: message }));
}

// Reads a bounded request body. Oversized bodies are rejected with a 413
// response instead of being destroyed mid-stream. Malformed JSON is rejected
// rather than silently coerced into an empty object.
function readBody(req) {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers["content-length"] || 0);
    if (contentLength > MAX_BODY_BYTES) {
      resolve({ __oversized: true });
      return;
    }
    let raw = "";
    let received = 0;
    let oversized = false;
    req.on("data", (c) => {
      if (oversized) return;
      received += c.length;
      if (received > MAX_BODY_BYTES) {
        oversized = true;
        resolve({ __oversized: true });
        return;
      }
      raw += c;
    });
    req.on("end", () => {
      if (oversized) return;
      try {
        resolve(raw.length === 0 ? { __empty: true } : JSON.parse(raw));
      } catch (err) {
        reject(new Error("malformed JSON"));
      }
    });
    req.on("error", (err) => reject(err));
  });
}

// Canonical, boundary-checked path inside PUBLIC. Never serves outside it.
function publicPath(pathname) {
  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const target = resolve(PUBLIC, rel);
  const publicRoot = resolve(PUBLIC);
  const relFromRoot = relativeSafe(publicRoot, target);
  if (relFromRoot === null || relFromRoot.startsWith("..") || relFromRoot.startsWith("/")) {
    return null;
  }
  return target;
}

function relativeSafe(from, to) {
  const rel = relative(from, to);
  // Reject absolute results and anything that escapes the root with "..".
  if (rel === "" || rel.startsWith("..") || rel.startsWith("/") || rel.startsWith("\\")) {
    return null;
  }
  return rel;
}

async function serveStatic(pathname, res) {
  const file = publicPath(pathname);
  if (!file) {
    sendJSON(res, 404, { error: "not found" });
    return;
  }
  try {
    const info = await stat(file);
    if (!info.isFile()) {
      sendJSON(res, 404, { error: "not found" });
      return;
    }
    const ext = file.slice(file.lastIndexOf("."));
    res.writeHead(200, { "content-type": TYPES[ext] || "application/octet-stream" });
    const stream = createReadStream(file);
    stream.on("error", () => {
      if (!res.headersSent) sendJSON(res, 404, { error: "not found" });
      else res.end();
    });
    stream.pipe(res);
    res.on("close", () => stream.destroy());
  } catch {
    sendJSON(res, 404, { error: "not found" });
  }
}

// CSRF protection for state-changing requests: the dashboard lives on the same
// origin, so its fetch() sends an Origin header we recognize. Anything else
// (a malicious page elsewhere) is rejected.
function csrfAllowed(req, port) {
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const allowed = allowedOrigins(port);
  if (originAllowed(origin, port)) return true;
  if (referer && typeof referer === "string") {
    try {
      const refOrigin = new URL(referer).origin;
      if (allowed.has(refOrigin)) return true;
    } catch {}
  }
  return false;
}

// Requires a JSON content type on POST /api/* routes and parses the body
// strictly. Malformed JSON or a missing content type is rejected.
async function readJsonBody(req) {
  const ct = req.headers["content-type"];
  if (!ct || typeof ct !== "string" || !ct.toLowerCase().startsWith("application/json")) {
    throw new Error("content-type must be application/json");
  }
  return readBody(req);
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

  // All state-changing routes are POST-only and CSRF-protected.
  if (path.startsWith("/api/") && req.method === "POST") {
    if (!csrfAllowed(req, PORT)) {
      return sendError(res, 403, "request not allowed from this origin");
    }
    // Only known routes get a body parse; unknown routes are 404 regardless.
    const known = ["/api/toggle", "/api/custom", "/api/custom/remove", "/api/tracker", "/api/reset"];
    if (!known.includes(path)) {
      return sendError(res, 404, "not found");
    }
    // Only require a JSON content type when a body is actually present.
    let body = {};
    const contentLength = Number(req.headers["content-length"] || 0);
    if (contentLength > 0) {
      try {
        body = await readJsonBody(req);
      } catch (err) {
        if (err.message === "malformed JSON") {
          return sendError(res, 400, "malformed JSON body");
        }
        if (err.message.includes("content-type")) {
          return sendError(res, 400, err.message);
        }
        return sendError(res, 413, "request body too large");
      }
      if (body && body.__oversized) {
        return sendError(res, 413, "request body too large");
      }
    }
    if (path === "/api/toggle") {
      commit({ enabled: !state.enabled });
      return sendJSON(res, 200, statePayload());
    }
    if (path === "/api/custom") {
      const dom = normalizeDomain(body && body.domain);
      if (!dom) return sendError(res, 400, "that is not a website address");
      if (!state.customDomains.includes(dom)) commit({ customDomains: [...state.customDomains, dom] });
      return sendJSON(res, 200, statePayload());
    }
    if (path === "/api/custom/remove") {
      const dom = body && body.domain;
      if (typeof dom !== "string" || !dom) {
        return sendError(res, 400, "that is not a website address");
      }
      commit({ customDomains: state.customDomains.filter((d) => d !== dom) });
      return sendJSON(res, 200, statePayload());
    }
    if (path === "/api/tracker") {
      if (!body || typeof body.id !== "string" || !body.id) {
        return sendError(res, 400, "tracker id is required");
      }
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
    return sendError(res, 404, "not found");
  }

  return serveStatic(path, res);
}

const server = createProxyServer({
  isBlocked: (host) => blocker(host),
  onEvent,
  onDirect: routeDirect,
  selfHosts: new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]),
});

// Defense in depth: even though we bind to loopback only, reject any socket
// that is not from a loopback address.
server.on("connection", (socket) => {
  socket.setTimeout(SOCKET_TIMEOUT_MS);
  if (!isLoopbackAddress(socket.remoteAddress)) {
    socket.destroy();
    return;
  }
  socket.on("error", () => {});
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Try: PORT=8788 node server.js`);
    process.exit(1);
  }
  throw err;
});

let listening = false;

// Starts the single loopback listener. Safe to call more than once - a second
// call while already listening is a no-op. Resolves when listening, rejects
// on startup error. Importing this module never calls start().
function start() {
  return new Promise((resolve, reject) => {
    if (listening) {
      resolve();
      return;
    }
    const onError = (err) => {
      listening = false;
      reject(err);
    };
    server.once("error", onError);
    server.listen(PORT, "127.0.0.1", () => {
      listening = true;
      server.removeListener("error", onError);
      console.log("");
      console.log("  StopSpyingOnMe is running.");
      console.log("");
      console.log(`  Dashboard   http://127.0.0.1:${PORT}`);
      console.log(`  Proxy       127.0.0.1:${PORT}  (point your browser at it, loopback only)`);
      console.log("");
      console.log("  Chrome / Edge:  chrome --proxy-server=http://127.0.0.1:" + PORT);
      console.log("  Firefox:        Settings > Network proxy > Manual proxy > 127.0.0.1 " + PORT);
      console.log("");
      console.log("  Press Ctrl+C to stop.");
      console.log("");
      resolve();
    });
  });
}

// Track when the server closes so a subsequent start() actually rebinds.
server.on("close", () => {
  listening = false;
});

if (isMainModule()) {
  start().catch((err) => {
    console.error("Failed to start:", err.message);
    process.exit(1);
  });
}

export { server, start, PORT };
