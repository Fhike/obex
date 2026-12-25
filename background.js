// Obex — Tab Lock
// Service worker: owns session state, enforces the block, runs the timer.

const STORAGE_KEY = "obexSession";
const SAVED_KEY = "obexSavedLinks";
const MAX_SAVED_LINKS = 100;
const ALARM_END = "obex-end";
const ALARM_TICK = "obex-tick";
const NOTIFY_COOLDOWN_MS = 4000;
const MAX_TABS = 4;
const MAX_DURATION_MIN = 600;

let lastNotifyAt = 0;

// Browser events arrive in bursts. Everything that reads or changes the session runs
// through this queue, one at a time, so two events never act on the same stale state.
function makeQueue() {
  let tail = Promise.resolve();
  return (task) => {
    const result = tail.then(task);
    tail = result.catch((e) => console.error("Obex:", e));
    return result;
  };
}
const enqueue = makeQueue();
const enqueueSave = makeQueue(); // saved links, kept apart so they never delay blocking

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- storage helpers ----------

// The live session is in storage.session, which the browser empties on restart (as does
// reloading the extension). A copy in storage.local survives that, so a session found only
// there was interrupted and gets resumed. Incognito tabs are never written to disk.

// In-memory copy, so blocking a tab doesn't wait on storage. Undefined until first read:
// the browser stops this worker when idle, and storage.session is what survives that.
let cachedSession;

async function getSession() {
  if (cachedSession === undefined) {
    const data = await chrome.storage.session.get(STORAGE_KEY);
    cachedSession = data[STORAGE_KEY] || null;
  }
  return cachedSession;
}

async function setSession(session) {
  cachedSession = session;
  const onDisk = { ...session, allowed: session.allowed.filter((t) => !t.incognito) };
  await chrome.storage.session.set({ [STORAGE_KEY]: session });
  await chrome.storage.local.set({ [STORAGE_KEY]: onDisk });
}

async function clearSession() {
  cachedSession = null;
  await chrome.storage.session.remove(STORAGE_KEY);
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

let badgeTimer = null;

async function refreshBadge() {
  clearTimeout(badgeTimer);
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
  // Alarms are too coarse for the last minute, so count it down second by second.
  if (remaining <= 61 * 1000) badgeTimer = setTimeout(() => enqueue(refreshBadge), 1000);
}

// ---------- session lifecycle ----------

function describeTab(tab) {
  const url = tab.url || tab.pendingUrl;
  return { tabId: tab.id, title: tab.title || url || "New tab", url, incognito: tab.incognito };
}

// Returns null if the session can't start (bad duration, or every picked tab is gone).
async function startSession({ tabIds, durationMin }) {
  if (!Number.isInteger(durationMin) || durationMin < 1 || durationMin > MAX_DURATION_MIN) return null;

  const allowed = [];
  for (const id of tabIds.slice(0, MAX_TABS)) {
    try {
      allowed.push(describeTab(await chrome.tabs.get(id)));
    } catch (e) {
      // tab vanished between selection and start; skip it
    }
  }
  if (allowed.length === 0) return null;

  const openTabs = await chrome.tabs.query({});

  const now = Date.now();
  const endTime = now + durationMin * 60 * 1000;

  const session = {
    active: true,
    startedAt: now,
    endTime,
    durationMin,
    allowed,
    knownIds: openTabs.map((t) => t.id), // every tab open since the start: locked, never closed
    popupIds: [], // pop-ups opened by allowed tabs, e.g. sign-in windows
  };
  await setSession(session);
  await activateLock(session);
  return session;
}

async function activateLock(session) {
  await chrome.alarms.clear(ALARM_END);
  await chrome.alarms.clear(ALARM_TICK);
  chrome.alarms.create(ALARM_END, { when: session.endTime });
  chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
  await refreshBadge();

  // Move every window that's showing a locked tab off it.
  for (const tab of await chrome.tabs.query({ active: true })) {
    if (isLocked(session, tab.id)) switchBack(session, tab.id);
  }
}

// Picks an interrupted session back up after a browser restart, crash or extension reload.
// Runs first in the queue, so tabs the browser is restoring wait here instead of being closed.
async function resumeInterruptedSession() {
  if (await getSession()) return;
  const session = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY];
  if (!session) return;
  if (!session.active || !session.allowed?.length) {
    await clearSession();
    // Only incognito tabs were picked, and those are never saved, so there's nothing to resume.
    if (session.active) safeNotify("Obex — Session ended", "Incognito tabs can't be brought back after a restart.");
    return;
  }
  if (session.endTime <= Date.now()) {
    await clearSession();
    safeNotify("Obex — Session complete", "Your focus session finished while the browser was closed.");
    return;
  }

  const openTabs = await waitForRestoredTabs(session.allowed);
  const unclaimed = new Set(openTabs);
  for (const entry of session.allowed) {
    const match = findTab(unclaimed, entry);
    unclaimed.delete(match);
    entry.tabId = match ? match.id : null;
  }
  session.knownIds = openTabs.map((t) => t.id);
  session.popupIds = [];
  await reopenAllowed(session);
  if (!openAllowed(session).length) return clearSession();

  await setSession(session);
  await activateLock(session);
  safeNotify("Obex — Session resumed", `Still locked in. ${formatRemaining(session.endTime - Date.now())} left.`);
}

