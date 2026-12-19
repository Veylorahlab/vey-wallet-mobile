// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause
//
// Renders the main screens of the demo build (in-memory stand-in wallet, no keys,
// no network) at a phone viewport and writes PNGs to docs/screens.
//   npm run build:demo && npm run screens
// Set CHROME to the browser binary if it is not found automatically.

import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = fileURLToPath(new URL('.', import.meta.url));
const dist = resolve(here, '../dist-demo');
const out = resolve(here, '../../docs/screens');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

const server = createServer((req, res) => {
  const path = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = existsSync(path) && !path.endsWith('/') ? path : join(dist, 'index.html');
  if (!file.startsWith(dist)) return res.writeHead(403).end();
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const chrome = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
mkdirSync(out, { recursive: true });

const failures = [];
async function shot(name, query, steps = async () => {}) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`${name}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && failures.push(`${name}: ${m.text()}`));
  await page.goto(base + '?' + query);
  await page.waitForSelector('.topbar');
  await steps(page);
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(out, name + '.png') });
  await page.close();
  console.log('wrote', name);
}

await shot('01-welcome', 'scene=welcome');
await shot('02-backup-warning', 'scene=seed');
await shot('03-recovery-phrase', 'scene=seed', (p) => p.getByText('I am ready to write them down').click());
await shot('04-unlock', 'scene=locked');
await shot('05-receive', 'scene=receive');
await shot('06-send', 'scene=send', async (p) => {
  await p.getByTestId('send-address').fill(await p.evaluate(() => 'Vy' + '3'.repeat(93)));
  await p.getByTestId('send-amount').fill('1.25');
});
await shot('07-send-confirm', 'scene=send', async (p) => {
  await p.getByTestId('send-address').fill('Vy' + '3'.repeat(93));
  await p.getByTestId('send-amount').fill('1.25');
  await p.getByTestId('send-review').click();
  await p.getByTestId('confirm-send').waitFor();
});
await shot('08-transactions', 'scene=transactions');
await shot('09-contacts', 'scene=contacts');
await shot('10-settings-nodes', 'scene=settings');
await shot('11-first-run-no-node', 'scene=settings&node=0&seeded=0');

await browser.close();
server.close();
if (failures.length) {
  console.error('Page errors:\n' + failures.join('\n'));
  process.exit(1);
}
