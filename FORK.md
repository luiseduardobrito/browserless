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

Chromium sessions can launch with settings that pass more bot checks, and
optionally on the fingerprint-chromium browser. [STEALTH.md](STEALTH.md) covers
usage, limitations, what was measured, browser updates and upstream merges.

### New files

| File                                           | Purpose                                                       |
| ---------------------------------------------- | ------------------------------------------------------------- |
| `src/browsers/stealth-chromium.ts`             | Reads and validates `STEALTH_CHROMIUM*`, sets launch defaults |
| `src/browsers/stealth-chromium.spec.ts`        | Tests with the variables set, unset and invalid               |
| `src/routes/chromium/http/solve.post.ts`       | `POST /chromium/solve`                                        |
| `src/routes/chromium/tests/solve.spec.ts`      | Tests for the route, against a mock challenge page            |
| `docker/stealth/`                              | Image with stealth on and fingerprint-chromium included       |
| `.github/workflows/docker-stealth-publish.yml` | Publishes `browserless-stealth` to GHCR, started by hand      |
| `STEALTH.md`, `FORK.md`                        | Documentation                                                 |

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

## Error details

`EXPOSE_ERRORS=true` puts the cause of a 500 back in the response, for clients
that read it. See [STEALTH.md](STEALTH.md#variables).

| File                                              | Change                                             |
| ------------------------------------------------- | -------------------------------------------------- |
| `src/server.ts` (edited)                          | `handleErrorRequest` returns the error text if set |
| `src/routes/chromium/tests/expose-errors.spec.ts` | Tests with the variable set and unset              |

## Removed upstream workflows

These publish upstream's releases or maintain its repository, so they would fail
or publish from this one:

- `docker-publish.yml`, `docker-publish-latest.yml`, `docker-publish-stable.yml`
- `npm-publish.yml`, `release-please.yml`
- `merge-dependabot.yml`, `node-runtime-update.yml`, `stale.yml`

If an upstream merge brings one back, delete it again. The pull request checks
and CodeQL stay. [docs/RELEASING.md](docs/RELEASING.md) describes upstream's
release process, which this fork doesn't use.
