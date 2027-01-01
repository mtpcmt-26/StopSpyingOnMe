import { test } from "node:test";
import assert from "node:assert/strict";

// Set the port before dynamically importing the server so it binds to a test
// port instead of the default 8787.
process.env.PORT = "18787";
const { server, start } = await import("../server.js");

function startServer() {
  start();
  return new Promise((resolve, reject) => {
    const onError = (err) => reject(err);
    server.once("error", onError);
    server.once("listening", () => {
      server.removeListener("error", onError);
      resolve();
    });
  });
}

function stopServer() {
  return new Promise((resolve) => server.close(resolve));
}

async function request(path, opts = {}) {
  return fetch("http://127.0.0.1:18787" + path, opts);
}

test("GET /api/state returns current state", async () => {
  await startServer();
  try {
    const res = await request("/api/state");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/json; charset=utf-8");
    const body = await res.json();
    assert.equal(typeof body.enabled, "boolean");
    assert.ok(Array.isArray(body.trackers));
    assert.equal(body.trackers.length, 8);
  } finally {
    await stopServer();
  }
});

test("state-changing POST without a matching Origin is rejected (CSRF)", async () => {
  await startServer();
  try {
    const res = await request("/api/toggle", {
      method: "POST",
      headers: { origin: "http://evil.com" },
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.ok(/origin/i.test(body.error));
  } finally {
    await stopServer();
  }
});

test("state-changing POST with matching Origin succeeds", async () => {
  await startServer();
  try {
    const before = await (await request("/api/state")).json();
    const res = await request("/api/toggle", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:18787" },
    });
    assert.equal(res.status, 200);
    const after = await res.json();
    assert.equal(after.enabled, !before.enabled);
  } finally {
    await stopServer();
  }
});

test("oversized request body is rejected", async () => {
  await startServer();
  try {
    const big = "x".repeat(100 * 1024);
    const res = await request("/api/custom", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:18787", "content-type": "application/json" },
      body: JSON.stringify({ domain: big }),
    });
    assert.equal(res.status, 413);
  } finally {
    await stopServer();
  }
});

test("invalid domain is rejected with 400", async () => {
  await startServer();
  try {
    const res = await request("/api/custom", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:18787", "content-type": "application/json" },
      body: JSON.stringify({ domain: "not a domain!!" }),
    });
    assert.equal(res.status, 400);
  } finally {
    await stopServer();
  }
});

test("static file serving stays inside the public directory", async () => {
  await startServer();
  try {
    const res = await request("/../package.json");
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, "not found");
  } finally {
    await stopServer();
  }
});

test("unknown API routes return 404", async () => {
  await startServer();
  try {
    const res = await request("/api/does-not-exist", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:18787" },
    });
    assert.equal(res.status, 404);
  } finally {
    await stopServer();
  }
});

test("serving the dashboard returns HTML", async () => {
  await startServer();
  try {
    const res = await request("/");
    assert.equal(res.status, 200);
    assert.ok(res.headers.get("content-type").includes("text/html"));
    const text = await res.text();
    assert.ok(text.includes("StopSpyingOnMe"));
  } finally {
    await stopServer();
  }
});

test("calling start() twice does not crash or create a second listener", async () => {
  await startServer();
  try {
    // Second start should be a no-op (already listening).
    await start();
    const res = await request("/api/state");
    assert.equal(res.status, 200);
  } finally {
    await stopServer();
  }
});

test("malformed JSON body is rejected with 400", async () => {
  await startServer();
  try {
    const res = await request("/api/custom", {
      method: "POST",
      headers: {
        origin: "http://127.0.0.1:18787",
        "content-type": "application/json",
      },
      body: "{ not valid json",
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.ok(/json/i.test(body.error));
  } finally {
    await stopServer();
  }
});

test("missing content-type on JSON endpoint returns 400", async () => {
  await startServer();
  try {
    const res = await request("/api/custom", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:18787" },
      body: JSON.stringify({ domain: "example.com" }),
    });
    assert.equal(res.status, 400);
  } finally {
    await stopServer();
  }
});
