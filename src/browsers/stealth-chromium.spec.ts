import {
  Browserless,
  ChromeCDP,
  ChromePlaywright,
  ChromiumCDP,
  ChromiumPlaywright,
  Config,
  EdgeCDP,
  EdgePlaywright,
  FirefoxPlaywright,
  InvalidConfig,
  Logger,
} from '@browserless.io/browserless';
import { expect } from 'chai';
import playwright from 'playwright-core';
import puppeteer from 'puppeteer-core';
import { createSandbox } from 'sinon';

import { getStealthChromium } from './stealth-chromium.js';

// Any executable file will do: these tests never start it.
const stealthPath = process.execPath;
const vars = [
  'STEALTH_CHROMIUM_PATH',
  'STEALTH_CHROMIUM_ARGS',
  'STEALTH_CHROMIUM',
] as const;
const hideWebdriver = '--disable-blink-features=AutomationControlled';

describe('Stealth Chromium', () => {
  // Private: restoring the shared sandbox would undo other specs' spies.
  const sinon = createSandbox();
  const original = vars.map((name) => process.env[name]);

  const setEnv = (path?: string, args?: string, enabled?: string) =>
    [path, args, enabled].forEach((value, i) => {
      if (value === undefined) delete process.env[vars[i]];
      else process.env[vars[i]] = value;
    });

  afterEach(() => {
    sinon.restore();
    setEnv(...(original as [string?, string?, string?]));
  });

  const launchCDP = async (Browser: typeof ChromiumCDP, options = {}) => {
    const launch = sinon.stub(puppeteer, 'launch').rejects(new Error('stop'));
    const browser = new Browser({
      blockAds: false,
      config: new Config(),
      logger: new Logger('test'),
      userDataDir: null,
    });
    await browser.launch({ options }).catch((err) => {
      expect(err.message).to.equal('stop');
    });
    return launch.firstCall.args[0]!;
  };

  const launchPlaywright = async (
    Browser: typeof ChromiumPlaywright | typeof FirefoxPlaywright,
    options = {},
  ) => {
    const launchServer = sinon.stub().rejects(new Error('stop'));
    const config = new Config();
    sinon.stub(config, 'loadPwVersion').resolves({
      chromium: {
        executablePath: () => '/playwright/chromium',
        launchServer,
      },
      firefox: { executablePath: () => '/playwright/firefox', launchServer },
    } as unknown as typeof playwright);
    const browser = new Browser({
      config,
      logger: new Logger('test'),
      userDataDir: null,
    });
    await browser
      .launch({ options, pwVersion: 'default' })
      .catch((err) => expect(err.message).to.equal('stop'));
    return launchServer.firstCall.args[0];
  };

  describe('when unset', () => {
    it('launches the bundled browser without extra options', async () => {
      setEnv(undefined, '["--fingerprint=1"]');
      const options = await launchCDP(ChromiumCDP);

      expect(getStealthChromium()).to.equal(null);
      expect(options.executablePath).to.equal(
        playwright.chromium.executablePath(),
      );
      expect(options).to.not.have.property('headless');
      expect(options.args).to.not.include('--fingerprint=1');
      expect(options.args).to.not.include(hideWebdriver);
    });

    it('stays off with STEALTH_CHROMIUM=false', () => {
      setEnv(undefined, undefined, 'false');
      expect(getStealthChromium()).to.equal(null);
    });

    it('leaves Playwright launches headless', async () => {
      setEnv();
      const options = await launchPlaywright(ChromiumPlaywright);

      expect(options.executablePath).to.equal('/playwright/chromium');
      expect(options.args).to.include('--headless=new');
    });
  });

  describe('with STEALTH_CHROMIUM=true and no path', () => {
    beforeEach(() => setEnv(undefined, '["--lang=pt-BR"]', 'true'));

    it('applies to the bundled browser', async () => {
      const options = await launchCDP(ChromiumCDP);

      expect(options.executablePath).to.equal(
        playwright.chromium.executablePath(),
      );
      expect(options.headless).to.equal(false);
      expect(options.args).to.include.members([hideWebdriver, '--lang=pt-BR']);
      expect(options.ignoreDefaultArgs).to.include.members([
        '--enable-automation',
        '--disable-ipc-flooding-protection',
        '--disable-popup-blocking',
      ]);
      expect(options.defaultViewport).to.equal(null);
    });

    it('keeps the viewport of the client', async () => {
      const defaultViewport = { height: 700, width: 900 };
      const options = await launchCDP(ChromiumCDP, { defaultViewport });
      expect(options.defaultViewport).to.deep.equal(defaultViewport);
    });

    it('applies to Playwright Chromium', async () => {
      const options = await launchPlaywright(ChromiumPlaywright);

      expect(options.executablePath).to.equal('/playwright/chromium');
      expect(options.headless).to.equal(false);
      expect(options.args).to.include.members([hideWebdriver, '--lang=pt-BR']);
      expect(options.ignoreDefaultArgs).to.include('--enable-automation');
    });

    it('keeps the ignoreDefaultArgs of the client', async () => {
      const list = await launchCDP(ChromiumCDP, {
        ignoreDefaultArgs: ['--mute-audio'],
      });
      expect(list.ignoreDefaultArgs).to.include.members([
        '--mute-audio',
        '--enable-automation',
      ]);
      sinon.restore();

      const all = await launchCDP(ChromiumCDP, { ignoreDefaultArgs: true });
      expect(all.ignoreDefaultArgs).to.equal(true);
    });

    it('does not apply to Chrome, Edge or Firefox', async () => {
      for (const Browser of [ChromeCDP, EdgeCDP]) {
        const options = await launchCDP(Browser);
        expect(options).to.not.have.property('headless');
        expect(options.args).to.not.include(hideWebdriver);
        sinon.restore();
      }
      for (const Browser of [
        ChromePlaywright,
        EdgePlaywright,
        FirefoxPlaywright,
      ]) {
        const options = await launchPlaywright(Browser);
        expect(options).to.not.have.property('ignoreDefaultArgs');
        expect(options.args).to.not.include(hideWebdriver);
        sinon.restore();
      }
    });

    it('uses the path when both are set', async () => {
      setEnv(stealthPath, undefined, 'true');
      const options = await launchCDP(ChromiumCDP);
      expect(options.executablePath).to.equal(stealthPath);
      expect(options.args).to.include(hideWebdriver);
    });
  });

  describe('with a path', () => {
    beforeEach(() => setEnv(stealthPath, '["--fingerprint=1","--lang=pt-BR"]'));

    it('launches headful, with client args after the defaults', async () => {
      const options = await launchCDP(ChromiumCDP, {
        args: ['--fingerprint=2'],
      });

      expect(options.executablePath).to.equal(stealthPath);
      expect(options.headless).to.equal(false);
      const args = options.args!;
      expect(args.indexOf('--fingerprint=1')).to.be.greaterThan(-1);
      expect(args.indexOf('--fingerprint=2')).to.be.greaterThan(
        args.indexOf('--fingerprint=1'),
      );
    });

    it('respects an explicit headless value', async () => {
      const options = await launchCDP(ChromiumCDP, { headless: true });
      expect(options.headless).to.equal(true);
    });

    it('respects an explicit headless argument', async () => {
      const options = await launchCDP(ChromiumCDP, {
        args: ['--headless=new'],
      });
      expect(options).to.not.have.property('headless');
    });

    it('applies to Playwright Chromium', async () => {
      const options = await launchPlaywright(ChromiumPlaywright);

      expect(options.executablePath).to.equal(stealthPath);
      expect(options.headless).to.equal(false);
      expect(options.args).to.include('--fingerprint=1');
      expect(options.args).to.not.include('--headless=new');
    });

    it('does not apply to Chrome', async () => {
      const cdp = await launchCDP(ChromeCDP);
      expect(cdp.executablePath).to.not.equal(stealthPath);
      expect(cdp).to.not.have.property('headless');
      expect(cdp.args).to.not.include('--fingerprint=1');

      const pw = await launchPlaywright(ChromePlaywright);
      expect(pw.executablePath).to.not.equal(stealthPath);
      expect(pw.args).to.include('--headless=new');
      expect(pw.args).to.not.include('--fingerprint=1');
    });
  });

  describe('when invalid', () => {
    for (const [name, path, args, message] of [
      ['a missing file', '/does/not/exist', undefined, 'STEALTH_CHROMIUM_PATH'],
      ['a directory', process.cwd(), undefined, 'STEALTH_CHROMIUM_PATH'],
      ['malformed JSON', stealthPath, '[--a]', 'STEALTH_CHROMIUM_ARGS'],
      ['a non-array', stealthPath, '{}', 'STEALTH_CHROMIUM_ARGS'],
      ['non-string args', stealthPath, '[1]', 'STEALTH_CHROMIUM_ARGS'],
    ] as const) {
      it(`refuses to start with ${name}`, async () => {
        const browserless = new Browserless();
        setEnv(path, args);
        const error = await browserless.start().then(
          () => null,
          (err) => err,
        );
        expect(error).to.be.instanceOf(InvalidConfig);
        expect(error.message).to.include(message);
      });
    }
  });
});
