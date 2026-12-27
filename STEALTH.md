# Stealth Chromium

This fork can launch Chromium with settings that pass more bot checks, such as
Cloudflare's. Clients keep the same URL and token. Use it only on sites you are
allowed to automate.

There are two modes:

| Mode                                                                              | Browser                   | Use it when                                  |
| --------------------------------------------------------------------------------- | ------------------------- | -------------------------------------------- |
| Default                                                                           | Playwright's own Chromium | Always start here                            |
| [fingerprint-chromium](https://github.com/adryfish/fingerprint-chromium) (opt-in) | A patched Chromium build  | A site blocks the default and the IP is fine |

## Run the image

```bash
docker run --rm -p 3000:3000 -e TOKEN=<secret> --ipc=host \
  ghcr.io/luiseduardobrito/browserless-stealth:latest
```

The image is linux/amd64 only. Set `TZ` to match the location of the server's
IP address, for example `-e TZ=Europe/Lisbon`. It defaults to
`America/Sao_Paulo`.

To use fingerprint-chromium, which is already in the image, add
`-e STEALTH_CHROMIUM_PATH=/opt/stealth/chrome`. Read
[its limitations](#fingerprint-chromium) first.

## Variables

| Variable                | Purpose                                                                        |
| ----------------------- | ------------------------------------------------------------------------------ |
| `STEALTH_CHROMIUM`      | `true` turns on the stealth launch settings. The image sets it                 |
| `STEALTH_CHROMIUM_PATH` | Launch this executable instead of Playwright's Chromium. Also turns stealth on |
| `STEALTH_CHROMIUM_ARGS` | JSON array of extra launch arguments                                           |

With none of them set, the server behaves like upstream. When stealth is on:

- All Chromium routes use it, including `/playwright/chromium`. Chrome, Edge,
  Firefox and WebKit routes don't change.
- Sessions run headful on the container's virtual display, unless the client
  sets `headless`.
- `navigator.webdriver` is false, and three detectable switches that Puppeteer
  and Playwright add are dropped.
- Pages use the window's size instead of Puppeteer's 800x600, unless the client
  sets a viewport. Screenshots without a `viewport` are therefore larger than
  upstream's.
- Client arguments go last, so a client can override the extra ones.
- The server refuses to start if the path isn't an executable file, or if the
  arguments aren't a JSON array of strings.

To turn stealth off in the image, set `STEALTH_CHROMIUM=false`. Outside Docker,
Playwright's Chromium must be installed even when a path is set, because the
server checks for it at startup.

`EXPOSE_ERRORS=true` works with or without stealth. Upstream answers unexpected
failures with only `Internal Server Error` since about 2.52. This returns the
cause instead, as older versions did, such as `net::ERR_NAME_NOT_RESOLVED`. The
text can contain page addresses or internal paths, so turn it on only if you
trust everyone who has the token.

## Client settings

The server can't change what the client's library does. In Puppeteer, connect
with `defaultViewport: null`. Otherwise Puppeteer applies its own 800x600
viewport, which doesn't match the window, and sites can see that:

```js
await puppeteer.connect({ browserWSEndpoint, defaultViewport: null });
```

## `POST /chromium/solve`

Opens a page, waits for a Cloudflare challenge to clear if there is one, and
returns the result.

```bash
curl -X POST 'http://localhost:3000/chromium/solve?token=<secret>' \
  -H 'Content-Type: application/json' \
  -d '{"url": "https://example.com", "timeout": 60000}'
```

Don't combine it with browserless's own `launch={"stealth":true}` option. In a
test of four sites, every solve on three of them then timed out, and every solve
without it worked.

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
| 500    | The site couldn't be reached, or the URL is a file download         |

Check `status` in the response too. It holds the site's own HTTP status, so a
404 or 5xx page from the site still arrives as a 200 from this route. Retry
when it is 5xx: some sites fail briefly right after a challenge clears.

A 403 without a challenge usually means an IP or firewall block. A different
browser won't fix that.

## fingerprint-chromium

A BSD-3-Clause Chromium build that hides, inside the browser, the traces that
Puppeteer and Playwright leave when they control a page. The default mode can't
do that. The cost:

- `page.on('console')` and `page.on('pageerror')` receive nothing, and neither
  does BrowserQL's `subscription { console }`.
- Playwright's `page.setContent()` times out. Use `page.goto()`, or Puppeteer's
  `page.setContent()`.
- `console` output from `/function` code doesn't reach the server's logs.
- It is a binary from a third party. Its source for each version is published
  only after the next version is released.
- Its Chromium version is behind the default one.

`STEALTH_CHROMIUM_ARGS='["--fingerprint-brand=Chrome"]'` makes it report itself
as Google Chrome. This passes one more check in the table below.

Don't add `--fingerprint=<number>`. In tests against a live Cloudflare challenge
in December 2026, every session with it was blocked, and every session without
it cleared the challenge.

## What was measured

Settings are on by default only if they fixed a failing check without breaking
another. Results from December 2026, using Puppeteer with
`defaultViewport: null`:

| Check                                            | Default                                    | fingerprint-chromium                            |
| ------------------------------------------------ | ------------------------------------------ | ----------------------------------------------- |
| rebrowser `runtimeEnableLeak` (library's traces) | Fails                                      | Passes                                          |
| rebrowser `useragent` (Google Chrome brand)      | Fails                                      | Fails; passes with `--fingerprint-brand=Chrome` |
| rebrowser, all other checks that ran             | Pass                                       | Pass                                            |
| sannysoft, WebGL vendor and renderer             | Fail                                       | Fail                                            |
| sannysoft, all other checks                      | Pass                                       | Pass                                            |
| deviceandbrowserinfo "are you a bot"             | Bot: library's traces and timer resolution | Bot: timer resolution only                      |

| Setting                                                                 | Decision | Result                                                                                                                            |
| ----------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Drop `--disable-ipc-flooding-protection` and `--disable-popup-blocking` | On       | Fixes `ipcFloodingProtection` and `popupBlocking`                                                                                 |
| Server-side `defaultViewport: null`                                     | On       | Fixes `viewport`, if the client also sets it                                                                                      |
| Software WebGL (`--enable-unsafe-swiftshader`)                          | Off      | Reports a "SwiftShader" graphics card: rebrowser's `headless` check gets worse, and deviceandbrowserinfo adds a suspicious signal |
| 1920x1080 display                                                       | Off      | No check changed                                                                                                                  |

Failing a detection page doesn't mean a site blocks you. In the same tests,
both modes returned the real content of all 15 pages listed under
[Re-test](#re-test), in 6 to 16 seconds each.

## Not added yet

Test these only if a site blocks both modes, and ask the owner before adding
any:

- **Real Google Chrome.** Has the Google Chrome brand and media codecs. Its
  license isn't open source, which this fork's rules exclude.
- **Patched drivers** (Patchright, rebrowser-patches, nodriver). They hide the
  automation traces from the client's side, so on the server they could only
  help its own routes, such as `/chromium/solve`. Remote clients can use them
  on their own.
- **Network changes**: a residential IP address, a proxy, or matching another
  browser's TLS fingerprint. Consider these when a site answers 403 without a
  challenge.
- **Firefox-based browsers**, such as Camoufox. Puppeteer's CDP clients and the
  Chromium routes can't use them.

## Future work: build fingerprint-chromium from source

The image downloads a binary and checks its SHA-256. That proves the file didn't
change, not what is in it. Compiling the browser in this repository would remove
the need to trust that binary. None of this has been tried yet:

- The patches are in the version tags of the fingerprint-chromium repository,
  not on `main`. A version's source appears only when the next one is released,
  so our own build would always be one release behind.
- The build follows ungoogled-chromium's process.
- Building Chromium takes hours, and more disk and memory than a standard
  GitHub-hosted runner has. It needs a larger or self-hosted runner and a build
  cache.
- The result would replace `BROWSER_URL` and `BROWSER_SHA256` in
  `docker/stealth/Dockerfile`.

## Build locally

```bash
node scripts/install-adblock.js
docker build --build-arg NODE_VERSION="$(cat .nvmrc)" \
  -f docker/base/Dockerfile -t ghcr.io/browserless/base:local .
docker build --build-arg VERSION=local \
  -f docker/chromium/Dockerfile -t browserless-chromium:local .
docker build -f docker/stealth/Dockerfile -t browserless-stealth:local .
```

## Re-test

Run these after updating a browser or changing a launch setting. Send one
request at a time to each site: repeated requests can get the IP address blocked.

1. Upstream's suite on the plain Chromium image. It must pass completely. On the
   stealth image some of its tests fail, because they check headless screen
   sizes, exact launch arguments or, with fingerprint-chromium, console events.
2. The detection pages, from a client:
   - https://bot-detector.rebrowser.net/
   - https://bot.sannysoft.com/
   - https://deviceandbrowserinfo.com/are_you_a_bot
3. These pages through `/chromium/solve`, once each. A pass is the page's real
   content, not only a 200:
   - https://www.collinsdictionary.com/us/dictionary/english/hello
   - https://diccionario.reverso.net/espanol-portugues/corriendo
   - https://dicionario.reverso.net/espanhol-portugues/corriendo
   - https://dictionary.cambridge.org/pt/dicionario/portugues-ingles/lantejoula
   - https://educalingo.com/pt/dic-pt/lentejoula
   - https://es.thefreedictionary.com/corriendo
   - https://www.githubatlas.com/repo/tokio-rs/axum
   - https://www.gizmodo.com.br/baixar/counter-strike-2
   - https://gizmodo.com/best-vpn/xvideos
   - https://www.infopedia.pt/dicionarios/lingua-portuguesa/cadastro
   - https://www.infopedia.pt/dicionarios/lingua-portuguesa/lantejoula
   - https://pt.thefreedictionary.com/cadastro
   - https://restaurantguru.com.br/Nino-Cucina-Sao-Paulo/menu
   - https://www.thefreedictionary.com/Hello
   - https://play-cs.com/en/servers

## Publish the image

Publishing is manual: in the Actions tab, open "Publish Stealth Image" and run it
from `main`. It builds the image, tests it, and pushes it to GHCR tagged with the
commit SHA and `latest`. Deploy by SHA, so that a new `latest` doesn't change a
running server.

After the first run, check the package's visibility in its settings. While it is
private, `docker pull` needs `docker login ghcr.io`.

After changing a workflow's actions, regenerate
`.github/workflows/actions.lock` as described in
[docs/github-actions-security.md](docs/github-actions-security.md).

## Update fingerprint-chromium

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

## Merge upstream

```bash
git remote add upstream https://github.com/browserless/browserless.git
git fetch --no-tags upstream
git merge upstream/main
```

Use `--no-tags`, and never push upstream's version tags to the fork. If a merge
conflicts on a workflow that this fork deleted, delete it again. The list is in
[FORK.md](FORK.md).

Most of this feature is in new files. If there are conflicts, look for
`getStealthChromium`, `withStealthDefaults`, `limiterTimeout` and
`chromiumSolve` in `src/`.

## License

browserless is licensed under SSPL-1.0 or a commercial license.
fingerprint-chromium's BSD license is in the image at `/opt/stealth/LICENSE`.
