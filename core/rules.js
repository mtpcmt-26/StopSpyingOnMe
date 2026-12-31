// Builds the declarativeNetRequest rules that block the tracker domains.
// Pure - no chrome.* - so it can be unit-tested without a browser.

// A valid hostname: each label is alnum with optional inner hyphens.
const HOST =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

// Turns whatever a user types ("https://WWW.Example.com/path") into a bare
// apex domain ("example.com") so requestDomains matches it and its subdomains.
// Returns "" for anything that is not a usable hostname.
export function normalizeDomain(input) {
  if (typeof input !== "string") return "";
  let s = input.trim().toLowerCase();
  if (!s) return "";
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, ""); // strip scheme
  s = s.split(/[/?#]/)[0]; // strip path/query/fragment
  s = s.split("@").pop(); // strip user:pass@
  s = s.split(":")[0]; // strip :port
  s = s.replace(/^www\./, ""); // a leading www is never the point
  s = s.replace(/\.$/, ""); // strip root dot
  return HOST.test(s) ? s : "";
}

// One block rule carries every domain in condition.requestDomains (Chrome
// matches subdomains for free), so toggling is a single add or remove.
export function buildBlockRules(domains) {
  const list = [...new Set(domains)].filter(Boolean);
  if (list.length === 0) return [];
  return [
    {
      id: 1,
      priority: 1,
      action: { type: "block" },
      condition: { requestDomains: list },
    },
  ];
}