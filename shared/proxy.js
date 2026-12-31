// The blocking proxy both node versions run. Absolute-URL requests and CONNECT
// tunnels are handled here; anything else (the dashboard, the API) is routed by
// the caller through onDirect. No dependencies - just node:http and node:net.
import http from "node:http";
import net from "node:net";

const ABSOLUTE = /^https?:\/\//i;

function parseAbsolute(url) {
  try {
    const u = new URL(url);
    const port = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
    return { host: u.hostname.toLowerCase(), port };
  } catch {
    return null;
  }
}

// Handles a CONNECT tunnel (HTTPS through the proxy). Blocked hosts get a 403
// and the socket closes; allowed hosts get a raw byte tunnel to the server.
export function handleConnect(req, clientSocket, head, { isBlocked, onEvent }) {
  const hp = req.url || "";
  let host;
  let port;
  if (hp.startsWith("[")) {
    // IPv6 authority: [::1]:443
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
  const upstream = net.connect(port, host, () => {
    clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head && head.length) upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });
  upstream.on("error", () => clientSocket.destroy());
  clientSocket.on("error", () => upstream.destroy());
}

// Handles a plain-HTTP request that arrived with an absolute URL (a browser
// using us as its proxy). Blocked hosts get a 403; the rest are forwarded.
export function proxyRequest(req, res, { isBlocked, onEvent }) {
  const u = new URL(req.url);
  const host = u.hostname.toLowerCase();
  if (isBlocked(host)) {
    if (onEvent) onEvent(host, true);
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("Blocked by StopSpyingOnMe: " + host);
    return;
  }
  const port = u.port ? Number(u.port) : 80;
  const upstream = http.request(
    { host, port, method: req.method, path: u.pathname + u.search, headers: req.headers },
    (up) => {
      res.writeHead(up.statusCode, up.headers);
      up.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end();
  });
  req.pipe(upstream);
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