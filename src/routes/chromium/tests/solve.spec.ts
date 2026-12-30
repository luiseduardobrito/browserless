import { Browserless, Config, sleep } from '@browserless.io/browserless';
import { Server, createServer } from 'http';
import { AddressInfo } from 'net';
import { expect } from 'chai';

// Stands in for a challenge page: one Tab reaches the checkbox, Space clicks
// it, and the click sets a clearance cookie and reloads.
const challengePage = `<!doctype html><title>Just a moment...</title>
<input type="checkbox" onclick="document.cookie='clearance=1';location.reload()">`;

describe('/chromium/solve API', function () {
  let browserless: Browserless;
  let site: Server;
  let origin: string;

  before(async () => {
    site = createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      if (req.url === '/private') {
        const given =
          req.headers.authorization === `Basic ${btoa('me:secret')}`;
        res
          .writeHead(given ? 200 : 401, { 'www-authenticate': 'Basic' })
          .end(given ? '<h1>Private content</h1>' : 'who?');
      } else if (req.url === '/blocked') {
        res.writeHead(403).end('blocked');
      } else if (
        req.url === '/stuck' ||
        (req.url === '/challenge' && !req.headers.cookie?.includes('clearance'))
      ) {
        res.writeHead(403, { 'cf-mitigated': 'challenge' }).end(challengePage);
      } else {
        res.writeHead(200).end('<h1>Real content</h1>');
      }
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  });

  after(() => site.close());

  beforeEach(async () => {
    const config = new Config();
    config.setToken('browserless');
    browserless = new Browserless({ config });
    await browserless.start();
  });

  afterEach(() => browserless.stop());

  const solve = (
    body: object,
    {
      signal,
      token = 'browserless',
    }: { signal?: AbortSignal; token?: string } = {},
  ) =>
    fetch(`http://localhost:3000/chromium/solve?token=${token}`, {
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
      signal,
    });

  const waitForNoSessions = async () => {
    for (let i = 0; i < 50; i++) {
      const sessions = await fetch(
        'http://localhost:3000/sessions?token=browserless',
      ).then((r) => r.json());
      if (!sessions.length) return;
      await sleep(200);
    }
    throw new Error('A browser session was left open');
  };

  it('rejects a missing or wrong token', async () => {
    const wrong = await solve({ url: origin }, { token: 'nope' });
    expect(wrong.status).to.equal(401);

    const missing = await fetch('http://localhost:3000/chromium/solve', {
      body: JSON.stringify({ url: origin }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    });
    expect(missing.status).to.equal(401);
  });

  it('rejects anything but http and https URLs', async () => {
    for (const url of ['file:///etc/passwd', 'chrome://version', 'nope']) {
      expect((await solve({ url })).status).to.equal(400);
    }
  });

  it('returns a page that has no challenge', async () => {
    const res = await solve({ url: `${origin}/` });
    const body = await res.json();

    expect(res.status).to.equal(200);
    expect(body.status).to.equal(200);
    expect(body.url).to.equal(`${origin}/`);
    expect(body.html).to.include('Real content');
    expect(body.userAgent).to.include('Mozilla');
    await waitForNoSessions();
  });

  it('answers a login with the credentials given', async () => {
    // Chrome gives a page no answer to a login nobody answered.
    const without = await solve({ url: `${origin}/private` });
    expect(without.ok).to.equal(false);

    const res = await solve({
      authenticate: { password: 'secret', username: 'me' },
      url: `${origin}/private`,
    });
    expect(res.status).to.equal(200);
    const body = (await res.json()) as { html: string; status: number };
    expect(body.status).to.equal(200);
    expect(body.html).to.contain('Private content');
  });

  it('clears a challenge with the keyboard', async () => {
    const res = await solve({ url: `${origin}/challenge` });
    const body = await res.json();

    expect(res.status).to.equal(200);
    expect(body.status).to.equal(200);
    expect(body.html).to.include('Real content');
    expect(body.cookies[0]).to.include({ name: 'clearance', value: '1' });
  });

  it('returns 408 when the challenge outlasts the timeout', async () => {
    const res = await solve({ url: `${origin}/stuck`, timeout: 3000 });

    expect(res.status).to.equal(408);
    expect(await res.text()).to.include('challenge was still showing');
    await waitForNoSessions();
  });

  it('returns 403 when the site refuses without a challenge', async () => {
    const res = await solve({ url: `${origin}/blocked` });

    expect(res.status).to.equal(403);
    expect(await res.text()).to.include('without a challenge');
    await waitForNoSessions();
  });

  it('may outlast the server timeout', async () => {
    browserless['limiter']['timeout'] = 2000;
    const res = await solve({ url: `${origin}/challenge` });
    expect(res.status).to.equal(200);
  });

  it('closes the browser when the client disconnects', async () => {
    const controller = new AbortController();
    const pending = solve(
      { url: `${origin}/stuck` },
      { signal: controller.signal },
    ).catch((err) => err);
    await sleep(3000);
    controller.abort();
    expect((await pending).name).to.equal('AbortError');
    await waitForNoSessions();
  });
});
