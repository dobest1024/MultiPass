<div align="center">

<img src="assets/banner.svg" alt="MultiPass" width="720">

# MultiPass · 多账号浏览器

**One website, many accounts — each fully isolated in its own persistent cookie partition, switchable in a click.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Built with Electron](https://img.shields.io/badge/Built%20with-Electron-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey)](#-install)
[![CI](https://github.com/dobest1024/MultiPass/actions/workflows/ci.yml/badge.svg)](https://github.com/dobest1024/MultiPass/actions/workflows/ci.yml)
[![Build](https://github.com/dobest1024/MultiPass/actions/workflows/release.yml/badge.svg)](https://github.com/dobest1024/MultiPass/actions/workflows/release.yml)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

English · [简体中文](README.zh-CN.md)

</div>

---

MultiPass is a small Electron desktop app for anyone who juggles **several accounts on the same site** — multiple work/personal logins, a pool of accounts to rotate through, or shared team accounts. Instead of incognito windows, separate browsers, or logging in and out, each account lives in its **own isolated cookie jar** and you switch between them instantly.

The isolation is real, not simulated: every account is backed by a dedicated, persistent Electron [`session` partition](https://www.electronjs.org/docs/latest/api/session) (`persist:mp_<id>`). Cookies and local storage never leak between accounts.

## Table of contents

- [Why MultiPass](#-why-multipass)
- [Features](#-features)
- [How it works](#-how-it-works)
- [Install](#-install)
- [Build from source](#-build-from-source)
- [Usage](#-usage)
- [Keyboard shortcuts](#-keyboard-shortcuts)
- [Data & privacy](#-data--privacy)
- [Project structure](#-project-structure)
- [Roadmap](#-roadmap)
- [Contributing](#-contributing)
- [FAQ](#-faq)
- [License](#-license)

## ✨ Why MultiPass

| Instead of… | MultiPass gives you… |
| --- | --- |
| Incognito windows that forget you every time | Persistent, named accounts that stay logged in |
| A second browser per account | Every account in one window, one click apart |
| Logging out and back in | Instant partition swap that keeps your current page |
| Guessing which account is "live" | A real login-status badge read straight from cookies |

## 🚀 Features

- **True per-account isolation** — each account is a separate persistent `session` partition; cookies/storage are fully sandboxed.
- **Built-in tabbed browser (Reading mode)** — real `<webview>` tabs with an address bar, back/forward, favicons, loading states, and pop-up-links-become-tabs behaviour.
- **Keep your path when switching** — switch accounts on the same site and the current page reloads under the new identity.
- **Real login capture** — add an account by logging in on the actual site; MultiPass detects the cookies (navigation events + polling) and saves them to that account's partition.
- **Refresh / re-login** — re-authenticate an existing account into the *same* partition without creating a duplicate.
- **Switching strategies** — manual, random, least-used-first, or least-recently-used-first, with per-account **use caps** and **cooldowns** that auto-skip accounts.
- **Usage stats & activity log** — see call distribution per account and a running log of switches/logins.
- **Multiple target sites** — starts with Geek Time and Dedao; add your own from the sidebar.
- **Remembers everything** — strategy, caps, cooldown, selected site, sidebar state, and window bounds persist across launches.

> **Screenshots:** _add captures of the three views (Accounts / Reading / Stats) to `assets/` and reference them here._
<!-- e.g. ![Accounts](assets/screenshot-accounts.png) -->

## 🔍 How it works

```
┌─────────────────────────────────────────────────────────────┐
│  Main process (main.js)                                      │
│  • owns the persisted store (sites, accounts, log)           │
│  • creates / clears session partitions                       │
│  • reads a partition's cookies to derive login status        │
└───────────────▲──────────────────────────┬──────────────────┘
                │  contextBridge (preload)  │  IPC
┌───────────────┴──────────────────────────▼──────────────────┐
│  Renderer (app.js)                                           │
│  • renders Accounts / Reading / Stats views                  │
│  • hosts one <webview> per tab, bound to the account's        │
│    partition → the page is logged in as THAT account         │
└──────────────────────────────────────────────────────────────┘
```

Switching accounts is just switching which partition a `<webview>` loads. An account is considered **logged in** when its partition holds cookies that would be sent to the site URL — MultiPass reads them directly via `session.cookies.get`, so the status badge reflects reality rather than a guess.

Security posture: `contextIsolation` is on, `nodeIntegration` is off, embedded `<webview>`s get no preload and no Node access, and the only bridge between renderer and main is the small, explicit `mp` API in `preload.js`.

## 📦 Install

Pre-built binaries are produced by the [release workflow](.github/workflows/release.yml) and attached to each GitHub Release: `.dmg`/`.zip` (macOS), `.exe`/`.zip` (Windows), `.AppImage`/`.deb` (Linux).

> **macOS note:** builds are unsigned/ad-hoc (this is an open-source project). If Gatekeeper complains, right-click the app → **Open**, or run `xattr -cr /Applications/MultiPass.app`.

## 🛠 Build from source

**Requirements:** Node.js ≥ 22.12 and npm.

```bash
git clone https://github.com/dobest1024/MultiPass.git
cd multipass
npm install
npm start
```

Package distributables for your platform:

```bash
npm run dist         # current platform
npm run dist:mac     # macOS  (.dmg + .zip)
npm run dist:win     # Windows (.exe + .zip)
npm run dist:linux   # Linux  (.AppImage + .deb)
npm run pack         # unpacked build (fast, for smoke-testing)
```

Output lands in `dist/`.

<details>
<summary>macOS: "Electron.app is damaged / contains malware"</summary>

This is a **false positive**. The Electron binary npm downloads isn't Apple-signed/notarized and carries the `com.apple.quarantine` flag, so macOS Sequoia's Gatekeeper may quarantine it. Electron is the same framework behind VS Code, Slack, and Discord.

`npm start` runs a cross-platform `prestart` that fetches the binary and (on macOS) clears the quarantine flag automatically. If you still hit it:

```bash
npm run fix-electron   # re-download + clear quarantine + ad-hoc sign
```
</details>

## 📖 Usage

1. **Pick a target site** in the sidebar (or add one with **+**).
2. **Add an account** → a real login page opens → log in normally. MultiPass detects the site's cookies and prompts you to name and save the account.
3. **Read** with that identity in the built-in tabbed browser, or hit **Next account** to rotate by your chosen strategy.
4. Tune **switching strategy**, **use cap**, and **cooldown** on the Accounts view; check the **Stats** view for distribution and logs.

## ⌨️ Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘/Ctrl + T` | New tab |
| `⌘/Ctrl + W` | Close current tab (closes window if it's the last) |
| `⌘/Ctrl + R` | Reload page |
| `⌘/Ctrl + L` | Focus address bar |
| `⌘/Ctrl + [` / `]` | Back / Forward |
| `⌘/Ctrl + Shift + A` | Next account (by strategy) |
| `⌘/Ctrl + Shift + N` | Add account |

## 🔒 Data & privacy

- Account metadata (names, use counts, current selection, log) is stored locally in Electron's `userData/multipass-data.json`.
- Cookies themselves are persisted by each partition on disk and **never** written into that JSON.
- Nothing leaves your machine. There's no telemetry, no automation, and no anti-detection scripting — every login happens manually in a real page.

## 🗂 Project structure

| File | Responsibility |
| --- | --- |
| `main.js` | Main process: window, partitions, cookie reads, persistence, IPC |
| `preload.js` | `contextBridge` — the safe, explicit renderer↔main API |
| `index.html` | Renderer shell (titlebar / sidebar / main / modal host) |
| `app.js` | Renderer: view rendering, webview lifecycle, events |
| `styles.css` | Reset, layout scaffolding, webview hosts |
| `electron-builder.yml` | Packaging config for all platforms |

## 🧭 Roadmap

These are ideas, not commitments — [open an issue](https://github.com/dobest1024/MultiPass/issues) to discuss or vote.

- [ ] Import/export accounts between machines
- [ ] Optional encryption at rest for the local store
- [ ] Per-account proxy configuration
- [ ] Dark mode
- [ ] i18n framework (strings are currently zh-CN in the UI)

## 🤝 Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and our [Code of Conduct](CODE_OF_CONDUCT.md). Good first steps:

```bash
npm run lint      # ESLint
npm run check     # syntax check all entry points
```

## ❓ FAQ

**Is this a bot / anti-detection tool?** No. There's no automation or fingerprint spoofing. You log in by hand; MultiPass just keeps each login in its own jar.

**Does switching log me out?** No — each account keeps its own cookies. Switching just loads a different partition.

**Where are my cookies stored?** On disk, inside each Electron partition under your OS user-data directory — not in the app's JSON store.

## 📄 License

[MIT](LICENSE) © MultiPass contributors.
