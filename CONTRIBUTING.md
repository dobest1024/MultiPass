# Contributing to MultiPass

Thanks for taking the time to contribute! This project is small and approachable
by design — new contributors should be able to read the whole codebase in an
afternoon.

## Ground rules

- Be respectful. See the [Code of Conduct](CODE_OF_CONDUCT.md).
- Keep the scope tight: MultiPass follows **KISS / YAGNI** — we favour a small,
  readable app over a feature-complete one. Please open an issue to discuss any
  non-trivial feature before building it.
- One logical change per pull request.

## Getting started

**Requirements:** Node.js ≥ 22.12 and npm.

```bash
git clone https://github.com/dobest1024/MultiPass.git
cd multipass
npm install
npm start
```

## Development workflow

1. Create a feature branch: `git checkout -b feat/short-description`.
2. Make your change.
3. Run the checks locally:
   ```bash
   npm run lint     # ESLint (flat config in eslint.config.js)
   npm run check    # node --check on main.js / preload.js / app.js
   ```
4. Test the app manually with `npm start` — there is no automated UI test suite
   yet (contributions here are very welcome; see the roadmap).
5. Commit using a clear message (see below) and open a PR against `main`.

## Architecture in one minute

- **`main.js`** — main process. Owns the persisted store, session partitions,
  cookie reads, and all IPC handlers (prefixed `mp:`).
- **`preload.js`** — the only bridge. Exposes a small `mp` API via
  `contextBridge`; nothing else crosses the renderer/main boundary.
- **`app.js`** — renderer. Renders the three views and manages the `<webview>`
  lifecycle. Webviews are only recreated when an account partition or URL
  actually changes, so live pages keep their state across re-renders — please
  preserve this invariant.
- **`styles.css`** — reset, layout scaffolding, and the webview hosts that must
  never be `innerHTML`-cleared.

Security invariants to keep: `contextIsolation: true`, `nodeIntegration: false`,
and no preload/Node access for embedded `<webview>`s.

## Commit messages

We loosely follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add per-account proxy setting
fix: keep tab focus when switching accounts
docs: clarify macOS gatekeeper steps
chore: bump electron to 31.x
```

## Coding style

- 2-space indent, semicolons, single quotes — enforced by `.editorconfig` and
  ESLint.
- Match the existing patterns in the file you're editing. Component visuals are
  computed inline in `app.js`; structural styles live in `styles.css`.
- Write comments for *why*, not *what*.

## Reporting bugs & requesting features

Use the [issue templates](https://github.com/dobest1024/MultiPass/issues/new/choose).
Include your OS, app version, and clear reproduction steps for bugs.

## License

By contributing, you agree that your contributions will be licensed under the
[MIT License](LICENSE).
