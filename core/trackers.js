// The list of school trackers StopSpyingOnMe knows how to block.
//
// TO ADD A TRACKER: copy one of the blocks below, give it a unique id, the
// name schools use for it, the cloud domains it phones home to (apex domains
// only - Chrome blocks every subdomain for free), and the words its browser
// extension is usually named with. That is the whole job.
//
// Students can also block a one-off domain from the popup without editing
// this file at all.

export const TRACKERS = [
  {
    id: "goguardian",
    name: "GoGuardian",
    domains: ["goguardian.com", "goguardian.net", "goguardian.firebaseapp.com"],
    match: ["goguardian"],
  },
  {
    id: "securly",
    name: "Securly",
    domains: ["securly.com", "securlycdn.com", "securlyinsights.com"],
    match: ["securly"],
  },
  {
    id: "iboss",
    name: "iboss",
    domains: ["iboss.com", "ibosseng.com"],
    match: ["iboss"],
  },
  {
    id: "lanschool",
    name: "LanSchool",
    domains: ["lanschool.com"],
    match: ["lanschool"],
  },
  {
    id: "lightspeed",
    name: "Lightspeed Filter",
    domains: ["lightspeedsys.com", "lightspeedsystems.com"],
    match: ["lightspeed"],
  },
  {
    id: "linewize",
    name: "Linewize (Filter / Classroom)",
    domains: ["linewize.com", "filterby.com", "classroomby.com"],
    match: ["linewize", "filter by", "classroom by"],
  },
  {
    id: "contentkeeper",
    name: "ContentKeeper",
    domains: ["contentkeeper.com", "ckpolicy.com"],
    match: ["contentkeeper"],
  },
  {
    id: "hapara",
    name: "Hapara",
    domains: ["hapara.com"],
    match: ["hapara"],
  },
];

// Every domain we know how to block, de-duplicated.
export function allDomains(trackers = TRACKERS) {
  const set = new Set();
  for (const t of trackers) for (const d of t.domains) set.add(d);
  return [...set];
}

// Which tracker (if any) owns a hostname - used to label what got blocked.
// Matches the apex domain and any subdomain of it.
export function trackerForHost(host, trackers = TRACKERS) {
  const h = String(host || "").toLowerCase();
  for (const t of trackers) {
    for (const d of t.domains) {
      if (h === d || h.endsWith("." + d)) return t;
    }
  }
  return null;
}

// The domains to block for a given set of enabled tracker ids. Pass null for
// "everything", which is the default state.
export function domainsFor(enabledIds, trackers = TRACKERS) {
  const allowed = enabledIds == null ? null : new Set(enabledIds);
  const set = new Set();
  for (const t of trackers) {
    if (allowed && !allowed.has(t.id)) continue;
    for (const d of t.domains) set.add(d);
  }
  return [...set];
}