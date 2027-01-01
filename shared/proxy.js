// The blocking proxy both node versions run. Absolute-URL requests and CONNECT
// tunnels are handled here; anything else (the dashboard, the API) is routed by
// the caller through onDirect. No dependencies - just node:http and node:net.
//
// Security:
//   - Destinations are validated before connecting: no literal IPs, no private,
//     loopback, link-local, multicast, or reserved addresses. The proxy connects
//     to the exact IP address that was validated - it never re-resolves the
//     hostname after the security check, so DNS cannot flip between check and
//     connect.
//   - Hop-by-hop and proxy-specific headers are stripped from upstream requests,
//     including any headers nominated by the Connection header.
//   - Upstream connections time out and are torn down when the client aborts.
import http from "node:http";
import net from "node:net";
import { validateDestination, stripHopByHopHeaders } from "./security.js";

const ABSOLUTE = /^https?:\/\//i;
const UPSTREAM_TIMEOUT_MS = 30 * 1000;

function parseAbsolute(url) {
  try {
    const u = new URL(url);
    const port = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
    return { host: u.hostname.toLowerCase(), port };
  } catch {
    return null;
  }
}

// Tears down a pair of sockets cleanly, ignoring errors on already-closed
// sockets.
function closePair(a, b) {
  try { a.destroy(); } catch {}
  try { b.destroy(); } catch {}
}

// Handles a CONNECT tunnel (HTTPS through the proxy). Blocked hosts get a 403
// and the socket closes; allowed hosts get a raw byte tunnel to the server.
// The destination is validated before any connection is made, and the proxy
// connects to the exact validated IP address.
export function handleConnect(req, clientSocket, head, { isBlocked, onEvent }) {
  const hp = req.url || "";
  let host;
  let port;
  if (hp.startsWith("[")) {
    const end = hp.indexOf("]");
    host = hp.slice(1, end > -1 ? end : hp.length).toLowerCase();
    const rest = hp.slice(end > -1 ? end + 1 : hp.length);
    port = rest.startsWith(":") ? Number(rest.slice(1)) || 443 : 443;
  } else {
    const idx = hp.lastIndexOf(":");
    host = (idx > -1 ? hp.slice(0, idx) : hp).toLowerCase();
    port = idx > -1 ? Number(hp.slice(idx + 1)) || 443 : 443;
  }
  if (isBlocked(host)) {
    if (onEvent) onEvent(host, true);
    clientSocket.end("HTTP/1.1 403 Blocked by StopSpyingOnMe\r\nConnection: close\r\n\r\n");
    return;
  }
  if (onEvent) onEvent(host, false);
  // Reject private/reserved destinations before tunneling. Connect to the
  // exact validated IP so DNS cannot rebind between check and connect.
  validateDestination(host).then((result) => {
    if (!result.ok || !result.address) {
      try {
        clientSocket.end("HTTP/1.1 403 Blocked by StopSpyingOnMe\r\nConnection: close\r\n\r\n");
      } catch {}
      return;
    }
    const upstream = net.connect(port, result.address, () => {
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head && head.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    upstream.setTimeout(UPSTREAM_TIMEOUT_MS, () => upstream.destroy());
    upstream.on("error", () => clientSocket.destroy());
    clientSocket.on("error", () => upstream.destroy());
    clientSocket.on("close", () => upstream.destroy());
    upstream.on("close", () => clientSocket.destroy());
  }).catch(() => {
    try {
      clientSocket.end("HTTP/1.1 403 Blocked by StopSpyingOnMe\r\nConnection: close\r\n\r\n");
    } catch {}
  });
}

// Handles a plain-HTTP request that arrived with an absolute URL (a browser
// using us as its proxy). Blocked hosts get a 403; the rest are forwarded to a
// validated public destination only. Connects to the exact validated IP and
// preserves the original hostname in the Host header.
export function proxyRequest(req, res, { isBlocked, onEvent }) {
  let u;
  try {
    u = new URL(req.url);
  } catch {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    res.end("Bad request");
    return;
  }
  const host = u.hostname.toLowerCase();
  if (isBlocked(host)) {
    if (onEvent) onEvent(host, true);
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("Blocked by StopSpyingOnMe: " + host);
    return;
  }
  if (onEvent) onEvent(host, false);
  validateDestination(host).then((result) => {
    if (!result.ok || !result.address) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end("Blocked by StopSpyingOnMe: " + host);
      return;
    }
    const port = u.port ? Number(u.port) : 80;
    const headers = stripHopByHopHeaders(req.headers);
    headers.host = host;
    const upstream = http.request(
      { host: result.address, port, method: req.method, path: u.pathname + u.search, headers, timeout: UPSTREAM_TIMEOUT_MS },
      (up) => {
        res.writeHead(up.statusCode, up.headers);
        up.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
      res.end();
    });
    upstream.on("timeout", () => upstream.destroy());
    req.pipe(upstream);
    res.on("close", () => upstream.destroy());
    upstream.on("close", () => {
      if (!res.writableEnded) res.end();
    });
  }).catch(() => {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("Blocked by StopSpyingOnMe: " + host);
  });
}

// Builds the server. selfHosts is a Set of "host:port" strings for our own
// address so a browser that proxies localhost does not loop back into us.
export function createProxyServer({ isBlocked, onEvent, onDirect, selfHosts }) {
  const server = http.createServer((req, res) => {
    const url = req.url || "";
    if (ABSOLUTE.test(url)) {
      const target = parseAbsolute(url);
      const self = target && selfHosts && selfHosts.has(target.host + ":" + target.port);
      if (target && !self) return proxyRequest(req, res, { isBlocked, onEvent });
    }
    if (onDirect) return onDirect(req, res);
    res.writeHead(404, { "content-type": "text/plain" });
    res.end();
  });
  server.on("connect", (req, clientSocket, head) =>
    handleConnect(req, clientSocket, head, { isBlocked, onEvent }),
  );
  return server;
}
