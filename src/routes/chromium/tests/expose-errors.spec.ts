import { Browserless, Config } from '@browserless.io/browserless';
import { expect } from 'chai';

describe('EXPOSE_ERRORS', () => {
  const original = process.env.EXPOSE_ERRORS;
  let browserless: Browserless;

  beforeEach(async () => {
    const config = new Config();
    config.setToken('browserless');
    browserless = new Browserless({ config });
    await browserless.start();
  });

  afterEach(async () => {
    if (original === undefined) delete process.env.EXPOSE_ERRORS;
    else process.env.EXPOSE_ERRORS = original;
    await browserless.stop();
  });

  const content = async (token = 'browserless') => {
    const res = await fetch(
      `http://localhost:3000/chromium/content?token=${token}`,
      {
        body: JSON.stringify({
          html: '<h1>Hi</h1>',
          waitForSelector: { selector: '#missing', timeout: 100 },
        }),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
      },
    );
    return { status: res.status, text: await res.text() };
  };

  it('hides the cause of a 500 when unset', async () => {
    delete process.env.EXPOSE_ERRORS;
    expect(await content()).to.deep.equal({
      status: 500,
      text: 'Internal Server Error\n',
    });
  });

  it('returns the cause of a 500 when true', async () => {
    process.env.EXPOSE_ERRORS = 'true';
    expect(await content()).to.deep.equal({
      status: 500,
      text: 'TimeoutError: Waiting for selector `#missing` failed\n',
    });
    expect((await content('wrong')).status).to.equal(401);
  });
});
