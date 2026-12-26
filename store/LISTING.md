# Store submission kit

Copy each field into the matching box. Upload `dist/obex-1.1.0.zip` to both stores.

## Both stores

**Name and short description** come from `manifest.json`.

**Privacy policy URL:** https://fhike.github.io/obex/privacy.html

The page's source is `docs/privacy.html`. After editing and committing it, publish with
`git subtree push --prefix docs origin gh-pages`.

**Website / homepage:** https://github.com/Fhike/obex

**Support URL:** https://github.com/Fhike/obex/issues

**Language:** English

### Description

```
Obex locks your browser to the tabs you need, for as long as you choose.

Pick 1 to 4 open tabs, set a timer and lock in. Until time runs out, everything else is off limits.

WHILE YOU'RE LOCKED IN
• New tabs and windows close as soon as they open.
• Tabs you didn't pick stay open, but clicking one takes you back to a tab you did pick. Nothing in them is lost.
• Links that would have opened a new tab, including ones from other apps, are saved so you can open them afterwards.
• Pop-up windows opened by your picked tabs, such as sign-in windows, still work.
• The toolbar icon counts down the time left.

IT HOLDS UP
• Restarting the browser doesn't end the session. Obex locks back onto the same pages with the same end time.
• Closing all your picked tabs doesn't end it either. The last one comes back.
• Need out early? Press and hold a button in the popup. It's easy when you mean it, and hard to do on impulse.

GOOD TO KNOW
• To cover private windows, turn on "Allow in Incognito" (InPrivate in Edge) in the extension's details. Only you can switch this on.
• Obex can't control other browsers or profiles, and you can always remove it. It's a tool for keeping your own promises, not a parental control.

PRIVATE BY DESIGN
No account, ads or tracking. The tab addresses Obex needs are stored only on your device, and the developer never receives them.
```

### Single purpose

```
Obex helps users focus by locking the browser to 1–4 tabs they choose until a timer they set runs out.
```

### Permission justifications

**tabs**
```
Obex lists the user's open tabs (title, address, icon) in its popup so they can pick which ones to keep. During a session it detects and closes new tabs, switches back from tabs that weren't picked, and uses tab addresses to reopen the picked tabs after a browser restart and to save blocked links for later.
```

**storage**
```
Stores the current session (picked tabs and end time) so it survives a browser restart, and the list of links blocked during a session so the user can open them afterwards. Everything stays on the user's device.
```

**alarms**
```
Ends the session when the user's timer runs out and updates the time left on the toolbar icon, even when the extension's service worker is asleep.
```

**notifications**
```
Tells the user when a tab was blocked, when a session resumes after a restart, and when the session ends.
```

### Remote code

No, I am not using remote code.

### Data usage

Tick **Web history** only. Obex stores addresses of picked tabs and blocked links on the
device, and Google requires local-only storage to be disclosed too.

Then read the certification statements and tick them if you agree. As built, Obex doesn't sell
or transfer data, use it for anything unrelated to the tab lock, or use it for lending or
credit decisions.

## Chrome Web Store

- **Category:** Workflow & Planning
- **Store icon:** `icons/icon128.png`
- **Screenshots:** the three `images/screenshot-*.png` files, in order
- **Small promo tile:** `images/promo-small-440x280.png`
- **Marquee promo tile:** `images/promo-large-1400x560.png`

## Microsoft Edge Add-ons

- **Category:** Productivity
- **Extension logo:** `images/logo-300.png`
- **Small / large promotional tile:** same two `images/promo-*.png` files
- **Screenshots:** same three files
- **Search terms:** focus, tab lock, distraction blocker, pomodoro, study timer, productivity

### Notes for certification

```
No account or sign-in is needed.
1. Open three or more tabs, then click the Obex icon.
2. Tick one or two tabs, enter 2 in "Custom minutes" and click "Lock in & start".
3. Open a new tab: it closes. Click a tab you didn't tick: you're returned to a ticked one.
4. To end early, open the popup and press and hold "Hold to end early" for about 1.5 seconds. Otherwise the lock lifts after 2 minutes.
5. Links blocked in step 3 appear in the popup under "Saved while locked" (blank new tabs aren't saved).
```
