import { accessSync, constants, statSync } from 'fs';
import { InvalidConfig } from '../utils.js';

export interface StealthChromium {
  args: string[];
  path?: string;
}

interface LaunchOptions {
  args?: string[];
  headless?: boolean | 'shell';
  ignoreDefaultArgs?: boolean | string[];
}

// Keeps navigator.webdriver false, which bot checks look at first.
const STEALTH_ARGS = ['--disable-blink-features=AutomationControlled'];
// Switches that Puppeteer and Playwright add and that pages can detect.
const STEALTH_IGNORED_DEFAULT_ARGS = [
  '--enable-automation',
  '--disable-ipc-flooding-protection',
  '--disable-popup-blocking',
];

/**
 * Reads STEALTH_CHROMIUM, STEALTH_CHROMIUM_PATH and STEALTH_CHROMIUM_ARGS.
 * Returns null unless STEALTH_CHROMIUM is "true" or a path is set. Without a
 * path, Playwright's Chromium is used. Throws InvalidConfig when the configured
 * values can't work.
 */
export const getStealthChromium = (): StealthChromium | null => {
  const path = process.env.STEALTH_CHROMIUM_PATH || undefined;
  if (!path && process.env.STEALTH_CHROMIUM !== 'true') return null;

  if (path) {
    try {
      accessSync(path, constants.X_OK);
      if (!statSync(path).isFile()) throw new Error('not a file');
    } catch (err) {
      throw new InvalidConfig(
        `STEALTH_CHROMIUM_PATH "${path}" is not an executable file: ${(err as Error).message}`,
      );
    }
  }

  let args: unknown;
  try {
    args = JSON.parse(process.env.STEALTH_CHROMIUM_ARGS || '[]');
  } catch (err) {
    throw new InvalidConfig(
      `STEALTH_CHROMIUM_ARGS is not valid JSON: ${(err as Error).message}`,
    );
  }
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string')) {
    throw new InvalidConfig(
      'STEALTH_CHROMIUM_ARGS must be a JSON array of strings',
    );
  }

  return { args, path };
};

/**
 * Applies the stealth launch defaults when `executablePath` is the stealth
 * browser, and returns `options` untouched otherwise. The stealth browser is
 * STEALTH_CHROMIUM_PATH if set, else Playwright's Chromium (`isBundled`).
 * Client args go last because Chromium keeps the last value of a repeated
 * switch.
 */
export const withStealthDefaults = <T extends LaunchOptions>(
  options: T,
  executablePath: string,
  isBundled: boolean,
): T => {
  const stealth = getStealthChromium();
  if (!stealth) return options;
  if (stealth.path ? stealth.path !== executablePath : !isBundled) {
    return options;
  }

  const args = [...STEALTH_ARGS, ...stealth.args, ...(options.args ?? [])];
  const hasHeadless =
    options.headless !== undefined ||
    args.some((arg) => arg.startsWith('--headless'));

  return {
    // Puppeteer's 800x600 default doesn't match the window. Clients can set one.
    defaultViewport: null,
    ...options,
    args,
    // `true` already drops every default argument.
    ignoreDefaultArgs: options.ignoreDefaultArgs === true || [
      ...(options.ignoreDefaultArgs || []),
      ...STEALTH_IGNORED_DEFAULT_ARGS,
    ],
    ...(hasHeadless ? {} : { headless: false }),
  };
};
