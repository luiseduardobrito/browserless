import { accessSync, constants, statSync } from 'fs';
import { InvalidConfig } from '../utils.js';

export interface StealthChromium {
  args: string[];
  path: string;
}

interface LaunchOptions {
  args?: string[];
  headless?: boolean | 'shell';
}

/**
 * Reads STEALTH_CHROMIUM_PATH and STEALTH_CHROMIUM_ARGS. Returns null when no
 * path is set, in which case the args are ignored and Playwright's Chromium is
 * used. Throws InvalidConfig when the configured values can't work.
 */
export const getStealthChromium = (): StealthChromium | null => {
  const path = process.env.STEALTH_CHROMIUM_PATH;
  if (!path) return null;

  try {
    accessSync(path, constants.X_OK);
    if (!statSync(path).isFile()) throw new Error('not a file');
  } catch (err) {
    throw new InvalidConfig(
      `STEALTH_CHROMIUM_PATH "${path}" is not an executable file: ${(err as Error).message}`,
    );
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
 * browser, and returns `options` untouched for any other executable. Client
 * args go last because Chromium keeps the last value of a repeated switch.
 */
export const withStealthDefaults = <T extends LaunchOptions>(
  options: T,
  executablePath: string,
): T => {
  const stealth = getStealthChromium();
  if (!stealth || stealth.path !== executablePath) return options;

  const args = [...stealth.args, ...(options.args ?? [])];
  const hasHeadless =
    options.headless !== undefined ||
    args.some((arg) => arg.startsWith('--headless'));

  return { ...options, args, ...(hasHeadless ? {} : { headless: false }) };
};
