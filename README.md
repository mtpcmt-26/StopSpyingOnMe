# StopSpyingOnMe

A transparent, opt-in website privacy blocker for personally owned, unmanaged devices.

StopSpyingOnMe cuts off connections to known tracker websites (GoGuardian, Securly, iboss,
LanSchool, Lightspeed Filter, Linewize, ContentKeeper, Hapara and any extra domains you add).
It runs entirely on your machine and is only reachable from your machine - it is never an open
proxy and it never phones home to an external service.

This is a privacy tool for devices you own. It is **not** for school, employer, parental, or
administrator-managed devices, and it does not attempt to defeat, disable, or hide from
monitoring software installed by an administrator.

## How it works

StopSpyingOnMe runs a small local blocking proxy on `127.0.0.1:8787` (loopback only). When
protection is on, requests to tracker domains are cut off; everything else connects normally.
A dashboard lets you watch and toggle protection.

Three ways to run it - pick whichever suits your machine:

### Option A — the web app (recommended)

Runs a tiny server on your computer with a browser dashboard.

1. Install [Node.js](https://nodejs.org) if you don't have it.
2. In this folder, run:
   ```
   node server.js
   ```
3. Point your browser at the proxy it prints (`127.0.0.1:8787`):
   - **Chrome / Edge:** `chrome --proxy-server=http://127.0.0.1:8787` (or a proxy-switcher add-on).
   - **Firefox:** Settings → Network proxy → Manual proxy → `127.0.0.1`, port `8787`.
   - **Whole computer:** set your system proxy to `127.0.0.1:8787`.
4. Open <http://127.0.0.1:8787>. You'll see **PROTECTION ON** or **PROTECTION OFF** and a
   big toggle button. Press `t` on your keyboard to toggle quickly.

Leave the terminal window open while you browse - that's the server doing the blocking.

### Option B — the terminal

Same blocking, no browser dashboard:

```
node cli.js
```

Point your browser at `127.0.0.1:8787` like above, then use `t` to toggle and `q` to quit.

### Option C — the Chrome extension (best for Chromebooks)

No proxy setup; the extension blocks the same domains with Manifest V3.

1. Open `chrome://extensions`, turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.
3. Pin the shield icon. Toggle it any time, or use the hotkey
   <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd>.
   On Chromebooks, if the chord doesn't trigger, remap it at `chrome://extensions/shortcuts`.

The extension keeps its own settings in `chrome.storage`; the web/terminal versions share a
local `state.json` in this folder.

## What it blocks

GoGuardian, Securly, iboss, LanSchool, Lightspeed Filter, Linewize, ContentKeeper and Hapara
- each with its known cloud domains. You can also block any extra website yourself from the
dashboard or the extension popup, and pause individual trackers.

## Honest limitations

- Protection only applies to traffic routed through the local proxy (web/terminal) or to
  domains blocked by the extension rules. It cannot see or block anything that bypasses it.
- It does not disable, modify, or interfere with any other installed extension, and it never
  touches administrator-managed settings.
- It does not hide its operation, and it makes no claim that monitoring cannot detect it.
- LanSchool's on-screen monitoring is a native app, not a website; blocking its domains stops
  it phoning home but not a local overlay.
- This is for personally owned, unmanaged devices. Do not install it on a device managed by a
  school, employer, or administrator.

## Privacy

- Runs locally. No telemetry, analytics, or remote logging.
- No external connections are made by the application itself (no external fonts, no
  check-in servers). The only network traffic is the pages you choose to open through the
  local proxy.
- Blocking state is stored locally (`state.json` for the web/terminal versions,
  `chrome.storage` for the extension) and never uploaded.
- `state.json` is gitignored and never committed.

## Security model

- The proxy binds to `127.0.0.1` only; remote clients are refused.
- State-changing API requests require a matching `Origin` (CSRF protection).
- Request bodies are capped at 64 KB.
- The proxy never connects to private, loopback, link-local, multicast, or reserved
  addresses, and resolves destinations per request to avoid DNS rebinding.
- Hop-by-hop and proxy-specific headers are stripped before forwarding.
- State is persisted atomically (temp file + rename) and validated against a fixed schema.

## Extension permissions

Only `declarativeNetRequest` and `storage`. The `management` permission is deliberately not
requested - StopSpyingOnMe never enumerates or modifies other extensions.

## For developers

```
npm test        # run the unit test suite
npm run web     # start the localhost dashboard server
npm run cli     # start the terminal version
npm run icons   # regenerate the PNG icons from scratch
```

Tests run on Node 20, 22, and 24 via GitHub Actions.

## License

MIT — see [LICENSE](LICENSE).
