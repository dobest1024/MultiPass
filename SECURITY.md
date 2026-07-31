# Security Policy

## Supported versions

MultiPass is under active development; security fixes land on the latest release.
Please use the most recent version before reporting an issue.

| Version | Supported |
| ------- | --------- |
| latest  | ✅        |
| older   | ❌        |

## Reporting a vulnerability

**Please do not open a public issue for security vulnerabilities.**

Instead, report it privately via GitHub's
[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
on this repository (Security → Report a vulnerability), or contact the
maintainers directly.

Please include:

- A description of the vulnerability and its impact
- Steps to reproduce
- Affected version(s) and platform(s)

We will acknowledge your report as soon as possible and keep you updated on the
fix. Responsible disclosure is greatly appreciated.

## Security model

MultiPass is a local desktop app with no backend and no telemetry.

- Renderer runs with `contextIsolation: true` and `nodeIntegration: false`.
- Embedded `<webview>`s receive no preload and no Node integration.
- The renderer↔main boundary is limited to the explicit `mp` API in
  `preload.js`.
- Account cookies are stored on disk by Electron session partitions under your
  OS user-data directory. They are **not** currently encrypted at rest — treat
  your local user account as the trust boundary. Encryption at rest is on the
  roadmap.

If you find a way to break isolation between account partitions or to escape the
renderer sandbox, that is a security issue we want to hear about.
