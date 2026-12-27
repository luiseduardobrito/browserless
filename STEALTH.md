# Stealth Chromium

This fork can run Chromium sessions with
[fingerprint-chromium](https://github.com/adryfish/fingerprint-chromium), a
BSD-3-Clause Chromium build that passes more bot checks. Clients keep the same
URL and token. Use it only on sites you are allowed to automate.

## Run the image

```bash
docker run --rm -p 3000:3000 -e TOKEN=<secret> --ipc=host \
  ghcr.io/luiseduardobrito/browserless-stealth:latest
```

The image is linux/amd64 only.

## Variables

| Variable                | Purpose                                                     |
| ----------------------- | ----------------------------------------------------------- |
| `STEALTH_CHROMIUM_PATH` | Executable to launch instead of Playwright's Chromium       |
| `STEALTH_CHROMIUM_ARGS` | JSON array of extra launch arguments, used only with a path |

The image sets both. When `STEALTH_CHROMIUM_PATH` is set:

- All Chromium routes use that browser, including `/playwright/chromium`.
  Chrome, Edge, Firefox and WebKit routes don't change.
- Sessions run headful on the container's virtual display, unless the client
  sets `headless`.
- Client arguments go after the extra ones, so a client can override them, for
  example with `--timezone=Europe/Lisbon`.
- The server refuses to start if the file is missing or not executable, or if
  the arguments aren't a JSON array of strings.

Set `STEALTH_CHROMIUM_PATH=` (empty) to go back to Playwright's Chromium.
Outside Docker, Playwright's Chromium must still be installed, because the
server checks for it at startup.

Set `--timezone` to match the location of the server's IP address.

Don't add `--fingerprint=<number>`. In tests against a live Cloudflare challenge
in December 2026, every session with it was blocked, and every session without
it got through. The browser's other changes, such as hiding
`navigator.webdriver`, work without that flag.

## `POST /chromium/solve`

Opens a page, waits for a Cloudflare challenge to clear if there is one, and
returns the result.

```bash
curl -X POST 'http://localhost:3000/chromium/solve?token=<secret>' \
  -H 'Content-Type: application/json' \
  -d '{"url": "https://example.com", "timeout": 60000}'
```

`timeout` is in milliseconds: 60000 by default, 600000 at most. It replaces the
server's `TIMEOUT` for this route, unless you pass `?timeout=` in the URL. In
that case the request ends at whichever comes first.

The response is `{ url, status, html, cookies, userAgent }`. To reuse the
cookies elsewhere, send the same user agent from the same IP address.

| Status | Meaning                                                             |
| ------ | ------------------------------------------------------------------- |
| 400    | The URL isn't http or https, or the timeout is invalid              |
| 401    | The token is missing or wrong                                       |
| 403    | The site refused without a challenge, or the server blocks that URL |
| 408    | The page didn't load, or the challenge was still showing, in time   |

A 403 without a challenge usually means an IP or firewall block. A different
browser won't fix that.

## Known limitations

fingerprint-chromium hides console events so that sites can't detect
automation. As a result:

- `page.on('console')` and `page.on('pageerror')` receive nothing, and neither
  does BrowserQL's `subscription { console }`.
- Playwright's `page.setContent()` times out. Use `page.goto()`, or Puppeteer's
  `page.setContent()`.
- `console` output from `/function` code doesn't reach the server's logs.

WebGL is unavailable by default, as in the upstream image. Adding
`--enable-unsafe-swiftshader` to the arguments turns on software rendering.

Some upstream tests fail when the variables are set, because they check
headless screen sizes, exact launch arguments or console events. Run the
upstream suite on the plain Chromium image instead.

## Build locally

```bash
node scripts/install-adblock.js
docker build --build-arg NODE_VERSION="$(cat .nvmrc)" \
  -f docker/base/Dockerfile -t ghcr.io/browserless/base:local .
docker build --build-arg VERSION=local \
  -f docker/chromium/Dockerfile -t browserless-chromium:local .
docker build -f docker/stealth/Dockerfile -t browserless-stealth:local .
```

## Publish the image

`.github/workflows/docker-stealth-publish.yml` builds, tests and pushes the
image on every push to `main`, tagged with the commit SHA and `latest`. It can
also be started by hand from `main` in the Actions tab.

One-time setup:

1. Enable workflows in the fork's Actions tab. GitHub turns them off in forks.
2. After the first run, check the package's visibility in its settings. While it
   is private, `docker pull` needs `docker login ghcr.io`.

After changing a workflow's actions, regenerate
`.github/workflows/actions.lock` as described in
[docs/github-actions-security.md](docs/github-actions-security.md).

## Update the browser

1. Pick a release from the
   [releases page](https://github.com/adryfish/fingerprint-chromium/releases),
   with the major version closest to the Chromium listed in `CHANGELOG.md`.
2. Set `BROWSER_URL` and `BROWSER_SHA256` in `docker/stealth/Dockerfile`. Use
   the `x86_64_linux.tar.xz` file; its SHA-256 is on the release page.
3. Build the image and run its tests:

   ```bash
   docker run --rm --ipc=host --entrypoint ./scripts/test.sh \
     browserless-stealth:local --no-package \
     build/browsers/stealth-chromium.spec.js \
     build/routes/chromium/tests/solve.spec.js
   ```

fingerprint-chromium publishes the source for each version only after the next
one is released. The newest build is therefore binary-only for a while.

## Merge upstream

```bash
git remote add upstream https://github.com/browserless/browserless.git
git fetch --no-tags upstream
git merge upstream/main
```

Use `--no-tags`: pushing upstream's version tags to the fork would start
upstream's npm and Docker publishing workflows.

Most of this feature is in new files. If there are conflicts, look for
`getStealthChromium`, `withStealthDefaults`, `limiterTimeout` and
`chromiumSolve` in `src/`.

## License

browserless is licensed under SSPL-1.0 or a commercial license.
fingerprint-chromium's BSD license is in the image at `/opt/stealth/LICENSE`.
