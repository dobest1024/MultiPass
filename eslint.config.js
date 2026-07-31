'use strict';

/*
 * Flat config (ESLint v9+). The bar is intentionally pragmatic: this codebase
 * uses empty catches as best-effort guards and underscore-prefixed IPC event
 * args, both of which are allowed below rather than rewritten.
 */

const js = require('@eslint/js');

const shared = {
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-unused-vars': ['warn', {
    argsIgnorePattern: '^_',
    varsIgnorePattern: '^_',
    caughtErrorsIgnorePattern: '^_',
  }],
};

const timers = {
  setInterval: 'readonly',
  clearInterval: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
};

module.exports = [
  { ignores: ['node_modules/**', 'dist/**'] },
  js.configs.recommended,
  {
    // Main process, preload, and build scripts run in Node (CommonJS).
    files: ['main.js', 'preload.js', 'scripts/**/*.js', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: {
        require: 'readonly',
        module: 'writable',
        process: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        console: 'readonly',
        Buffer: 'readonly',
        ...timers,
      },
    },
    rules: shared,
  },
  {
    // Renderer runs in the browser context.
    files: ['app.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        window: 'readonly',
        document: 'readonly',
        localStorage: 'readonly',
        URL: 'readonly',
        console: 'readonly',
        encodeURIComponent: 'readonly',
        ...timers,
      },
    },
    rules: shared,
  },
];
