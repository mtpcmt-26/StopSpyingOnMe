import { test } from "node:test";
import assert from "node:assert/strict";

import { detectTrackers } from "../core/detect.js";

const TRACKERS = [
  { id: "goguardian", name: "GoGuardian", domains: ["goguardian.com"], match: ["goguardian"] },
  { id: "securly", name: "Securly", domains: ["securly.com"], match: ["securly"] },
];

test("detectTrackers finds an installed tracker by extension name", () => {
  const found = detectTrackers(
    [{ name: "GoGuardian", enabled: true }],
    TRACKERS,
  );
  assert.deepEqual(found.map((t) => t.id), ["goguardian"]);
});

test("detectTrackers ignores disabled extensions", () => {
  const found = detectTrackers(
    [{ name: "GoGuardian", enabled: false }],
    TRACKERS,
  );
  assert.deepEqual(found, []);
});

test("detectTrackers returns nothing when no tracker is installed", () => {
  const found = detectTrackers(
    [{ name: "uBlock Origin", enabled: true }],
    TRACKERS,
  );
  assert.deepEqual(found, []);
});

test("detectTrackers handles a bad input list gracefully", () => {
  assert.deepEqual(detectTrackers(null, TRACKERS), []);
  assert.deepEqual(detectTrackers(undefined, TRACKERS), []);
});

test("detectTrackers matches case-insensitively", () => {
  const found = detectTrackers(
    [{ name: "SECURLY Helper", enabled: true }],
    TRACKERS,
  );
  assert.deepEqual(found.map((t) => t.id), ["securly"]);
});