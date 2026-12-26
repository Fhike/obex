# Obex — Tab Lock

A strict focus extension for Chrome, Edge, or Brave. Pick 1–4 tabs you need, set a timer,
and everything else is locked until time runs out: new tabs and windows close the instant
they open, and tabs you didn't pick stay open but out of reach.

## Install (unpacked — this isn't on the Web Store)

1. Clone this repo, or download it as a ZIP and unzip it, somewhere permanent (don't delete
   the folder afterward — Chrome loads the extension directly from it).
2. Go to `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `obex` folder.
5. Pin the Obex icon to your toolbar for quick access (click the puzzle-piece icon → pin).
6. Turn on **Allow in Incognito** (**Allow in InPrivate** in Edge) under the extension's
   **Details**. Only you can switch this on, and until you do, incognito windows are a way
   around the lock. The popup reminds you while it's off.

## How it works

1. Click the Obex icon. You'll see every tab currently open across your windows.
2. Check the ones you need for this work session — up to 4.
3. Pick a duration (preset, or 1–600 custom minutes) and hit **Lock in & start**.
4. From then on:
   - Opening any new tab (`Ctrl/Cmd+T`, middle-click a link, "reopen closed tab", etc.)
     gets it closed within a fraction of a second.
   - Opening a new window gets it closed the same way.
   - Your selected tabs stay completely normal — switch between them freely.
   - Clicking any other open tab sends you straight back to a selected one. A window with no
     selected tabs is minimized. Nothing in them is closed.
   - Links that get blocked, including ones clicked in other apps, are saved. They're listed
     in the popup after the session.
   - Pop-up windows opened by a selected tab (e.g. "Sign in with Google") are allowed.
     Sign-in pages that open as a regular new tab are still closed.
   - Closing a selected tab gives it up, except the last one: that one comes back.
   - A countdown shows on the extension's badge icon.
5. When the timer ends, the lock lifts automatically and a notification lets you know.
6. If you want to stop early, open the popup and **press and hold** "Hold to end early"
   for about 1.5 seconds. That small bit of friction is intentional — it's there so an
   impulsive click doesn't undo the whole point of the session.

## Honest limitations

This is a self-motivation tool, not a parental-control or enterprise lock:

- **You can always disable or remove the extension yourself** via `chrome://extensions`.
  There's no way for a regular extension to prevent that — if you really want a block you
  truly cannot override, you'd need an OS-level or router-level tool instead.
- **A different browser, a different browser profile, or a guest window** bypasses it
  completely. An extension can't see outside the browser profile it's installed in.
- **Incognito** is only covered once you allow it (see Install).
- **Restarting the browser doesn't end the session.** When it reopens, Obex locks back onto
  the same pages, reopening them if needed, with the original end time. Time spent closed
  counts. The exception is a session with only incognito tabs, which are never written to
  disk and so can't be brought back.
- It does not stop you from navigating a selected tab to a different site.

## Privacy

Everything stays on your device. See the [privacy policy](https://fhike.github.io/obex/privacy.html).

## Files

- `manifest.json` — extension config (Manifest V3)
- `background.js` — service worker: session state, timer, the actual blocking logic
- `popup.html` / `popup.css` / `popup.js` — the popup UI
- `icons/` — toolbar/store icons