// Same ID and page if the browser kept running, otherwise the same page.
function findTab(tabs, entry) {
  const samePage = [...tabs].filter((t) => (t.url || t.pendingUrl) === entry.url);
  return samePage.find((t) => t.id === entry.tabId) || samePage[0];
}

// Restored tabs trickle in after startup. Wait until all allowed ones are back, or until no
// new tab has appeared for 1.5s (5s at most).
async function waitForRestoredTabs(allowed) {
  let tabs = [];
  let lastChange = Date.now();
  const deadline = Date.now() + 5000;
  for (;;) {
    const now = await chrome.tabs.query({});
    if (now.length !== tabs.length) lastChange = Date.now();
    tabs = now;
    if (allowed.every((entry) => findTab(tabs, entry))) return tabs;
    if (Date.now() - lastChange > 1500 || Date.now() > deadline) return tabs;
    await sleep(250);
  }
}

async function endSession(reason) {
  const session = await getSession();
  await clearSession();
  await chrome.alarms.clear(ALARM_END);
  await chrome.alarms.clear(ALARM_TICK);
  await refreshBadge();

  if (session && session.active) {
    const title = reason === "timer" ? "Obex — Session complete" : "Obex — Session ended";
    const message =
      reason === "timer" ? "Focus session finished. Tabs are unlocked." : "You ended the session early.";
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

function notifyBlocked(message, session) {
  const now = Date.now();
  if (now - lastNotifyAt < NOTIFY_COOLDOWN_MS) return;
  lastNotifyAt = now;
  safeNotify("Obex — Tab locked", `${message} ${formatRemaining(session.endTime - Date.now())} left in this session.`);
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

function openAllowed(session) {
  return session.allowed.filter((t) => session.knownIds.includes(t.tabId));
}

// A tab that was already open but wasn't picked.
function isLocked(session, tabId) {
  return session.knownIds.includes(tabId) && !session.allowed.some((t) => t.tabId === tabId);
}

// Opens any allowed tab that's been closed, in the given window where possible.
async function reopenAllowed(session, windowId) {
  for (const entry of session.allowed) {
    if (session.knownIds.includes(entry.tabId)) continue;
    try {
      const incognito = !!entry.incognito;
      const win = windowId && (await chrome.windows.get(windowId).catch(() => null));
      const windows = win ? [win] : await chrome.windows.getAll();
      const target = windows.find((w) => w.type === "normal" && w.incognito === incognito);
      const tab = target
        ? await chrome.tabs.create({ windowId: target.id, url: entry.url })
        : (await chrome.windows.create({ url: entry.url, incognito })).tabs[0];
      entry.tabId = tab.id;
      session.knownIds.push(tab.id);
    } catch (e) {
      // page can't be opened by an extension; carry on with the others
    }
  }
}

// Leaves a locked tab for an allowed one. The locked tab stays open, just out of reach.
async function switchBack(session, lockedId) {
  // The browser refuses to switch tabs while the mouse button is still down on one, so retry.
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const locked = await chrome.tabs.get(lockedId);
      if (!locked.active || cachedSession !== session) return;

      const found = await Promise.all(openAllowed(session).map((t) => chrome.tabs.get(t.tabId).catch(() => null)));
      const allowed = found.filter(Boolean);
      const sameWindow = allowed.filter((t) => t.windowId === locked.windowId);
      const choices = sameWindow.length ? sameWindow : allowed;
      const target = choices.find((t) => t.id === session.lastTabId) || choices[0];
      if (!target) return;

      if (!sameWindow.length) {
        // Nothing allowed in this window to switch to, so put the whole window away.
        await chrome.windows.update(locked.windowId, { state: "minimized" });
        await chrome.windows.update(target.windowId, { focused: true });
      }
      if (!target.active) await chrome.tabs.update(target.id, { active: true });
      return;
    } catch (e) {
      await sleep(100);
    }
  }
}

async function enforceActiveTab(tabId, windowId) {
  const session = await isWithinActiveSession();
  if (!session) return;
  if (!isLocked(session, tabId)) {
    if (session.knownIds.includes(tabId)) session.lastTabId = tabId;
    return;
  }
  if (!openAllowed(session).length) {
    await reopenAllowed(session, windowId);
    if (!openAllowed(session).length) session.allowed = [describeTab(await chrome.tabs.get(tabId))];
    await setSession(session);
  }
  switchBack(session, tabId);
  notifyBlocked("You didn't pick that tab.", session);
}

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  enqueue(() => enforceActiveTab(tabId, windowId));
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  const [tab] = await chrome.tabs.query({ active: true, windowId }).catch(() => []);
  if (tab) enqueue(() => enforceActiveTab(tab.id, windowId));
});

