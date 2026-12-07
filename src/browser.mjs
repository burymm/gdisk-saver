/**
 * Browser lifecycle (persistent profile) and Google sign-in handling.
 *
 * The browser is started by the tool itself with a debugging port, so that
 * later runs can attach to the still running instance instead of fighting
 * over the profile lock ("Opening in existing browser session").
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { log } from './util.mjs';

const LOGIN_URL = 'https://accounts.google.com/ServiceLogin';

export const DEFAULT_CDP_PORT = 9222;

/** Well known locations of the Chrome binary on every supported platform. */
function chromePaths() {
  if (process.platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ];
  }

  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA
      ? `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`
      : null;
    return [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      local,
    ].filter(Boolean);
  }

  return [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
  ];
}

/** The path of the Chrome binary, or null when Chrome is not installed. */
export function chromeBinary() {
  return chromePaths().find((path) => existsSync(path)) || null;
}

/** Picks the browser channel: installed Google Chrome first, bundled Chromium second. */
export function resolveChannel() {
  return chromeBinary() ? 'chrome' : 'chromium';
}

/** True when the Google Chrome binary is available on this machine. */
export function hasChromeBinary() {
  return chromeBinary() !== null;
}

/** True when a DevTools endpoint already answers on the given port. */
export async function isCdpAlive(port) {
  const hosts = ['localhost', '127.0.0.1', '[::1]'];
  for (const host of hosts) {
    try {
      const response = await fetch(`http://${host}:${port}/json/version`, {
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) return true;
    } catch {
      /* try the next host */
    }
  }
  return false;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connect(port) {
  const browser = await chromium.connectOverCDP(`http://localhost:${port}`);
  const context = browser.contexts()[0] || (await browser.newContext());
  const page = context.pages()[0] || (await context.newPage());
  return { browser, context, page };
}

/**
 * Opens the browser and returns a ready to use context.
 *
 * @param {{profileDir: string, headless?: boolean, channel?: string,
 *          port?: number, cdp?: string|null}} options
 */
export async function openBrowser({
  profileDir,
  headless = false,
  channel = resolveChannel(),
  port = DEFAULT_CDP_PORT,
  cdp = null,
}) {
  // 1) Explicit endpoint given by the user.
  if (cdp) {
    const connection = await connectOverEndpoint(cdp);
    return { ...connection, mode: 'cdp', spawned: false };
  }

  // 2) A Chrome instance started earlier by this tool is still running.
  if (channel === 'chrome' && hasChromeBinary() && (await isCdpAlive(port))) {
    const connection = await connect(port);
    return { ...connection, mode: 'cdp', spawned: false };
  }

  // 3) Start our own Chrome with a debugging port and attach to it.
  const binary = chromeBinary();
  if (channel === 'chrome' && binary) {
    const child = spawn(
      binary,
      [
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-blink-features=AutomationControlled',
        '--disable-session-crashed-bubble',
        '--disable-features=Translate,MediaRouter',
        '--start-maximized',
        'about:blank',
      ],
      { stdio: 'ignore', detached: true },
    );
    child.unref();

    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (await isCdpAlive(port)) break;
      // eslint-disable-next-line no-await-in-loop
      await sleep(500);
    }

    if (!(await isCdpAlive(port))) {
      throw new Error(
        `Could not start Chrome on the debugging port ${port}. ` +
          'The profile is probably locked by another Chrome instance - close it and try again, ' +
          'or use --cdp <url> / --cookies <file>.',
      );
    }

    const connection = await connect(port);
    return { ...connection, mode: 'cdp', spawned: true };
  }

  // 4) Fallback: bundled Chromium started by Playwright itself.
  const context = await chromium.launchPersistentContext(profileDir, {
    channel,
    headless,
    viewport: null,
    acceptDownloads: true,
    ignoreDefaultArgs: ['--enable-automation'],
    args: [
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-blink-features=AutomationControlled',
      '--disable-session-crashed-bubble',
      '--disable-features=Translate,MediaRouter',
      '--start-maximized',
    ],
  });
  const page = context.pages()[0] || (await context.newPage());
  return { context, page, browser: null, mode: 'launch', spawned: false };
}

async function connectOverEndpoint(endpoint) {
  const browser = await chromium.connectOverCDP(endpoint);
  const context = browser.contexts()[0] || (await browser.newContext());
  const page = context.pages()[0] || (await context.newPage());
  return { browser, context, page };
}

/** True when the profile already carries a Google session cookie. */
export async function isSignedIn(context) {
  try {
    const cookies = await context.cookies([
      'https://drive.google.com',
      'https://docs.google.com',
      'https://accounts.google.com',
    ]);
    return cookies.some((cookie) =>
      ['SSID', 'SAPISID', 'APISID', 'SID', '__Secure-3PSID'].includes(cookie.name),
    );
  } catch {
    return false;
  }
}

/**
 * Makes sure the browser is signed in, opening the login page when needed and
 * waiting until the user completes the (possibly 2FA) flow in the browser window.
 */
export async function ensureAuthenticated(
  context,
  page,
  { interactive = true, required = true, openLoginPage = true } = {},
) {
  if (await isSignedIn(context)) {
    log.ok('Google session found in the local profile.');
    return true;
  }

  if (!required) {
    log.warn('No Google session in the local profile (continuing without it).');
    return false;
  }

  if (openLoginPage) {
    log.step('No Google session yet - opening the sign-in page in the browser window.');
    await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
  }

  if (!interactive) {
    throw new Error(
      'Not signed in. Sign in in the browser window, or use --cookies <file> / --cdp <endpoint>.',
    );
  }

  log.info(
    '    Sign in to your Google account in the opened window (2FA and all). ' +
      'The script keeps waiting until the session is ready.',
  );

  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(2000);
    if (await isSignedIn(context)) {
      log.ok('Signed in.');
      return true;
    }
    if (await page.getByText(/may not be secure/i).count()) {
      log.warn('Google shows "This browser or app may not be secure".');
      log.warn('Use --cookies <file> or --cdp <endpoint> as a fallback.');
    }
  }

  throw new Error('Timed out while waiting for the Google sign-in.');
}
