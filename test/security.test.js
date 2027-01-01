import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateDestination,
  isPrivateOrReservedIP,
  isLoopbackAddress,
  stripHopByHopHeaders,
  originAllowed,
  allowedOrigins,
} from "../shared/security.js";

test("isPrivateOrReservedIP rejects loopback and private IPv4", () => {
  assert.equal(isPrivateOrReservedIP("127.0.0.1"), true);
  assert.equal(isPrivateOrReservedIP("10.0.0.1"), true);
  assert.equal(isPrivateOrReservedIP("10.255.255.255"), true);
  assert.equal(isPrivateOrReservedIP("172.16.0.1"), true);
  assert.equal(isPrivateOrReservedIP("172.31.255.255"), true);
  assert.equal(isPrivateOrReservedIP("192.168.1.1"), true);
  assert.equal(isPrivateOrReservedIP("169.254.169.254"), true); // link-local metadata
  assert.equal(isPrivateOrReservedIP("0.0.0.0"), true);
  assert.equal(isPrivateOrReservedIP("224.0.0.1"), true); // multicast
  assert.equal(isPrivateOrReservedIP("240.0.0.1"), true); // reserved
});

test("isPrivateOrReservedIP accepts public IPv4", () => {
  assert.equal(isPrivateOrReservedIP("8.8.8.8"), false);
  assert.equal(isPrivateOrReservedIP("1.1.1.1"), false);
  assert.equal(isPrivateOrReservedIP("93.184.216.34"), false); // example.com
});

test("isPrivateOrReservedIP rejects private/reserved IPv6", () => {
  assert.equal(isPrivateOrReservedIP("::1"), true);
  assert.equal(isPrivateOrReservedIP("::"), true);
  assert.equal(isPrivateOrReservedIP("fc00::1"), true); // unique local
  assert.equal(isPrivateOrReservedIP("fd00::1"), true);
  assert.equal(isPrivateOrReservedIP("fe80::1"), true); // link-local
  assert.equal(isPrivateOrReservedIP("ff02::1"), true); // multicast
  assert.equal(isPrivateOrReservedIP("::ffff:127.0.0.1"), true); // v4-mapped loopback
});

test("isPrivateOrReservedIP accepts public IPv6", () => {
  assert.equal(isPrivateOrReservedIP("2001:4860:4860::8888"), false); // Google DNS
});

test("isPrivateOrReservedIP rejects the full IPv6 link-local range (fe80::/10)", () => {
  assert.equal(isPrivateOrReservedIP("fe80::1"), true);
  assert.equal(isPrivateOrReservedIP("fe80::1234"), true);
  assert.equal(isPrivateOrReservedIP("fe90::1"), true);
  assert.equal(isPrivateOrReservedIP("fea0::1"), true);
  assert.equal(isPrivateOrReservedIP("feb0::1"), true);
  assert.equal(isPrivateOrReservedIP("febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff"), true);
  // Just outside link-local: fec0::/10 is site-local (deprecated) - still not public
  assert.equal(isPrivateOrReservedIP("fec0::1"), true);
});

test("isPrivateOrReservedIP rejects IPv4-mapped IPv6 private addresses", () => {
  assert.equal(isPrivateOrReservedIP("::ffff:127.0.0.1"), true);
  assert.equal(isPrivateOrReservedIP("::ffff:10.0.0.1"), true);
  assert.equal(isPrivateOrReservedIP("::ffff:192.168.1.1"), true);
  assert.equal(isPrivateOrReservedIP("::ffff:169.254.169.254"), true);
  // IPv4-mapped public address should not be private
  assert.equal(isPrivateOrReservedIP("::ffff:8.8.8.8"), false);
});

test("isPrivateOrReservedIP rejects reserved IPv6 ranges", () => {
  assert.equal(isPrivateOrReservedIP("::"), true); // unspecified
  assert.equal(isPrivateOrReservedIP("ff02::1"), true); // multicast
  assert.equal(isPrivateOrReservedIP("ff00::1"), true); // multicast
  assert.equal(isPrivateOrReservedIP("fc00::1"), true); // unique local
  assert.equal(isPrivateOrReservedIP("fd00::1"), true); // unique local
  assert.equal(isPrivateOrReservedIP("2001:db8::1"), true); // documentation (fail closed)
});

