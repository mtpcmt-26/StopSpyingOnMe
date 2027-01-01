# StopSpyingOnMe

School software watches what you do in the browser. GoGuardian, Securly, LanSchool and the rest phone home to their servers the whole period. This cuts that phone-home line. It needs no admin rights and it's quiet: when it's on, your screen looks exactly like everyone else's.

It runs three ways. Pick whichever suits your machine.

## Option A — the web app (recommended, works in any browser)

This one runs a tiny server on your computer. Your browser routes through it, tracker sites get cut off, and you get a dashboard to watch and toggle.

1. Install [Node.js](https://nodejs.org) if you don't have it (one click, no admin needed on a personal machine).
2. In this folder, run:
   ```
   node server.js
   ```
3. Point your browser at the proxy it prints (`localhost:8787`):
   - **Chrome / Edge:** relaunch with `chrome --proxy-server=http://localhost:8787` (or use a proxy-switcher add-on).
   - **Firefox:** Settings → Network proxy → Manual proxy → `localhost`, port `8787`.
   - **Whole computer:** set your system proxy to `localhost:8787`.
4. Open <http://localhost:8787>. You'll see **HIDDEN** or **VISIBLE** and a big button. That's the whole interface.

Leave the terminal window open while you browse — that's the server doing the blocking.

## Option B — the terminal

Same blocking, no browser dashboard. Run:

```
node cli.js
```

Point your browser at `localhost:8787` like above, then use `t` to toggle and `q` to quit. It prints each tracker domain it cuts off.

## Option C — the Chrome extension (no server, best for Chromebooks)

If you're on a Chromebook or can't run Node, use the extension instead. It blocks the same domains with no proxy setup.

1. Open `chrome://extensions`, turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.
3. Pin the shield icon. Toggle it any time, or use the hotkey (default <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>).
   On Chromebooks, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> is reserved by the system, so if the default
   chord doesn't trigger the extension, remap it at `chrome://extensions/shortcuts`.

## What it blocks

GoGuardian, Securly, iboss, LanSchool, Lightspeed Filter, Linewize, ContentKeeper and Hapara — each with its known cloud domains. You can also block any extra website yourself from the dashboard or the extension popup.

## System check

The web dashboard ("Check this computer") and the terminal (press `s`) scan running programs, installed apps and Chrome extensions for known trackers - no admin rights needed. Anything found gets its internet cut when protection is on, and the extension popup offers to disable user-installed tracking extensions with one click.

Uninstalling is a different matter: an app or extension your school installed by policy can only be removed by an admin. For everything else, cutting its phone-home line is what StopSpyingOnMe can do without admin rights.

## Honest notes

- The web and terminal versions block by **routing your browser through them**. They can't see or block anything that doesn't go through the proxy. That's the trade for working in any browser.
- System-level removal has limits: school policy software needs an admin to uninstall. Blocking its domains never does.
- A blocked website you open on purpose will show an error — that's it doing its job. Tracker scripts and iframes just fail silently, which is what you want.
- LanSchool's on-screen monitoring is a native app, not a website; blocking its domains stops it phoning home but not a local overlay.
- The extension keeps its own settings; the web/terminal versions share a `state.json` in this folder.

## For developers

```
npm test        # run the unit tests
npm run icons   # regenerate the PNG icons from scratch
```

The blocking logic in `core/` and `shared/` is pure and unit-tested; the server and CLI are thin shells around it.

## License

MIT — see [LICENSE](LICENSE).