// Must stay fast: browser calls can take seconds on a busy machine, and later events wait in
// the queue. So the usual case decides from the in-memory session and doesn't wait for the
// close to finish.
async function enforceTab(tab) {
  const session = await isWithinActiveSession();
  if (!session) return;
  if (session.knownIds.includes(tab.id) || session.popupIds.includes(tab.id)) return;

  const opener = tab.openerTabId;
  const trustedOpener = session.allowed.some((t) => t.tabId === opener) || session.popupIds.includes(opener);
  const noneOpen = openAllowed(session).length === 0;

  if (trustedOpener || noneOpen) {
    const win = await chrome.windows.get(tab.windowId).catch(() => null);
    if (trustedOpener && win?.type === "popup") {
      session.popupIds.push(tab.id);
      await setSession(session);
      return;
    }
    // Every allowed tab has been closed. Bring them back rather than leave the user with a
    // browser that closes everything; if they can't be reopened, keep this tab instead.
    if (noneOpen && win?.type === "normal") {
      await reopenAllowed(session, win.id);
      const reopened = openAllowed(session).length > 0;
      if (!reopened) {
        session.allowed = [describeTab(tab)];
        session.knownIds.push(tab.id);
      }
      await setSession(session);
      if (!reopened) return;
    }
  }

  chrome.tabs.remove(tab.id).catch(() => {}); // tab may already be gone
  const saved = saveLink(tab);
  notifyBlocked(saved ? "Link saved for later in Obex." : "New tabs are blocked.", session);
}

// Keeps the address of a blocked link, e.g. one clicked in another app, so it isn't lost.
function saveLink(tab) {
  const url = tab.pendingUrl || tab.url || "";
  if (tab.incognito || !/^https?:/.test(url)) return false;
  enqueueSave(async () => {
    const links = (await chrome.storage.local.get(SAVED_KEY))[SAVED_KEY] || [];
    if (links.includes(url)) return;
    await chrome.storage.local.set({ [SAVED_KEY]: [...links, url].slice(-MAX_SAVED_LINKS) });
  });
  return true;
}

chrome.tabs.onCreated.addListener((tab) => {
  enqueue(() => enforceTab(tab));
});

chrome.tabs.onRemoved.addListener((tabId, { isWindowClosing }) => {
  enqueue(async () => {
    const session = await getSession();
    if (!session?.knownIds.includes(tabId)) return;
    session.knownIds = session.knownIds.filter((id) => id !== tabId);
    // Closing one allowed tab on purpose gives it up. Closing a window doesn't, because
    // that's also what quitting the browser looks like. The last one is always kept.
    if (!isWindowClosing && openAllowed(session).length) {
      session.allowed = session.allowed.filter((t) => t.tabId !== tabId);
    }
    await setSession(session);
  });
});

// Follow allowed tabs as they navigate, so a restart brings back the current page.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!change.url && !change.title) return;
  enqueue(async () => {
    const session = await getSession();
    const entry = session?.allowed.find((t) => t.tabId === tabId);
    if (!entry) return;
    entry.title = tab.title || entry.title;
    if (!change.url) return; // titles can change constantly; not worth a write
    entry.url = change.url;
    await setSession(session);
  });
});

// The browser can swap a tab's ID (e.g. prerendering); follow it so the tab stays recognised.
chrome.tabs.onReplaced.addListener((newId, oldId) => {
  enqueue(async () => {
    const session = await getSession();
    if (!session) return;
    const swap = (id) => (id === oldId ? newId : id);
    session.knownIds = session.knownIds.map(swap);
    session.popupIds = session.popupIds.map(swap);
    session.allowed = session.allowed.map((t) => ({ ...t, tabId: swap(t.tabId) }));
    await setSession(session);
  });
});

// Safety net for windows that open with tabs already populated (e.g. "reopen closed window"),
// since onCreated above handles the common single-new-tab case.
// The query stays outside the queue so a slow one can't hold up other events.
chrome.windows.onCreated.addListener(async (win) => {
  const tabs = await chrome.tabs.query({ windowId: win.id }).catch(() => []);
  for (const tab of tabs) enqueue(() => enforceTab(tab));
});

chrome.alarms.onAlarm.addListener((alarm) => {
  enqueue(async () => {
    if (alarm.name === ALARM_END) await endSession("timer");
    else if (alarm.name === ALARM_TICK) await refreshBadge();
  });
});

// Nothing to do here: listening is what makes the browser start this worker at launch, and
// starting it runs resumeInterruptedSession below.
chrome.runtime.onStartup.addListener(() => {});
chrome.runtime.onInstalled.addListener(() => {});

// ---------- messaging with the popup ----------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Listing tabs doesn't touch the session, so it needn't wait in the queue.
  const run = msg.type === "GET_TABS" ? (task) => task() : enqueue;
  run(async () => {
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
  }).catch(() => sendResponse(null));
  return true; // keep the message channel open for the async response
});

enqueue(resumeInterruptedSession);
enqueue(refreshBadge);
