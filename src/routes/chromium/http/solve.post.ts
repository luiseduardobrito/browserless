import {
  APITags,
  BadRequest,
  BrowserHTTPRoute,
  BrowserlessRoutes,
  CDPLaunchOptions,
  ChromiumCDP,
  Forbidden,
  HTTPRoutes,
  Logger,
  Methods,
  Request,
  SystemQueryParameters,
  Timeout,
  assertResolvedNavigationAllowed,
  contentTypes,
  getPageContent,
  jsonResponse,
  noop,
  sleep,
} from '@browserless.io/browserless';
import { HTTPResponse, Page, TimeoutError } from 'puppeteer-core';
import { ServerResponse } from 'http';

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 10 * 60_000;
// Room to launch the browser and write the response before the limiter's own
// timeout ends the request.
const LIMITER_MARGIN_MS = 15_000;
const POLL_MS = 500;
// Pages with ads never go idle, so this is how long most of them wait. Their
// text stopped changing within 2 s when measured.
const SETTLE_MS = 5_000;

export interface BodySchema {
  /**
   * The http or https URL to open.
   */
  url: string;

  /**
   * How long, in milliseconds, to wait for the page. Defaults to 60000.
   */
  timeout?: number;

  /**
   * The user and password answered to a login the page asks for, or the
   * proxy given in the launch options does.
   */
  authenticate?: Parameters<Page['authenticate']>[0];
}

export interface QuerySchema extends SystemQueryParameters {
  launch?: CDPLaunchOptions | string;
}

export interface ResponseSchema {
  /**
   * The page's final URL.
   */
  url: string;

  /**
   * The HTTP status of the last main-frame navigation.
   */
  status: number | null;

  html: string;

  cookies: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite?: string;
  }>;

  userAgent: string;
}

export default class ChromiumSolvePostRoute extends BrowserHTTPRoute<ChromiumCDP> {
  name = BrowserlessRoutes.ChromiumSolvePostRoute;
  accepts = [contentTypes.json];
  auth = true;
  browser = ChromiumCDP;
  concurrency = true;
  contentTypes = [contentTypes.json];
  description = `Opens a URL, waits for a Cloudflare challenge to clear if one is shown, and returns the page's HTML, cookies and user agent.`;
  method = Methods.post;
  path = [HTTPRoutes.chromiumSolve];
  tags = [APITags.browserAPI];

  // An explicit ?timeout= keeps its usual meaning.
  limiterTimeout = (req: Request): number | undefined =>
    req.parsed.searchParams.has('timeout')
      ? undefined
      : this.solveTimeout(req) + LIMITER_MARGIN_MS;

  protected solveTimeout(req: Request): number {
    const timeout = (req.body as BodySchema | null)?.timeout;
    return typeof timeout === 'number' && timeout > 0
      ? Math.min(timeout, MAX_TIMEOUT_MS)
      : DEFAULT_TIMEOUT_MS;
  }

  async handler(
    req: Request,
    res: ServerResponse,
    logger: Logger,
    browser: ChromiumCDP,
  ): Promise<void> {
    const { url, timeout, authenticate } = (req.body ?? {}) as BodySchema;

    if (!url || !/^https?:$/.test(URL.parse(url)?.protocol ?? '')) {
      throw new BadRequest(`"url" must be an http or https URL.`);
    }
    if (timeout !== undefined && !(timeout > 0 && timeout <= MAX_TIMEOUT_MS)) {
      throw new BadRequest(
        `"timeout" must be between 1 and ${MAX_TIMEOUT_MS} milliseconds.`,
      );
    }

    const config = browser.getConfig();
    await assertResolvedNavigationAllowed(
      url,
      config.getBlockedURLPatterns(),
      config.getBlockedNetworkRanges(),
    );

    const deadline = Date.now() + this.solveTimeout(req);
    const remaining = () => Math.max(1, deadline - Date.now());
    const timedOut = (reason: string) =>
      new Timeout(`Timed out waiting for the page: ${reason}`);

    const page = await browser.newPage();
    try {
      if (authenticate) await page.authenticate(authenticate);
      let latest: HTTPResponse | null = null;
      page.on('response', (response) => {
        if (
          response.request().isNavigationRequest() &&
          response.frame() === page.mainFrame()
        ) {
          latest = response;
        }
      });
      const current = () => latest as HTTPResponse | null;
      const isChallenged = () =>
        current()?.headers()['cf-mitigated'] === 'challenge';

      await page
        .goto(url, { timeout: remaining(), waitUntil: 'domcontentloaded' })
        .catch((err) => {
          if (err instanceof TimeoutError) {
            throw timedOut('it did not load.');
          }
          throw err;
        });

      const settle = () =>
        page
          .waitForNetworkIdle({
            idleTime: 500,
            timeout: Math.min(remaining(), SETTLE_MS),
          })
          .catch(noop);

      const waitUntilClear = async (ms: number) => {
        const until = Math.min(deadline, Date.now() + ms);
        while (isChallenged() && Date.now() < until) {
          await sleep(Math.min(remaining(), POLL_MS));
        }
      };

      if (!isChallenged()) await settle();

      while (isChallenged()) {
        if (Date.now() >= deadline) {
          throw timedOut('the challenge was still showing.');
        }
        await waitUntilClear(5_000 + Math.random() * 2_000);

        if (isChallenged() && Date.now() < deadline) {
          logger.debug('Challenge is still showing, pressing Tab and Space');
          await page.keyboard.press('Tab');
          await sleep(300 + Math.random() * 500);
          await page.keyboard.press('Space');
        }
        // Clearing a challenge navigates again; let that page finish loading.
        if (!isChallenged()) await settle();
      }

      const status = current()?.status() ?? null;
      if (status === 403) {
        throw new Forbidden(
          'The site returned 403 without a challenge, so waiting will not help. The cause may be the IP address or a firewall rule.',
        );
      }

      const response: ResponseSchema = {
        url: page.url(),
        status,
        html: await getPageContent(page),
        cookies: (await page.cookies()).map((cookie) => ({
          name: cookie.name,
          value: cookie.value,
          domain: cookie.domain,
          path: cookie.path,
          expires: cookie.expires,
          httpOnly: !!cookie.httpOnly,
          secure: cookie.secure,
          sameSite: cookie.sameSite,
        })),
        userAgent: await page.evaluate(() => navigator.userAgent),
      };

      return jsonResponse(res, 200, response);
    } finally {
      page.removeAllListeners();
      page.close().catch(noop);
    }
  }
}
