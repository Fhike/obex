# Obex — Tab Lock

A strict focus extension for Chrome, Edge, or Brave. Pick 1–4 tabs you need, set a timer,
and every new tab or window gets closed the instant it opens — until time runs out.

## Install (unpacked — this isn't on the Web Store)

1. Download and unzip `obex.zip` somewhere permanent (don't delete the folder afterward —
   Chrome loads the extension directly from it).
2. Go to `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the unzipped `obex` folder.
5. Pin the Obex icon to your toolbar for quick access (click the puzzle-piece icon → pin).

## How it works

1. Click the Obex icon. You'll see every tab currently open across your windows.
2. Check the ones you need for this work session — up to 4.
3. Pick a duration (preset or custom minutes) and hit **Lock in & start**.
4. From then on:
   - Opening any new tab (`Ctrl/Cmd+T`, middle-click a link, "reopen closed tab", etc.)
     gets it closed within a fraction of a second.
   - Opening a new window gets it closed the same way.
   - Your selected tabs stay completely normal — switch between them freely.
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
- **A different browser profile, a different browser entirely, or incognito mode** (unless
  you explicitly allow the extension to run there) will bypass it completely.
- **Restarting the browser ends the session.** Tab IDs aren't stable across a restart, so
  rather than enforce a broken lock against tabs that no longer exist, Obex clears the
  session and tells you it did.
- It blocks *new* tabs/windows. It does not stop you from navigating an already-open
  allowed tab to a different site.

## Files

- `manifest.json` — extension config (Manifest V3)
- `background.js` — service worker: session state, timer, the actual blocking logic
- `popup.html` / `popup.css` / `popup.js` — the popup UI
- `icons/` — toolbar/store icons
