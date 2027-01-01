import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, unlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  cleanState,
  normalizeDomain,
  loadState,
  saveState,
  DEFAULTS,
  MAX_STATE_BYTES,
} from "../shared/state.js";

async function withTempFile(fn) {
  const dir = await mkdtemp(join(tmpdir(), "ssom-state-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("normalizeDomain cleans messy input into a bare apex domain", () => {
  assert.equal(normalizeDomain("https://WWW.Example.com/path"), "example.com");
  assert.equal(normalizeDomain("Example.com"), "example.com");
  assert.equal(normalizeDomain("sub.example.com"), "sub.example.com");
  assert.equal(normalizeDomain(""), "");
  assert.equal(normalizeDomain("not a domain"), "");
  assert.equal(normalizeDomain("127.0.0.1"), "127.0.0.1"); // IP literals pass normalization
  assert.equal(normalizeDomain("a".repeat(300)), ""); // too long
});

test("cleanState applies safe defaults", () => {
  assert.deepEqual(cleanState(null), DEFAULTS);
  assert.deepEqual(cleanState(undefined), DEFAULTS);
  assert.deepEqual(cleanState({}), DEFAULTS);
  assert.deepEqual(cleanState("not an object"), DEFAULTS);
  assert.deepEqual(cleanState([1, 2]), DEFAULTS);
});

test("cleanState coerces enabled and preserves boolean", () => {
  assert.equal(cleanState({ enabled: false }).enabled, false);
  assert.equal(cleanState({ enabled: true }).enabled, true);
  assert.equal(cleanState({ enabled: "yes" }).enabled, true); // non-boolean -> default true
});

test("cleanState de-duplicates and caps domain lists", () => {
  const s = cleanState({
    customDomains: ["Example.com", "EXAMPLE.COM", "example.com"],
    disabledTrackers: ["goguardian", "goguardian"],
  });
  assert.deepEqual(s.customDomains, ["example.com"]);
  assert.deepEqual(s.disabledTrackers, ["goguardian"]);
});

test("cleanState drops invalid domains and keeps valid ones without silent truncation", () => {
  const many = Array.from({ length: 120 }, (_, i) => `site${i}.com`);
  const s = cleanState({ customDomains: [...many, "not a domain!!"], disabledTrackers: many });
  // All 120 valid domains are kept (no silent truncation); invalid entry dropped.
  assert.equal(s.customDomains.length, 120);
  assert.equal(s.disabledTrackers.length, 120);
  const big = cleanState({ customDomains: ["a".repeat(300).concat(".com")] });
  assert.deepEqual(big.customDomains, []);
});

test("loadState returns defaults for missing or corrupt file", async () => {
  await withTempFile(async (dir) => {
    const missing = join(dir, "nope.json");
    assert.deepEqual(loadState(missing), DEFAULTS);

    const corrupt = join(dir, "corrupt.json");
    await writeFile(corrupt, "{ not valid json");
    assert.deepEqual(loadState(corrupt), DEFAULTS);

    const oversized = join(dir, "big.json");
    await writeFile(oversized, " ".repeat(MAX_STATE_BYTES + 1));
    assert.deepEqual(loadState(oversized), DEFAULTS);
  });
});

test("saveState writes atomically and loadState reads it back", async () => {
  await withTempFile(async (dir) => {
    const file = join(dir, "state.json");
    const saved = saveState({ enabled: false, customDomains: ["example.com", "Example.com"] }, file);
    assert.deepEqual(saved.customDomains, ["example.com"]);
    assert.equal(saved.enabled, false);

    const loaded = loadState(file);
    assert.equal(loaded.enabled, false);
    assert.deepEqual(loaded.customDomains, ["example.com"]);

    // Temp file must not be left behind.
    const fs = await import("node:fs");
    assert.equal(fs.existsSync(file + ".tmp"), false);
  });
});

test("saveState rejects oversized state", () => {
  const huge = { customDomains: Array.from({ length: 5000 }, (_, i) => `site${i}.com`) };
  assert.throws(() => saveState(huge), /too large to persist/);
});

test("DEFAULTS shape is stable", () => {
  assert.equal(DEFAULTS.enabled, true);
  assert.deepEqual(DEFAULTS.customDomains, []);
  assert.deepEqual(DEFAULTS.disabledTrackers, []);
});
