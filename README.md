<p align="center"><img src="assets/logo.png" width="112" height="112" alt="BetterTab logo"></p>

<h1 align="center">BetterTab</h1>

<p align="center"><b>A new tab that feels like a quiet place, not another to-do list.</b></p>

<p align="center">
  <a href="https://github.com/rahul-codes-insta/better-tab/releases/latest"><img src="https://img.shields.io/github/v/release/rahul-codes-insta/better-tab?label=release&color=7a86ff" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white" alt="Chrome Manifest V3">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/PRs-welcome-ff7aa8" alt="Pull requests welcome">
</p>

<p align="center"><img src="assets/screenshot.jpg" width="820" alt="BetterTab: a large clock sitting behind rolling hills at dusk, with a search bar and a small dock of apps below"></p>

<p align="center">
  <a href="https://github.com/rahul-codes-insta/better-tab/releases/latest/download/BetterTab.zip"><img src="https://img.shields.io/badge/Download-BetterTab-7a86ff?style=for-the-badge&logo=googlechrome&logoColor=white" height="44" alt="Download BetterTab"></a>
</p>

<p align="center"><b>Set up in about a minute:</b></p>

<p align="center">
  1. Unzip the download and keep the <code>BetterTab</code> folder somewhere it can stay<br>
  2. Open <code>chrome://extensions</code> and turn on <b>Developer mode</b> (top right)<br>
  3. Click <b>Load unpacked</b> and choose the <code>BetterTab</code> folder<br>
  4. Open a new tab and choose <b>Keep it</b> if Chrome asks
</p>

<p align="center"><sub>Full steps, other browsers and updating: <a href="#install-in-chrome">Install in Chrome</a></sub></p>

---

## Why BetterTab

You open a new tab dozens of times a day. Most of the time it's for a split second, on the way to somewhere else. But that split second sets the mood. A wall of tiles, news headlines and notification counts makes you feel busy before you've even started. A blank white page feels like nothing at all.

BetterTab tries to make that moment feel calm. It's built like the home screen of a good TV: a beautiful picture, a big clock tucked *behind* the landscape so it feels part of the scene, and only the few things you actually reach for, waiting quietly at the bottom. Nothing blinks, nothing asks for your attention, nothing tries to sell you anything.

A few ideas guide every decision:

- **Calm first.** The page should feel like looking out of a window, not at a dashboard. Everything that isn't the picture and the time stays small, soft and out of the way until you need it.
- **Yours, not ours.** Your apps, your wallpapers, your layout. Chill and Work modes let the same browser feel different at 11 pm on a Sunday and 10 am on a Monday.
- **Private by default.** There's no account, no server and no tracking. Your settings, notes and watch history live in your browser and never leave it. Even the 3D wallpaper engine runs entirely on your own computer.
- **Fast and light.** It's plain HTML, CSS and JavaScript with no framework and no build step, so a new tab opens instantly.

## Features

**The home screen**
- A large clock that sits behind hills, trees and mountains, with a date above it
- Four built-in wallpapers (Dusk, Glen, Mist and Mountains), each with its own clock position and fade
- Optional daily wallpaper rotation and muted MP4/WebM video wallpapers (**Settings → Wallpaper**)
- Clock colours picked from your wallpaper, plus Default, Dark and a colour picker of your own
- Clock size, weight, fade and position, wallpaper blur, small clock in the top bar, 12/24-hour time
- Text turns dark automatically on light wallpapers so it stays readable
- Night mode that dims everything for late evenings

**3D Wallpaper Engine**
- Turn any photo into a wallpaper with the clock behind the subject
- Uses an on-device depth model (an optional ~27 MB download); your photo never leaves your computer
- Fine-tune the depth, edge softness and clock height, or paint the cut-out by hand

