'use strict';

/*
 * Cross-platform prestart: make sure the Electron binary is present, and on
 * macOS strip the download-quarantine flag so Gatekeeper doesn't quarantine
 * the unsigned binary. Runs automatically before `npm start`.
 */

const { execSync } = require('node:child_process');
const path = require('node:path');

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

// Some npm setups disable dependency install scripts (allow-scripts), which
// skips Electron's own installer — fetch the binary explicitly.
run(`node ${path.join('node_modules', 'electron', 'install.js')}`);

// macOS Sequoia's Gatekeeper moves the unsigned Electron.app to the Trash if
// it still carries com.apple.quarantine. Clearing it is safe and local-only.
if (process.platform === 'darwin') {
  try {
    run('xattr -cr node_modules/electron/dist/Electron.app');
  } catch (_) {
    // Best-effort. `npm run fix-electron` is the documented manual fallback.
  }
}
