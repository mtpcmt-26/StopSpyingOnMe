# Phase 11 — Final security assessment (StopSpyingOnMe)

## Scope

StopSpyingOnMe is a transparent, opt-in website privacy blocker for **personally owned, unmanaged devices only**. It blocks connections to known tracker domains (GoGuardian, Securly, iboss, LanSchool, Lightspeed Filter, Linewize, ContentKeeper, Hapara, plus any domains you add) by running a local blocking proxy and/or a Chrome extension.

It is **not** for school, employer, parental, or administrator-managed devices. It does not defeat, disable, hide from, or bypass monitoring software installed by an administrator. It never enumerates, disables, or modifies other extensions. It does not hide its operation and makes no claim that monitoring cannot detect it.

Three run modes share the same block list:
- **Web app** — `node server.js`: loopback-only proxy + dashboard on `127.0.0.1:8787`.
- **Terminal** — `node cli.js`: same proxy, no dashboard, toggled with `t`.
- **Chrome extension** — Manifest V3, `declarativeNetRequest` + `storage` only, hotkey `Ctrl+Shift+S`.

## Original findings and remediation status

Phase 1 of this audit catalogued 13 findings across the pre-overhaul codebase. Every one is remediated in commit `62c8e8e` (branch `security-overhaul`):

| # | Finding | Status | Fix |
|---|---------|--------|-----|
| 1 | Proxy bound to all interfaces (open proxy) | Fixed | `server.listen(PORT, "127.0.0.1")`; socket-level loopback address check destroys non-loopback connections (`server.js:302`). |
| 2 | No CSRF protection on `POST /api/*` | Fixed | Origin/Referer check against loopback-only allowed origins; mismatched origin → `403` (`server.js:188`). |
| 3 | Unbounded request body → memory/DoS | Fixed | Bodies capped at 64 KB (`MAX_BODY_BYTES`); oversized → `413` (`security.js:130`, `server.js:106`). |
| 4 | No request/socket timeouts | Fixed | 30 s socket timeout on every accepted connection (`server.js:303`). |
| 5 | SSRF / DNS rebinding — any host forwarded | Fixed | `validateDestination()` rejects literal IPs, checks **every** resolved address (fail closed against rebinding), refuses private/loopback/link-local/multicast/reserved; proxy connects to the exact validated address, never re-resolves (`security.js:172`, `shared/proxy.js`). |
| 6 | Hop-by-hop headers forwarded upstream | Fixed | `stripHopByHopHeaders()` strips RFC 7230 hop-by-hop headers plus headers nominated by the `Connection` header, proxy headers (`X-Forwarded-*`, `Via`), and `Host` (`security.js:33`). |
| 7 | Ad hoc upstream cleanup on abort/error | Fixed | `closePair` pattern closes socket pairs on client abort, upstream error, and timeout (`shared/proxy.js`). |
| 8 | `management` permission enumerates/disables other extensions | Fixed | Permission removed from `manifest.json`; all `chrome.management`/`setEnabled` use deleted from `popup/` and `background.js`. |
| 9 | System-level detection of monitoring apps/processes/extensions | Fixed | `shared/system.js` and `core/detect.js` deleted; all references removed from popup, dashboard, tests, and README. No system/process scanning remains. |
| 10 | Overclaiming invisibility / defeating monitoring | Fixed | README rewritten with honest limitations; UI removed all "HIDDEN"/invisibility language. |
| 11 | Google Fonts loaded from the network | Fixed | `system-ui` font stack only; zero external network requests by the application itself. |
| 12 | Non-atomic state writes, no schema/size limits | Fixed | Atomic temp-file + rename writes; fixed-schema validation via `cleanState()`; `MAX_STATE_BYTES` (64 KB) enforced on load and save; oversized/corrupt state rejected (`shared/state.js`). |
| 13 | No security tests | Fixed | `test/security.test.js`, `test/server.test.js`, and `test/regression.test.js` cover SSRF, DNS rebinding, IPv6 classification, CSRF, malformed JSON, content-type validation, body limits, static-file path traversal, import-opens-no-listener, start-twice idempotency, exact-address connection, and stale-lock recovery. |

## Threat model

**Trust boundary: the local machine.** The application runs on a device the user owns and controls. The attacker models considered are:

- **A malicious website opened in the user's browser** attempting to reach the local proxy/dashboard or issue state-changing API requests. Mitigated by loopback-only binding (remote machines cannot connect at TCP layer) and CSRF Origin/Referer validation on all `POST /api/*` routes.
- **DNS rebinding** against the proxy: a hostname first resolves to a public address, then to an internal one. Mitigated by resolving per request and rejecting if **any** resolved address is private/reserved; the proxy connects to the validated address only and never re-resolves.
- **SSRF via the proxy** to internal services (router, intranet, loopback). Mitigated by `isPrivateOrReservedIP()` failing closed on every address class, including full IPv6 link-local (`fe80::/10`), IPv4-mapped IPv6, unique-local (`fc`/`fd`), multicast (`ff`), documentation (`2001:db8`), and all reserved IPv4 ranges.
- **Concurrent processes** (web server + terminal at once) corrupting `state.json` via read-modify-write races. Mitigated by an `O_EXCL` lock file with stale-lock (>5 s) recovery; all reads and writes hold the lock.
- **A crashed process leaving a stale lock**. Mitigated by mtime-based stale detection that clears the lock and retries.

## What StopSpyingOnMe does NOT do (honest limitations)

- Does not disable, modify, or interfere with any other installed extension (no `management` permission).
- Does not touch administrator-managed settings or policies.
- Does not hide its operation; the proxy prints its status to the terminal and the dashboard shows protection state.
- Does not block traffic that bypasses the proxy (web/terminal) or the extension's declarativeNetRequest rules (extension).
- Does not stop native applications such as LanSchool's on-screen monitor from working locally; blocking their cloud domains stops phoning home, not local overlays.
- Does not make the user invisible to network administrators; it only stops the browser from reaching listed tracker domains.
- Is not a VPN, ad blocker, or anti-malware tool.

## Verification

- Test suite: `node --test` → **62 tests, 0 failures** (`npm test`).
- All JS files pass `node --check`.
- CLI (`node cli.js`) and web server (`node server.js`) verified starting manually on `127.0.0.1:8787`.
- Committed as `62c8e8e` on branch `security-overhaul`, pushed to `https://github.com/mtpcmt-26/StopSpyingOnMe.git`.
- Tests run on Node 20, 22, and 24 via GitHub Actions (`.github/workflows/test.yml`).

## Extension permissions

Only `declarativeNetRequest` and `storage`. The `management` permission is deliberately not requested. StopSpyingOnMe never enumerates or modifies other extensions.
