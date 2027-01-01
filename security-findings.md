# Phase 1 — Repository inspection findings (StopSpyingOnMe)

## Architecture
- `core/trackers.js` — pure list of 8 school trackers (id/name/domains/match).
- `core/rules.js` — `normalizeDomain`, `buildBlockRules` (declarativeNetRequest rule builder).
- `core/detect.js` — `detectTrackers`: matches installed Chrome extensions by name.
- `shared/blocked.js` — `blockedDomains(state)`, `makeBlocker(state)`.
- `shared/state.js` — `loadState`/`saveState` to `state.json`, coercion-only validation.
- `shared/system.js` — scans processes, installed apps, Chrome extensions for trackers.
- `shared/proxy.js` — `createProxyServer`: HTTP proxy + CONNECT tunneling.
- `server.js` — Node HTTP server: proxy + dashboard + JSON API on port 8787.
- `cli.js` — terminal version of the same proxy.
- `background.js` — MV3 service worker applying block rules via declarativeNetRequest.
- `popup/` — extension UI; uses `chrome.management` + `setEnabled` to disable extensions.
- `manifest.json` — permissions: declarativeNetRequest, storage, management.
- `web/public/` — dashboard (index.html, app.js, app.css) loads Google Fonts externally.

## Defects / security vulnerabilities
1. **No loopback-only binding** — `server.listen(PORT)` binds all interfaces; the proxy/dashboard is reachable from remote clients (open proxy).
2. **No CSRF protection** — state-changing `POST /api/*` endpoints accept any request.
3. **No body size limit** — unbounded `readBody` → memory/DoS.
4. **No request/socket timeouts** — connection exhaustion possible.
5. **SSRF / DNS rebinding** — proxy forwards to any host, including private/loopback/link-local/reserved addresses; no destination validation.
6. **No hop-by-hop header stripping** — proxy-specific headers forwarded upstream.
7. **Incomplete upstream cleanup** — client disconnect / upstream error handling is ad hoc.
8. **`management` permission** — extension enumerates and can disable other installed extensions (`chrome.management.getAll`, `setEnabled`). Least-privilege violation.
9. **System-level detection** — `shared/system.js` identifies school-monitoring apps/processes/extensions to neutralize; conflicts with opt-in personal-device framing.
10. **Overclaiming** — UI says "Trackers can't see you" / "HIDDEN" and implies invisibility/defeating monitoring.
11. **External font dependency** — Google Fonts loaded from the network (privacy leak, unexpected connection).
12. **State writes not atomic** — `writeFileSync` directly; no schema validation, no size limits, corruption not handled beyond coercion.
13. **No security tests** — existing tests cover pure logic only; nothing for proxy/SSRF/CSRF/file-path/API authorization.

## Features to remove (per directive)
- `shared/system.js` and `test/system.test.js` — system-level identification of monitoring software.
- `management` permission + all `chrome.management`/`setEnabled` use in `popup/` — never interfere with other extensions.
- Detection-based "disable extension" flow in the popup.
