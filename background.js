// Obex — Tab Lock
// Service worker: owns session state, enforces the block, runs the timer.

const STORAGE_KEY = "obexSession";
const ALARM_END = "obex-end";
const ALARM_TICK = "obex-tick";
const NOTIFY_COOLDOWN_MS = 4000;

let lastNotifyAt = 0;

// ---------- storage helpers ----------

async function getSession() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY] || null;
}

async function setSession(session) {
  await chrome.storage.local.set({ [STORAGE_KEY]: session });
}

async function clearSession() {
  await chrome.storage.local.remove(STORAGE_KEY);
}

// ---------- badge ----------

function formatRemaining(ms) {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m >= 1) return `${m}m`;
  return `${s}s`;
}

async function refreshBadge() {
  const session = await getSession();
  if (!session || !session.active) {
    chrome.action.setBadgeText({ text: "" });
    return;
  }
  const remaining = session.endTime - Date.now();
  if (remaining <= 0) {
    chrome.action.setBadgeText({ text: "" });
    return;
  }
  chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
  chrome.action.setBadgeText({ text: formatRemaining(remaining) });
}

// ---------- session lifecycle ----------

async function startSession({ tabIds, durationMin }) {
  const allowed = [];
  for (const id of tabIds) {
    try {
      const tab = await chrome.tabs.get(id);
      allowed.push({ tabId: tab.id, windowId: tab.windowId, title: tab.title, url: tab.url });
    } catch (e) {
      // tab vanished between selection and start; skip it
    }
  }

  const now = Date.now();
  const endTime = now + durationMin * 60 * 1000;

  const session = {
    active: true,
    startedAt: now,
    endTime,
    durationMin,
    allowed,
  };
  await setSession(session);

  await chrome.alarms.clear(ALARM_END);
  await chrome.alarms.clear(ALARM_TICK);
  chrome.alarms.create(ALARM_END, { when: endTime });
  chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });

  await refreshBadge();
  return session;
}

async function endSession(reason) {
  const session = await getSession();
  await clearSession();
  await chrome.alarms.clear(ALARM_END);
  await chrome.alarms.clear(ALARM_TICK);
  chrome.action.setBadgeText({ text: "" });

  if (session && session.active) {
    const title = reason === "timer" ? "Obex — Session complete" : "Obex — Session ended";
    const message =
      reason === "timer"
        ? "Focus session finished. Tabs are unlocked."
        : reason === "restart"
        ? "Browser restarted, so the session was cleared."
        : "You ended the session early.";
    safeNotify(title, message);
  }
}

function safeNotify(title, message) {
  try {
    chrome.notifications.create("", {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title,
      message,
      priority: 1,
    });
  } catch (e) {
    // notifications permission could be missing in some environments; ignore
  }
}

function notifyBlocked(remainingMs) {
  const now = Date.now();
  if (now - lastNotifyAt < NOTIFY_COOLDOWN_MS) return;
  lastNotifyAt = now;
  safeNotify("Obex — Tab locked", `New tabs are blocked. ${formatRemaining(remainingMs)} left in this session.`);
}

// ---------- enforcement ----------

async function isWithinActiveSession() {
  const session = await getSession();
  if (!session || !session.active) return null;
  if (session.endTime <= Date.now()) {
    // timer already elapsed but alarm hasn't fired yet; end it now
    await endSession("timer");
    return null;
  }
  return session;
}

chrome.tabs.onCreated.addListener(async (tab) => {
  const session = await isWithinActiveSession();
  if (!session) return;

  const allowedIds = new Set(session.allowed.map((t) => t.tabId));
  if (allowedIds.has(tab.id)) return; // shouldn't normally happen for a *new* tab, but just in case

  try {
    await chrome.tabs.remove(tab.id);
  } catch (e) {
    // tab may already be gone
  }
  notifyBlocked(session.endTime - Date.now());
});

// Safety net for windows that open with tabs already populated (e.g. "reopen closed window"),
// since onCreated above handles the common single-new-tab case.
chrome.windows.onCreated.addListener(async (win) => {
  const session = await isWithinActiveSession();
  if (!session) return;

  const allowedIds = new Set(session.allowed.map((t) => t.tabId));
  try {
    const tabs = await chrome.tabs.query({ windowId: win.id });
    for (const tab of tabs) {
      if (!allowedIds.has(tab.id)) {
        await chrome.tabs.remove(tab.id).catch(() => {});
      }
    }
  } catch (e) {
    // window may already be gone
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_END) {
    await endSession("timer");
  } else if (alarm.name === ALARM_TICK) {
    await refreshBadge();
  }
});

// Tab IDs don't survive a browser restart, so a session can't be safely enforced after one.
chrome.runtime.onStartup.addListener(async () => {
  const session = await getSession();
  if (session && session.active) {
    await endSession("restart");
  }
});

// ---------- messaging with the popup ----------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case "GET_TABS": {
        const tabs = await chrome.tabs.query({});
        sendResponse(
          tabs
            .filter((t) => !t.url?.startsWith("chrome://extensions"))
            .map((t) => ({
              id: t.id,
              windowId: t.windowId,
              title: t.title,
              url: t.url,
              favIconUrl: t.favIconUrl,
              pinned: t.pinned,
              active: t.active,
            }))
        );
        break;
      }
      case "GET_STATE": {
        const session = await getSession();
        if (session && session.endTime <= Date.now()) {
          await endSession("timer");
          sendResponse(null);
        } else {
          sendResponse(session);
        }
        break;
      }
      case "START_SESSION": {
        const session = await startSession(msg.payload);
        sendResponse(session);
        break;
      }
      case "END_SESSION": {
        await endSession("manual");
        sendResponse({ ok: true });
        break;
      }
      default:
        sendResponse(null);
    }
  })();
  return true; // keep the message channel open for the async response
});

refreshBadge();
