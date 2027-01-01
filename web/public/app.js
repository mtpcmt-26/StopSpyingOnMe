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