**Apps and search**
- A dock of your own apps: paste a link and the name and icon are found for you
- Live calendar app icon that updates with today's weekday and day number
- Optional dock auto-fill from Chrome's most-visited sites or bookmarks (**Settings → App bar**)
- Bar or Drawer style, drag to reorder, keyboard navigation
- Optional top bookmarks strip with folder popovers and searchable **All** bookmarks panel (so you can hide Chrome's own bookmarks bar)
- One search box (`Search or press /`) for your apps and the web, with Google, Claude, ChatGPT, Perplexity and more
- Click the page, then press `/` or start typing anywhere to search (Chrome focuses the address bar on a new tab)
- Command palette (`Ctrl+K` / `⌘+K`) to switch modes, open settings, and add widgets

**Modes**
- Chill and Work (and more), each with its own apps, wallpaper and clock
- Optional fully separate setups per mode
- Optional mode auto-switch schedule (weekday/weekend time windows, midnight-crossing rules, respects manual overrides)

**Tabs & saved links**
- Optional **Tabs** panel in the top bar for recently closed tabs/windows and open tabs across windows (**Settings → Tabs & saved**)
- **Saved** widget for saving links for later (paste URLs manually or enable the optional right-click **"Save to BetterTab"** menu)

**Widgets & Focus**
- To-do, Notes, Sticky note, Pomodoro, World clock, Weather, Calendar, Events, App folder, Saved, Countdown, Habits, RSS, Markets, Now playing
- Fresh **Work** mode starts with **To-do** and **Pomodoro** pre-added (never overwrites existing layouts)
- Optional **Focus mode** tied to Pomodoro that redirects distracting sites you list to a calm block page while a session is active (**Settings → Focus mode**)
- Gmail accounts: every Gmail account signed in on your browser, one click to each inbox
- App folders that grow with your apps, or stay a compact square with the rest one click away
- GitHub contributions, GitLab, Jira and Pinterest
- Snap to a grid or move freely; several sizes; each has its own small settings menu

**Notes**
- A built-in notes app that opens over the page, with starred notes pinned to the top

**Keep watching**
- Pick up where you left off on Prime Video, Netflix and JioHotstar
- Only what you watch in this browser, saved only on this computer

## Install in Chrome

BetterTab isn't on the Chrome Web Store yet, so you load it yourself. It takes about a minute.

1. **Download it.** Click **[Download BetterTab](https://github.com/rahul-codes-insta/better-tab/releases/latest/download/BetterTab.zip)**, or get `BetterTab.zip` from the [latest release](https://github.com/rahul-codes-insta/better-tab/releases/latest).
2. **Unzip it** somewhere it can stay, for example your Documents folder. You get a folder called `BetterTab`. Chrome loads the extension from this folder, so don't delete or move it afterwards.
3. **Open the extensions page.** Type `chrome://extensions` in the address bar and press Enter.
4. **Turn on Developer mode** with the switch in the top-right corner.
5. **Click "Load unpacked"** (top left) and choose the unzipped folder: the one that contains `manifest.json`.
6. **Open a new tab.** If Chrome asks whether to keep the changed new tab page, choose **Keep it**.

That's it. The BetterTab icon now appears in your extensions list.

> **Works in other Chromium browsers too.** Edge (`edge://extensions`), Brave (`brave://extensions`), Arc, Opera and Vivaldi all support "Load unpacked" in the same way.

### Updating

BetterTab tells you when a new release is out: a small notice appears in the corner of the new tab.

**One click:** press **Update now**. The first time, your browser asks you to pick your `BetterTab` folder and allow BetterTab to edit it (it remembers the folder after that). BetterTab then downloads the release from GitHub, puts the new files in that folder and restarts itself. You can also start it from **Settings → About → Update now**.

**By hand:** download the new release, unzip it over the old folder, then press the **↻ reload** button on BetterTab's card in `chrome://extensions`.

Either way your settings, notes and wallpapers are kept, because they live in the browser, not in the folder.

If you cloned the repository instead, just `git pull` and press reload.

### Uninstalling

Click **Remove** on BetterTab's card in `chrome://extensions`. This also deletes everything BetterTab saved in your browser. If you want to keep your apps, modes and settings, use **Settings → Backup → Export** first (turn on **Include custom wallpapers** there if you want your custom wallpapers included too).

## Getting started

- **Add an app:** press **+** in the dock and paste a link. The name and icon fill in by themselves.
- **Edit an app:** right-click it to rename, change its icon, move it to another mode or remove it. Drag to reorder.
- **Switch modes:** use the Chill / Work pills in the top-left corner.
- **Add a widget:** press **+**, open the Widgets tab and pick one. Right-click a widget, or use its gear, for its settings.
- **Change the wallpaper:** open **Settings → Wallpaper**.
- **Change the clock:** open **Settings → Clock** for its position, size and 12/24-hour time. Turn on **Advanced settings** for colour, fade, weight and more.
- **Make your own 3D wallpaper:** **Settings → Wallpaper → 3D Wallpaper Engine → Download**, then **Open**.

### Keyboard shortcuts

| Key | What it does |
| --- | --- |
| `/` or typing | Click the page, then press `/` (or start typing) to search |
| `Enter` | Open the top match |
| `Shift` + `Enter` | Search the web |
| `←` `→` | Move between apps in the dock |
| `↑` | Open the app drawer (Drawer style) |
| `Esc` | Close the drawer, a menu or Notes |
| `⌘/Ctrl` + `N` | New note (in Notes) |
| `⌘/Ctrl` + `D` | Star the note (in Notes) |

## Privacy

BetterTab has no backend. It doesn't collect analytics, doesn't use cookies and doesn't send your data anywhere.

- **Settings, apps, notes, widgets, watch history, saved links and wallpapers** are stored locally in your browser (`chrome.storage.local` and IndexedDB).
- **Chrome sync (optional):** if you enable **Settings → Sync**, BetterTab syncs only your apps, modes and general settings across your Chrome profile (`chrome.storage.sync`, chunked to stay within Chrome's 8 KB per-item limit). Service tokens, `weatherLoc`, device-local feature toggles (`syncEnabled`, `bookmarksStrip`, `backupWallpapers`, `dockAutoFill`, `focusMode`, `tabsPanel`, `saveMenu`), saved links (`later:items`), notes and custom wallpapers **never sync** and stay local.
- **Bookmarks strip & dock auto-fill (optional):** enabling **Settings → Bookmarks** requests `bookmarks`; enabling **Settings → App bar → Auto-fill** requests `topSites` (or `bookmarks`). Data is read locally only to render on your new tab page and never leaves your browser.
- **Tabs panel & saved links (optional):** enabling **Settings → Tabs & saved → Tabs panel** requests `sessions` and `tabs` to list your recently closed and open tabs locally. Enabling **Right-click menu: Save to BetterTab** requests `contextMenus` (and uses `activeTab` only when you click the menu item) to save links locally in `later:items`. Nothing leaves your device.
- **Focus mode (optional):** if you add distracting sites in **Settings → Focus mode**, BetterTab requests host access only for those origins and adds local `declarativeNetRequest` redirect rules while Pomodoro is running. No browsing history is logged or sent anywhere.
- **Keep watching** reads only the title, episode, poster and progress from the video player on Prime Video, Netflix and JioHotstar, and saves them on this computer. Turning it off deletes what was saved.
- **Gmail accounts** reads Gmail's own inbox feed (`mail.google.com/mail/u/0/feed/atom`, `/u/1`, …) with your browser's existing Gmail sign-in, to learn which email is at each number. Nothing else is used, and the list is kept on this computer and left out of backups.
- **Update check:** once a day BetterTab asks GitHub (`api.github.com`) for the latest release, to tell you when a new version is out. It sends nothing about you, and you can turn it off in **Settings → About**.
- **Network requests** are made only for what you use: app icons (from the sites themselves, the App Store, or Brandfetch if you add a key), weather from [Open-Meteo](https://open-meteo.com/), the depth model from Hugging Face when you choose to download it, and the services you connect in widgets (Google Calendar, GitHub, GitLab, Jira, Pinterest). Tokens for those stay on this computer and are left out of backups.

### Why it asks for these permissions

| Permission | Required / Optional | Why | When Chrome asks |
| --- | --- | --- | --- |
| `storage`, `unlimitedStorage` | Required | Save your settings, notes, saved links and wallpapers locally | On install (no prompt warning) |
| `favicon` | Required | Show cached site icons for your apps, bookmarks and tabs | On install |
| `geolocation` | Required | Local weather (optional; you can type a city instead) | Only when you enable Weather and choose current location |
| `identity` | Required | Sign in to Pinterest for the Pinterest widget | Only when you connect Pinterest |
| `declarativeNetRequestWithHostAccess`, `alarms` | Required | Redirect distracting sites in **Focus mode** to `focus-blocked.html` during Pomodoro and clear rules when the timer ends | On install (`alarms` has no prompt; rules only run if you add sites and start Focus) |
| `activeTab` | Required | Read the active tab's title when you click **Save to BetterTab** | Only at the moment you click the context menu item |
| `bookmarks` | Optional | Display the bookmarks strip or auto-fill dock apps | Only when you turn on **Bookmarks strip** or **Dock auto-fill (Bookmarks)** |
| `topSites` | Optional | Auto-fill dock slots from your most-visited sites | Only when you turn on **Dock auto-fill (Top sites)** |
| `sessions`, `tabs` | Optional | List recently closed and open tabs in the **Tabs** panel | Only when you turn on **Settings → Tabs & saved → Tabs panel** |
| `contextMenus` | Optional | Add **Save to BetterTab** to the right-click menu | Only when you turn on **Right-click menu: Save to BetterTab** |
| Built-in `host_permissions` (`itunes.apple.com`, `www.google.com`, `*.gstatic.com`, `cdn.brandfetch.io`, `api.open-meteo.com`, `geocoding-api.open-meteo.com`, `huggingface.co`, `*.huggingface.co`, `*.hf.co`, `api.github.com`, `github.com`, `objects.githubusercontent.com`, `mail.google.com`, `calendar.google.com`, `*.pinterest.com`, `api.pinterest.com`, `api.coingecko.com`, `query1.finance.yahoo.com`) | Required | Built-in features and widgets (weather, App Store/Google/gstatic favicons, updates, 3D depth model, Gmail accounts, GitHub, Pinterest, Markets) | On install |
| Individual site origin (`https://*/*`, `http://*/*`) | Optional | Read a site's high-res icon when adding an app, or redirect a distracting site in **Focus mode** | Only for that specific origin when you add an app or add a site to **Focus mode** |

## Project structure

```
better-tab/
├── manifest.json        Chrome extension manifest (MV3)
├── newtab.html          The new tab page
├── styles.css           All styles for the new tab
├── engine.html/.css     The 3D Wallpaper Engine page
├── js/
│   ├── app.js           Boot, settings, dock, wallpapers, clock, modes
│   ├── widgets*.js      The widget layer and every widget type
│   ├── notes.js         The Notes app
│   ├── search.js        Search bar and engines
│   ├── engine.js        3D Wallpaper Engine (depth model + cut-out)
│   ├── palette.js       Clock colours picked from a picture
│   ├── watch-*.js       Keep watching content scripts
│   └── ...              Storage, weather, motion, dialogs and helpers
├── assets/              Icons, fonts and built-in wallpapers
└── vendor/ort/          ONNX Runtime Web (runs the depth model)
```

There's no build step for the extension itself. Edit a file, press **↻ reload** on the extension card, and open a new tab.

## Development and testing

Automated checks live in `tests/` and `package.json` as dev-only tooling — they are **not** part of the shipped extension (and `npm run pack` excludes `tests/`, `node_modules/`, `BetterTab-Theme/`, and `dist/`).

```bash
npm install
npx playwright install chromium
npm test        # runs static checks, unit tests, and Playwright E2E suite
npm run pack    # builds dist/BetterTab.zip with extension files only
```

- **Automated (`npm test`):** `node --check` and manifest/security static checks, pure unit tests (`schedule`, `sync`, `later-core`, `backup`, `url-safety`, `updates`), and Playwright E2E tests (layout/overlap, `<select>` contrast, `prefers-reduced-motion`, schedule, bookmarks, tabs panel, save for later, focus mode, sync, backup, watch-script smoke, icon resolution, and `@axe-core/playwright` accessibility scans).
- **Manual only:** Chrome's real `permissions.request` Allow/Deny prompts, native right-click context menu rendering, hiding Chrome's bottom New Tab footer, real Netflix/Prime Video/JioHotstar playback, real cross-device Chrome Sync, companion theme (`BetterTab-Theme/`), and loading `dist/BetterTab.zip`. See [TESTING.md](TESTING.md) and [docs/ISSUES.md](docs/ISSUES.md) for known limitations.

## Contributing

BetterTab is open source, and contributions of every size are welcome: a bug report, a typo fix, a new widget, a wallpaper, or a whole new idea.

1. **Fork** this repository and clone your fork.
2. **Load it in Chrome** with *Load unpacked* (see [Install](#install-in-chrome)).
3. **Create a branch:** `git checkout -b my-change`
4. **Make your change**, then reload the extension and check it in a new tab.
5. **Open a pull request** describing what you changed and why. Screenshots or a short clip help a lot for anything visual.

A few things that keep the project feeling like itself:

- **Keep it calm.** New things should be quiet by default and stay out of the way until needed.
- **Keep it private.** No tracking, no accounts, no sending data to servers unless the user connects a service themselves.
- **Keep it light.** Plain JavaScript modules, no frameworks, no build tools.
- **Respect reduced motion.** Animations should be skipped when the system asks for less motion.

Not sure where to start? Open an [issue](https://github.com/rahul-codes-insta/better-tab/issues) to report a bug, suggest a feature, or ask a question.

## Roadmap

- Publish on the Chrome Web Store
- More built-in wallpapers
- Firefox support
- Sync settings across your computers (optional)

Have an idea? [Open an issue](https://github.com/rahul-codes-insta/better-tab/issues/new).

## Acknowledgements

- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT) runs the depth model in the browser
- [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small) (Apache-2.0) powers the 3D Wallpaper Engine
- [Open-Meteo](https://open-meteo.com/) for free weather data
- [Oswald](https://fonts.google.com/specimen/Oswald) and [Inter](https://rsms.me/inter/) fonts (SIL Open Font License)

## License

BetterTab is released under the [MIT License](LICENSE). You're free to use, change and share it.

<p align="center">Made with care by <a href="https://github.com/rahul-codes-insta">Rahul</a>. If BetterTab makes your new tab a little nicer, a ⭐ on GitHub means a lot.</p>
