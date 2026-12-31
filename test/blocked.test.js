import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedDomains, makeBlocker } from "../shared/blocked.js";

test("makeBlocker blocks tracker apex domains and their subdomains", () => {
  const blocked = makeBlocker({ enabled: true });
  assert.equal(blocked("goguardian.com"), true);
  assert.equal(blocked("cdn.goguardian.com"), true);
  assert.equal(blocked("securly.com"), true);
});

test("makeBlocker blocks one-off custom domains the user added", () => {
  const blocked = makeBlocker({ enabled: true, customDomains: ["https://WWW.Example.com/path"] });
  assert.equal(blocked("example.com"), true);
  assert.equal(blocked("sub.example.com"), true);
});

test("makeBlocker blocks nothing when protection is off", () => {
  const blocked = makeBlocker({ enabled: false, customDomains: ["example.com"] });
  assert.equal(blocked("goguardian.com"), false);
  assert.equal(blocked("example.com"), false);
});

test("a disabled tracker is not blocked but the others still are", () => {
  const blocked = makeBlocker({ enabled: true, disabledTrackers: ["goguardian"] });
  assert.equal(blocked("goguardian.com"), false);
  assert.equal(blocked("securly.com"), true);
});

test("lookalike hostnames are not blocked (dot boundary respected)", () => {
  const blocked = makeBlocker({ enabled: true });
  assert.equal(blocked("notgoguardian.com"), false);
  assert.equal(blocked("goguardian.com.evil.com"), false);
  assert.equal(blocked("evil.com"), false);
});

test("blockedDomains merges enabled tracker domains with cleaned custom domains", () => {
  const list = blockedDomains({ enabled: true, disabledTrackers: ["goguardian"], customDomains: ["Example.com"] });
  assert.ok(list.includes("securly.com"));
  assert.ok(list.includes("example.com"));
  assert.ok(!list.includes("goguardian.com"));
});