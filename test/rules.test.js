import { test } from "node:test";
import assert from "node:assert/strict";

import { buildBlockRules, normalizeDomain } from "../core/rules.js";

test("buildBlockRules makes one block rule carrying every domain", () => {
  const rules = buildBlockRules(["goguardian.com", "securly.com"]);
  assert.equal(rules.length, 1);
  const [rule] = rules;
  assert.equal(rule.action.type, "block");
  assert.equal(typeof rule.id, "number");
  assert.deepEqual(rule.condition.requestDomains, [
    "goguardian.com",
    "securly.com",
  ]);
});

test("buildBlockRules de-duplicates and drops empty entries", () => {
  const rules = buildBlockRules(["a.com", "a.com", "", null, "b.com"]);
  assert.deepEqual(rules[0].condition.requestDomains, ["a.com", "b.com"]);
});

test("buildBlockRules returns no rules for an empty domain list", () => {
  assert.deepEqual(buildBlockRules([]), []);
  assert.deepEqual(buildBlockRules([null, ""]), []);
});

test("rule ids are unique so Chrome will not reject the set", () => {
  const rules = buildBlockRules(["a.com"]);
  const ids = rules.map((r) => r.id);
  assert.equal(ids.length, new Set(ids).size);
});

test("normalizeDomain cleans up messy input into a bare apex domain", () => {
  assert.equal(normalizeDomain("example.com"), "example.com");
  assert.equal(normalizeDomain("https://WWW.Example.com/path"), "example.com");
  assert.equal(normalizeDomain("  example.com  "), "example.com");
  assert.equal(normalizeDomain("http://user:pass@example.com:8080/x"), "example.com");
  assert.equal(normalizeDomain("example.com."), "example.com");
});

test("normalizeDomain rejects anything that is not a usable hostname", () => {
  assert.equal(normalizeDomain(""), "");
  assert.equal(normalizeDomain("   "), "");
  assert.equal(normalizeDomain("not a domain"), "");
  assert.equal(normalizeDomain("http://"), "");
  assert.equal(normalizeDomain("-bad.com"), "");
  assert.equal(normalizeDomain("bad..com"), "");
  assert.equal(normalizeDomain(null), "");
  assert.equal(normalizeDomain(42), "");
});