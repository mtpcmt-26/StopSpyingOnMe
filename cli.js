// StopSpyingOnMe - terminal version.
//
// Runs the same loopback-only blocking proxy as the web version, but you watch
// and steer it from the terminal instead of a browser. Point your browser at
// the proxy address it prints, then use the keys shown at the bottom.
//
// Run with:  node cli.js
import { createProxyServer } from "./shared/proxy.js";
import { makeBlocker } from "./shared/blocked.js";
import { loadState, saveState } from "./shared/state.js";
import { trackerForHost } from "./core/trackers.js";
import { isLoopbackAddress } from "./shared/security.js";

const PORT = Number(process.env.PORT) || 8787;
const color = process.stdout.isTTY;
const paint = (code, s) => (color ? code + s + "\x1b[0m" : s);
const jade = (s) => paint("\x1b[32m", s);
const amber = (s) => paint("\x1b[33m", s);
const dim = (s) => paint("\x1b[2m", s);

let state = loadState();
let blocker = makeBlocker(state);
const counts = new Map();
let totalBlocked = 0;
const logged = new Set(); // only print each host the first time it is cut off

function rebuild() {
  blocker = makeBlocker(state);
}

function statusLine() {
  return state.enabled
    ? jade("PROTECTION ON  - trackers are cut off")
    : amber("PROTECTION OFF - tracker websites are not blocked");
}

function onEvent(host, blocked) {
  if (!blocked) return;
  totalBlocked++;
  const t = trackerForHost(host);
  if (t) counts.set(t.id, (counts.get(t.id) || 0) + 1);
  if (!logged.has(host)) {
    logged.add(host);
    const who = t ? t.name : "custom";
    console.log(dim("  blocked ") + host + dim("  (" + who + ")"));
  }
}

const server = createProxyServer({
  isBlocked: (host) => blocker(host),
  onEvent,
});

// Defense in depth: the server binds to loopback only, and any non-loopback
// socket is rejected immediately.
server.on("connection", (socket) => {
  socket.setTimeout(30 * 1000);
  if (!isLoopbackAddress(socket.remoteAddress)) {
    socket.destroy();
    return;
  }
  socket.on("error", () => {});
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error("Port " + PORT + " is already in use. Try: PORT=8788 node cli.js");
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("");
  console.log("  StopSpyingOnMe - terminal mode");
  console.log("  " + statusLine());
  console.log("");
  console.log("  Point your browser at the proxy:  127.0.0.1:" + PORT);
  console.log("  Chrome/Edge flag:  --proxy-server=http://127.0.0.1:" + PORT);
  console.log("");
  console.log("  t  turn protection on / off      q  quit");
  console.log("");
});

if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on("data", (key) => {
  const k = key.toString();
  if (k === "q" || k === "\x03") {
    console.log("");
    console.log("  " + statusLine());
    console.log(dim("  " + totalBlocked.toLocaleString() + " requests blocked this session"));
    console.log("");
    server.close();
    process.exit(0);
  }
  if (k === "t") {
    state = { ...state, enabled: !state.enabled };
    saveState(state);
    rebuild();
    console.log("  " + statusLine());
  }
});
