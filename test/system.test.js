import { test } from "node:test";
import assert from "node:assert/strict";
import { trackerForName, detectSystem } from "../shared/system.js";

test("trackerForName matches trackers by process / app / extension name", () => {
  assert.equal(trackerForName("GoGuardian Admin").id, "goguardian");
  assert.equal(trackerForName("LanSchool Student").id, "lanschool");
  assert.equal(trackerForName("securly").id, "securly");
  assert.equal(trackerForName("ContentKeeper Relay").id, "contentkeeper");
});

test("trackerForName does not match unrelated names", () => {
  assert.equal(trackerForName("Google Chrome"), null);
  assert.equal(trackerForName("Zoom"), null);
  assert.equal(trackerForName("boss"), null);
});

test("detectSystem returns a list of shaped findings", () => {
  const found = detectSystem();
  assert.ok(Array.isArray(found));
  for (const f of found) {
    assert.ok(["process", "application", "extension"].includes(f.source));
    assert.ok(typeof f.name === "string" && f.name.length > 0);
    assert.ok(f.tracker === null || typeof f.tracker.id === "string");
  }
});
