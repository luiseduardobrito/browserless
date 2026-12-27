# Fork changes

This repository is a fork of
[browserless/browserless](https://github.com/browserless/browserless), started
from upstream 2.68.0 (commit `e97dfd70`). This file lists everything that
differs from upstream. Update it whenever a change adds, removes or alters a
difference.

## Rules for changes

- Keep the diff small so upstream merges stay easy. Prefer new files and
  environment variables over edits to upstream files.
- With the fork's variables unset, behavior must match upstream.
- Keep token authentication on every route, and keep upstream's license files.
- Use open-source components only.
- Don't add evasion techniques beyond those listed here without asking the
  owner.

## Stealth Chromium

Chromium sessions can run on fingerprint-chromium, which passes more bot
checks. [STEALTH.md](STEALTH.md) covers usage, limitations, browser updates and
upstream merges.

### New files

| File                                           | Purpose                                                        |
| ---------------------------------------------- | -------------------------------------------------------------- |
| `src/browsers/stealth-chromium.ts`             | Reads and validates `STEALTH_CHROMIUM_*`, sets launch defaults |
| `src/browsers/stealth-chromium.spec.ts`        | Tests with the variables set, unset and invalid                |
| `src/routes/chromium/http/solve.post.ts`       | `POST /chromium/solve`                                         |
| `src/routes/chromium/tests/solve.spec.ts`      | Tests for the route, against a mock challenge page             |
| `docker/stealth/`                              | Image with the browser added, and the browser's license        |
| `.github/workflows/docker-stealth-publish.yml` | Publishes `browserless-stealth` to GHCR from `main`            |
| `STEALTH.md`, `FORK.md`                        | Documentation                                                  |

### Edited upstream files

| File                                  | Change                                                               |
| ------------------------------------- | -------------------------------------------------------------------- |
| `src/browserless.ts`                  | `start()` validates the stealth variables first                      |
| `src/browsers/browsers.cdp.ts`        | `ChromiumCDP` uses the stealth executable and launch defaults        |
| `src/browsers/browsers.playwright.ts` | `ChromiumPlaywright` does the same                                   |
| `src/http.ts`                         | Adds the `chromiumSolve` path                                        |
| `src/types.ts`                        | Adds the `ChromiumSolvePostRoute` name and optional `limiterTimeout` |
| `src/router.ts`                       | HTTP routes can set their own limiter timeout with `limiterTimeout`  |
| `CLAUDE.md`                           | Adds the note that this is a fork                                    |

Chrome and Edge extend the Chromium classes but keep their own executables, so
the stealth defaults don't apply to them.
