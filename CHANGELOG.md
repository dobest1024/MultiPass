# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.1] - 2026-07-31

### Added
- A persistent expand/collapse control for the reading-mode account toolbar.
- MIT `LICENSE` file.
- Cross-platform packaging via `electron-builder` (`.dmg`/`.zip`, `.exe`/`.zip`,
  `.AppImage`/`.deb`) and `npm run dist:*` scripts.
- ESLint flat config (`eslint.config.js`), `.editorconfig`, and `lint` / `check`
  scripts.
- Cross-platform `prestart` script (`scripts/prestart.js`) that fetches the
  Electron binary and clears the macOS quarantine flag only on macOS.
- English (`README.md`) and Simplified Chinese (`README.zh-CN.md`) documentation
  with badges, banner, architecture diagram, and roadmap.
- Community docs: `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`.
- GitHub Actions CI (lint + syntax) and release (multi-platform build) workflows.
- Issue and pull-request templates.

### Changed
- The collapsed reading header now combines tabs, account status, switching,
  and the expand control in one compact row.
- New installations default to Geek Time and Dedao only.
- Existing installations remove unused legacy default sites while preserving
  sites that already have accounts.
- `package.json` now includes repository, homepage, bugs, keywords, engines,
  productName, and build scripts.
- `prestart` is no longer macOS-only, so `npm start` works on Windows and Linux.

## [1.0.0] - 2026-07-26

Initial public release baseline.

### Added
- Multi-account management with true per-account persistent `session` partition
  isolation.
- Reading mode: a built-in tabbed `<webview>` browser with address bar,
  back/forward, favicons, and pop-up-to-tab handling.
- Real login capture (navigation events + polling) and re-login/refresh into the
  same partition.
- Switching strategies (manual / random / least-used / least-recently-used) with
  per-account use caps and cooldowns.
- Usage statistics and activity log.
- Persistence of preferences, selected site, sidebar state, and window bounds.

[Unreleased]: https://github.com/dobest1024/MultiPass/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/dobest1024/MultiPass/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/dobest1024/MultiPass/releases/tag/v1.0.0
