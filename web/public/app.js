// Dashboard logic. Talks to the local JSON API and keeps the page in sync.
const $ = (s) => document.querySelector(s);

const SHIELD =
  '<svg viewBox="0 0 24 24" width="34" height="34" fill="none"><path d="M12 2l8 3v6c0 5-3.4 8.6-8 11-4.6-2.4-8-6-8-11V5l8-3z" fill="currentColor"/><path d="M8.6 12.2l2.3 2.3 4.5-4.8" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const EYE =
  '<svg viewBox="0 0 24 24" width="34" height="34" fill="none"><path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.8" fill="currentColor"/></svg>';

let state = null;

async function api(path, body) {
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = `Server returned ${res.status}`;
    try {
      msg = (await res.json()).error || msg;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

function toast(msg) {
  const t = document.createElement("p");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function render() {
  if (!state) return;
  const on = state.enabled;
  document.body.classList.toggle("is-visible", !on);

  $("#hero-icon").innerHTML = on ? SHIELD : EYE;
  $("#hero-word").textContent = on ? "PROTECTION ON" : "PROTECTION OFF";
  $("#hero-sub").textContent = on
    ? "Tracker websites are blocked right now."
    : "Tracker websites are not blocked right now.";
  const btn = $("#toggle");
  btn.textContent = on ? "Turn off" : "Turn on";
  btn.setAttribute("aria-pressed", String(on));

  $("#total").textContent =
    state.totalBlocked > 0
      ? state.totalBlocked.toLocaleString() + " requests blocked since you started."
      : "";

  const list = $("#trackers");
  list.textContent = "";
  for (const t of state.trackers) {
    const li = el("li", t.disabled ? "paused" : on ? "blocking" : "off");
    li.appendChild(el("span", "t-name", t.name));
    if (t.blocked > 0) li.appendChild(el("span", "t-count", t.blocked.toLocaleString() + " blocked"));
    const pause = el("button", "t-pause", t.disabled ? "Resume" : "Pause");
    pause.type = "button";
    pause.addEventListener("click", async () => {
      try {
        state = await api("/api/tracker", { id: t.id, disabled: !t.disabled });
        render();
      } catch (err) {
        toast(err.message);
      }
    });
    li.appendChild(pause);
    list.appendChild(li);
  }

  const custom = $("#custom");
  custom.textContent = "";
  for (const dom of state.customDomains) {
    const li = el("li");
    li.appendChild(el("span", null, dom));
    const x = el("button", null, "×");
    x.type = "button";
    x.setAttribute("aria-label", "Stop blocking " + dom);
    x.addEventListener("click", async () => {
      try {
        state = await api("/api/custom/remove", { domain: dom });
        render();
      } catch (err) {
        toast(err.message);
      }
    });
    li.appendChild(x);
    custom.appendChild(li);
  }
}

async function refresh() {
  try {
    state = await api("/api/state");
    render();
  } catch (err) {
    toast(err.message);
  }
}

$("#toggle").addEventListener("click", async () => {
  try {
    state = await api("/api/toggle");
    render();
  } catch (err) {
    toast(err.message);
  }
});

$("#addform").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#custom-input");
  if (!input.value.trim()) return;
  try {
    state = await api("/api/custom", { domain: input.value });
    input.value = "";
    render();
  } catch (err) {
    toast(err.message);
  }
});

$("#reset").addEventListener("click", async () => {
  try {
    state = await api("/api/reset");
    render();
  } catch (err) {
    toast(err.message);
  }
});

$("#system-check").addEventListener("click", async () => {
  const btn = $("#system-check");
  const list = $("#system-list");
  const note = $("#system-note");
  btn.disabled = true;
  btn.textContent = "Checking…";
  list.textContent = "";
  note.textContent = "";
  try {
    const { system } = await api("/api/system");
    renderSystem(system, note);
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Check this computer";
  }
});

function renderSystem(found, note) {
  const list = $("#system-list");
  list.textContent = "";
  if (found.length === 0) {
    note.textContent = "No school trackers found on this computer. Keeping protection ON still cuts their internet if anything shows up.";
    return;
  }
  note.textContent =
    found.length + " thing(s) found. Protection ON cuts their internet; uninstalling apps may need an admin.";
  for (const f of found) {
    const li = el("li");
    li.appendChild(el("span", null, f.name + " — " + f.source));
    li.appendChild(el("span", null, adviceFor(f)));
    list.appendChild(li);
  }
}

function adviceFor(f) {
  if (f.source === "process") return "Running right now — protection ON cuts its internet.";
  if (f.source === "application")
    return "Installed app — removing it may need an admin; blocking its domains still works.";
  return "Browser extension — disable it in the StopSpyingOnMe extension, or its internet stays cut here.";
}

document.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() !== "t") return;
  const tag = (e.target.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || e.metaKey || e.ctrlKey || e.altKey) return;
  (async () => {
    try {
      state = await api("/api/toggle");
      render();
    } catch (err) {
      toast(err.message);
    }
  })();
});

refresh();
setInterval(refresh, 1500);