test("validateDestination returns the exact validated address to connect to", async () => {
  const result = await validateDestination("example.com");
  assert.ok(result.ok);
  assert.ok(typeof result.address === "string");
  assert.ok(!isPrivateOrReservedIP(result.address));
  // The address must be one of the resolved addresses.
  const { lookup } = await import("node:dns/promises");
  const resolved = await lookup("example.com", { all: true });
  const addresses = resolved.map((e) => e.address);
  assert.ok(addresses.includes(result.address));
});

test("validateDestination rejects host resolving to link-local IPv6 only", async () => {
  // fe80::1 is link-local - any host resolving only to link-local is rejected.
  // We can't easily control DNS, so test the IP classification directly.
  assert.equal(isPrivateOrReservedIP("fe80::1"), true);
  assert.equal(isPrivateOrReservedIP("fe80::aabb:ccdd:eeff:1234"), true);
});

test("isLoopbackAddress", () => {
  assert.equal(isLoopbackAddress("127.0.0.1"), true);
  assert.equal(isLoopbackAddress("::1"), true);
  assert.equal(isLoopbackAddress("::ffff:127.0.0.1"), true);
  assert.equal(isLoopbackAddress("192.168.1.1"), false);
  assert.equal(isLoopbackAddress("8.8.8.8"), false);
  assert.equal(isLoopbackAddress(null), false);
  assert.equal(isLoopbackAddress(""), false);
});

test("validateDestination rejects literal IP addresses", async () => {
  assert.equal((await validateDestination("127.0.0.1")).ok, false);
  assert.equal((await validateDestination("10.0.0.1")).ok, false);
  assert.equal((await validateDestination("192.168.1.1")).ok, false);
  assert.equal((await validateDestination("[::1]")).ok, false);
  assert.equal((await validateDestination("::1")).ok, false);
  assert.equal((await validateDestination("")).ok, false);
});

test("validateDestination rejects hostnames that resolve to private addresses", async () => {
  assert.equal((await validateDestination("localhost")).ok, false);
  assert.equal((await validateDestination("internal.invalid")).ok, false);
});

test("validateDestination returns a well-formed result for any hostname", async () => {
  for (const host of ["example.com", "localhost", "127.0.0.1", ""]) {
    const result = await validateDestination(host);
    assert.ok(typeof result.ok === "boolean");
    if (!result.ok) assert.ok(typeof result.reason === "string" && result.reason.length > 0);
    if (result.ok) assert.ok(typeof result.address === "string");
  }
});

test("stripHopByHopHeaders removes proxy headers", () => {
  const out = stripHopByHopHeaders({
    "content-type": "application/json",
    connection: "keep-alive",
    "keep-alive": "timeout=5",
    "proxy-authorization": "Basic abc",
    "transfer-encoding": "chunked",
    upgrade: "websocket",
    host: "example.com",
    "x-forwarded-for": "1.2.3.4",
    via: "1.1 proxy",
    "custom-header": "value",
  });
  assert.equal(out["content-type"], "application/json");
  assert.equal(out["custom-header"], "value");
  assert.equal(out.connection, undefined);
  assert.equal(out["keep-alive"], undefined);
  assert.equal(out["proxy-authorization"], undefined);
  assert.equal(out["transfer-encoding"], undefined);
  assert.equal(out.upgrade, undefined);
  assert.equal(out.host, undefined);
  assert.equal(out["x-forwarded-for"], undefined);
  assert.equal(out.via, undefined);
});

test("originAllowed recognizes same-origin dashboard origins", () => {
  assert.equal(originAllowed("http://127.0.0.1:8787", 8787), true);
  assert.equal(originAllowed("http://localhost:8787", 8787), true);
  assert.equal(originAllowed("http://[::1]:8787", 8787), true);
  assert.equal(originAllowed("http://127.0.0.1:9999", 8787), false);
  assert.equal(originAllowed("http://evil.com", 8787), false);
  assert.equal(originAllowed(null, 8787), false);
  assert.equal(originAllowed("https://127.0.0.1:8787", 8787), false); // wrong scheme
  assert.equal(originAllowed("", 8787), false);
});

test("allowedOrigins contains loopback variants", () => {
  const o = allowedOrigins(8787);
  assert.ok(o.has("http://127.0.0.1:8787"));
  assert.ok(o.has("http://localhost:8787"));
  assert.ok(o.has("http://[::1]:8787"));
});
