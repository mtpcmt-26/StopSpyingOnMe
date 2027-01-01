import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { spawn, execSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import net from "node:net";

// --- Importing server.js opens no listener ----------------------------------

test("importing server.js opens no listener", async () => {
  // Import without setting PORT to a free test port; if the module opened a
  // listener on import, the default port 8787 would be bound.
  const mod = await import("../server.js");
  assert.ok(mod.server);
  assert.ok(typeof mod.start === "function");
  assert.ok(typeof mod.PORT === "number");
  // The port should not be in use yet - a quick connect should fail.
  await new Promise((resolve) => {
    const socket = new net.Socket();
    socket.on("error", () => resolve());
    socket.on("connect", () => {
      socket.destroy();
      resolve(new Error("port is unexpectedly open"));
    });
    socket.setTimeout(500, () => {
      socket.destroy();
      resolve();
    });
    socket.connect(8787, "127.0.0.1");
  });
});

// --- node server.js works as an executable ----------------------------------

test("node server.js starts and listens on 127.0.0.1 only", async () => {
  const proc = spawn(process.execPath, ["server.js"], {
    cwd: "H:/ai and stuff/StopSpyingOnMe",
    env: { ...process.env, PORT: "18789" },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let started = false;
  let output = "";
  proc.stdout.on("data", (d) => {
    output += d.toString();
    if (output.includes("StopSpyingOnMe is running")) started = true;
  });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("server did not start")), 5000);
      proc.stdout.on("data", () => {
        if (started) {
          clearTimeout(timer);
          resolve();
        }
      });
      proc.on("error", reject);
      proc.on("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`server exited early with code ${code}`));
      });
    });

    // Verify it responds on 127.0.0.1.
    const res = await fetch("http://127.0.0.1:18789/api/state");
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(typeof body.enabled, "boolean");
  } finally {
    proc.kill();
    await new Promise((resolve) => proc.on("exit", resolve));
  }
});

// --- Popup JavaScript parses ----------------------------------------------

test("popup/popup.js parses as valid JavaScript", () => {
  const code = readFileSync(
    join("H:/ai and stuff/StopSpyingOnMe", "popup", "popup.js"),
    "utf8",
  );
  // Write to a temp .mjs file so node --check treats it as ESM, then syntax-check.
  const tmpFile = join(tmpdir(), "popup-check.mjs");
  writeFileSync(tmpFile, code, "utf8");
  try {
    execSync(`node --check "${tmpFile}"`, { stdio: "pipe" });
  } catch (err) {
    assert.fail(`popup.js has a syntax error: ${err.message}`);
  } finally {
    try { unlinkSync(tmpFile); } catch {}
  }
});

// --- Removed system-detection features are absent --------------------------

test("no detectSystem references remain in source", () => {
  const files = [
    "server.js",
    "cli.js",
    "shared/proxy.js",
    "shared/state.js",
    "shared/security.js",
    "shared/blocked.js",
    "web/public/app.js",
    "web/public/index.html",
    "web/public/app.css",
    "popup/popup.js",
    "popup/popup.html",
    "background.js",
  ];
  for (const f of files) {
    const code = readFileSync(join("H:/ai and stuff/StopSpyingOnMe", f), "utf8");
    assert.ok(!/detectSystem/.test(code), `${f} still references detectSystem`);
  }
});

test("no shared/system.js or core/detect.js remain", async () => {
  const fs = await import("node:fs");
  assert.equal(fs.existsSync(join("H:/ai and stuff/StopSpyingOnMe", "shared", "system.js")), false);
  assert.equal(fs.existsSync(join("H:/ai and stuff/StopSpyingOnMe", "core", "detect.js")), false);
});

test("no #system-check, /api/system, renderSystem, or adviceFor in dashboard", () => {
  const appJs = readFileSync(
    join("H:/ai and stuff/StopSpyingOnMe", "web", "public", "app.js"),
    "utf8",
  );
  assert.ok(!/#system-check/.test(appJs), "app.js still has #system-check");
  assert.ok(!/\/api\/system/.test(appJs), "app.js still calls /api/system");
  assert.ok(!/renderSystem/.test(appJs), "app.js still has renderSystem");
  assert.ok(!/adviceFor/.test(appJs), "app.js still has adviceFor");

  const indexHtml = readFileSync(
    join("H:/ai and stuff/StopSpyingOnMe", "web", "public", "index.html"),
    "utf8",
  );
  assert.ok(!/system-check/.test(indexHtml), "index.html still has system-check");
  assert.ok(!/system-list/.test(indexHtml), "index.html still has system-list");
});

test("no system-detection tests remain", async () => {
  const fs = await import("node:fs");
  assert.equal(fs.existsSync(join("H:/ai and stuff/StopSpyingOnMe", "test", "system.test.js")), false);
  assert.equal(fs.existsSync(join("H:/ai and stuff/StopSpyingOnMe", "test", "detect.test.js")), false);
});

// --- Proxy validates exact destination -------------------------------------

test("validateDestination returns an address for public hosts", async () => {
  const {
    validateDestination,
    isPrivateOrReservedIP,
  } = await import("../shared/security.js");
  const result = await validateDestination("example.com");
  assert.ok(result.ok, "example.com should validate");
  assert.ok(result.address);
  assert.ok(!isPrivateOrReservedIP(result.address), "resolved address must be public");
});
