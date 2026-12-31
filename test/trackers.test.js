import { test } from "node:test";
import assert from "node:assert/strict";

import {
  TRACKERS,
  allDomains,
  trackerForHost,
  domainsFor,
} from "../core/trackers.js";

test("allDomains de-duplicates across trackers", () => {
  const fake = [
    { id: "a", name: "A", domains: ["x.com", "shared.com"] },
    { id: "b", name: "B", domains: ["shared.com", "y.com"] },
  ];
  assert.deepEqual(allDomains(fake).sort(), ["shared.com", "x.com", "y.com"]);
});

test("the real list has no duplicate domains", () => {
  const domains = allDomains();
  assert.equal(domains.length, new Set(domains).size);
  assert.ok(domains.length > 0);
});

test("trackerForHost matches apex and subdomains, rejects lookalikes", () => {
  assert.equal(trackerForHost("goguardian.com").id, "goguardian");
  assert.equal(trackerForHost("admin.goguardian.com").id, "goguardian");
  assert.equal(trackerForHost("a.b.securly.com").id, "securly");
  assert.equal(trackerForHost("notgoguardian.com"), null);
  assert.equal(trackerForHost("goguardian.com.evil.net"), null);
  assert.equal(trackerForHost(""), null);
  assert.equal(trackerForHost(null), null);
});

test("domainsFor(null) blocks everything; an id list filters", () => {
  const fake = [
    { id: "a", name: "A", domains: ["x.com"] },
    { id: "b", name: "B", domains: ["y.com"] },
  ];
  assert.deepEqual(domainsFor(null, fake).sort(), ["x.com", "y.com"]);
  assert.deepEqual(domainsFor(["a"], fake), ["x.com"]);
  assert.deepEqual(domainsFor([], fake), []);
});

test("every real tracker has an id, name, domains and match tokens", () => {
  for (const t of TRACKERS) {
    assert.ok(t.id && t.name, "tracker needs id and name");
    assert.ok(Array.isArray(t.domains) && t.domains.length, `${t.id} domains`);
    assert.ok(Array.isArray(t.match) && t.match.length, `${t.id} match`);
    for (const d of t.domains) {
      assert.ok(/^[a-z0-9.-]+$/.test(d), `${t.id} domain ${d} is ascii`);
    }
  }
});