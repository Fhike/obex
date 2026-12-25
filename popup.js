const MAX_TABS = 4;

function sendMsg(type, payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, payload }, (res) => resolve(res));
  });
}

function faviconStyle(url) {
  if (!url) return "";
  return `background-image: url('${url}')`;
}

function hostOf(url) {
  try {
    return new URL(url).host || url;
  } catch (e) {
    return url || "";
  }
}

// ---------- setup view ----------

let selectedTabIds = new Set();
let chosenDuration = null;

async function renderSetupView() {
  const tabs = await sendMsg("GET_TABS");
  const list = document.getElementById("tab-list");
  list.innerHTML = "";

  // current tab first, then rest in window/index order
  for (const tab of tabs) {
    const row = document.createElement("label");
    row.className = "tab-row";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = String(tab.id);
    checkbox.addEventListener("change", () => onTabToggle(tab.id, checkbox));

    const favicon = document.createElement("span");
    favicon.className = "tab-favicon";
    favicon.style = faviconStyle(tab.favIconUrl);

    const meta = document.createElement("span");
    meta.className = "tab-meta";
    const title = document.createElement("div");
    title.className = "tab-title";
    title.textContent = tab.title || tab.url || "Untitled tab";
    const url = document.createElement("div");
    url.className = "tab-url";
    url.textContent = hostOf(tab.url);
    meta.appendChild(title);
    meta.appendChild(url);

    row.appendChild(checkbox);
    row.appendChild(favicon);
    row.appendChild(meta);

    if (tab.pinned) {
      const pin = document.createElement("span");
      pin.className = "pin-badge";
      pin.textContent = "📌";
      row.appendChild(pin);
    }

    list.appendChild(row);
  }

  updateSelectionCount();
}

function onTabToggle(tabId, checkboxEl) {
  if (checkboxEl.checked) {
    if (selectedTabIds.size >= MAX_TABS) {
      checkboxEl.checked = false;
      flashError(`You can only lock in up to ${MAX_TABS} tabs.`);
      return;
    }
    selectedTabIds.add(tabId);
  } else {
    selectedTabIds.delete(tabId);
  }
  updateSelectionCount();
  updateStartButtonState();
  enforceRowLimits();
}

function enforceRowLimits() {
  const atMax = selectedTabIds.size >= MAX_TABS;
  document.querySelectorAll("#tab-list .tab-row").forEach((row) => {
    const cb = row.querySelector("input[type=checkbox]");
    const id = Number(cb.value);
    if (!cb.checked) {
      cb.disabled = atMax;
      row.classList.toggle("disabled", atMax);
    }
  });
}

function updateSelectionCount() {
  document.getElementById("selection-count").textContent =
    `${selectedTabIds.size} selected (max ${MAX_TABS})`;
}

function flashError(message) {
  const el = document.getElementById("setup-error");
  el.textContent = message;
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 2500);
}

function updateStartButtonState() {
  const btn = document.getElementById("start-btn");
  btn.disabled = !(selectedTabIds.size >= 1 && chosenDuration && chosenDuration > 0);
}

function setupDurationControls() {
  const chips = document.querySelectorAll("#duration-chips .chip");
  chips.forEach((chip) => {
    chip.addEventListener("click", () => {
      chips.forEach((c) => c.classList.remove("selected"));
      chip.classList.add("selected");
      chosenDuration = Number(chip.dataset.min);
      document.getElementById("custom-min").value = "";
      updateStartButtonState();
    });
  });

  const customInput = document.getElementById("custom-min");
  customInput.addEventListener("input", () => {
    chips.forEach((c) => c.classList.remove("selected"));
    const v = Number(customInput.value);
    chosenDuration = v > 0 ? v : null;
    updateStartButtonState();
  });
}

async function onStartClick() {
  const btn = document.getElementById("start-btn");
  btn.disabled = true;
  const session = await sendMsg("START_SESSION", {
    tabIds: Array.from(selectedTabIds),
    durationMin: chosenDuration,
  });
  if (session) {
    showActiveView(session);
  } else {
    btn.disabled = false;
    flashError("Could not start the session. Try again.");
  }
}

// ---------- active view ----------

let tickInterval = null;

function formatClock(ms) {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function showActiveView(session) {
  document.getElementById("setup-view").classList.add("hidden");
  document.getElementById("active-view").classList.remove("hidden");
  document.getElementById("subtitle").textContent = "Locked";

  const list = document.getElementById("allowed-list");
  list.innerHTML = "";
  for (const t of session.allowed) {
    const li = document.createElement("li");
    li.textContent = t.title || hostOf(t.url);
    list.appendChild(li);
  }

  const timerEl = document.getElementById("timer-text");
  const tick = () => {
    const remaining = session.endTime - Date.now();
    if (remaining <= 0) {
      clearInterval(tickInterval);
      renderApp();
      return;
    }
    timerEl.textContent = formatClock(remaining);
  };
  tick();
  clearInterval(tickInterval);
  tickInterval = setInterval(tick, 1000);
}

function showSetupView() {
  document.getElementById("active-view").classList.add("hidden");
  document.getElementById("setup-view").classList.remove("hidden");
  document.getElementById("subtitle").textContent = "Tab Lock";
  clearInterval(tickInterval);
  selectedTabIds = new Set();
  chosenDuration = null;
  document.getElementById("start-btn").disabled = true;
  document.querySelectorAll("#duration-chips .chip").forEach((c) => c.classList.remove("selected"));
  document.getElementById("custom-min").value = "";
  renderSetupView();
}

// hold-to-end button: press and hold ~1.4s to confirm
function setupHoldToEnd() {
  const btn = document.getElementById("end-btn");
  const fill = btn.querySelector(".hold-fill");
  const HOLD_MS = 1400;
  let holdTimer = null;
  let startTs = null;

  const step = () => {
    const elapsed = Date.now() - startTs;
    const pct = Math.min(100, (elapsed / HOLD_MS) * 100);
    fill.style.width = pct + "%";
    if (pct >= 100) {
      btn.classList.remove("danger-ready");
      endSessionNow();
    } else {
      holdTimer = requestAnimationFrame(step);
    }
  };

  const start = () => {
    startTs = Date.now();
    btn.classList.add("danger-ready");
    holdTimer = requestAnimationFrame(step);
  };
  const cancel = () => {
    cancelAnimationFrame(holdTimer);
    fill.style.width = "0%";
    btn.classList.remove("danger-ready");
  };

  btn.addEventListener("mousedown", start);
  btn.addEventListener("touchstart", start);
  ["mouseup", "mouseleave", "touchend", "touchcancel"].forEach((ev) =>
    btn.addEventListener(ev, cancel)
  );
}

async function endSessionNow() {
  await sendMsg("END_SESSION");
  showSetupView();
}

// ---------- boot ----------

async function renderApp() {
  const session = await sendMsg("GET_STATE");
  if (session && session.active) {
    document.getElementById("setup-view").classList.add("hidden");
    document.getElementById("active-view").classList.remove("hidden");
    showActiveView(session);
  } else {
    document.getElementById("active-view").classList.add("hidden");
    document.getElementById("setup-view").classList.remove("hidden");
    showSetupView();
  }
}

document.addEventListener("DOMContentLoaded", () => {
  setupDurationControls();
  setupHoldToEnd();
  document.getElementById("start-btn").addEventListener("click", onStartClick);
  renderApp();
});
