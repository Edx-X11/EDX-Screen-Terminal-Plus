'use strict';
// Clicks through the built demo in a real browser, as a visitor would, and fails on any
// page error or missing file. Usage: node tools/check-site.js _site  (needs playwright)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const SITE = path.resolve(process.argv[2] || '_site');
const BASE = process.env.SITE_BASE || '/'; // the path the site is served from: / on mc.etworks.xyz
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json' };

const server = http.createServer(function (req, res) {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.indexOf(BASE) !== 0) { res.writeHead(404); return res.end(); }
  p = path.join(SITE, p.slice(BASE.length));
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!p.startsWith(SITE) || !fs.existsSync(p)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

(async function () {
  await new Promise(function (r) { server.listen(0, '127.0.0.1', r); });
  const root = 'http://127.0.0.1:' + server.address().port + BASE;
  const browser = await chromium.launch();
  const problems = [];
  const ok = function (what) { console.log('ok   ' + what); };
  try {
    for (const size of [{ width: 1366, height: 800 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage({ viewport: size });
      page.on('pageerror', function (e) { problems.push(size.width + 'px page error: ' + e.message); });
      page.on('console', function (m) { if (m.type() === 'error') problems.push(size.width + 'px console: ' + m.text()); });
      page.on('response', function (r) { if (r.status() >= 400) problems.push(size.width + 'px ' + r.status() + ' ' + r.url()); });

      await page.goto(root);
      await page.getByText('Try the live demo').click();
      await page.waitForSelector('text=Log in');
      ok(size.width + 'px: demo opens from the project page');
      const inputs = page.locator('#app input');
      await inputs.nth(0).fill('Visitor');
      await inputs.nth(1).fill('anything');
      await page.click('button:has-text("Log in")');
      await page.waitForSelector('.dialog');
      await page.check('.dialog input[type=checkbox]');
      await page.click('text=Accept and continue');
      await page.waitForSelector('.dialog', { state: 'detached' });
      ok(size.width + 'px: login and the EULA prompt');
      await page.waitForTimeout(800); // let the dashboard refresh
      await page.locator('button[data-action=start]').click();
      await page.waitForSelector('.big.state-running', { timeout: 10000 });
      ok(size.width + 'px: the pretend server starts');
      await page.evaluate(function () { location.hash = '#/console'; });
      const input = page.locator('.console-input input');
      await input.fill('list');
      await input.press('Enter');
      await page.waitForSelector('text=players online', { timeout: 5000 });
      ok(size.width + 'px: console command gets an answer');
      for (const p of ['players', 'files', 'plugins', 'software', 'backups', 'schedules', 'commands', 'settings', 'network', 'shares', 'users', 'audit', 'account', 'dashboard']) {
        await page.evaluate(function (h) { location.hash = '#/' + h; }, p);
        await page.waitForTimeout(700);
        const bad = await page.locator('.toast.bad').count();
        if (bad) problems.push(size.width + 'px #/' + p + ': ' + (await page.locator('.toast.bad').first().textContent()));
        const wide = await page.evaluate(function () { return document.documentElement.scrollWidth; });
        if (wide > size.width + 2) problems.push(size.width + 'px #/' + p + ': page is ' + wide + 'px wide');
      }
      ok(size.width + 'px: every page opens');
      await page.close();
    }
  } catch (e) {
    problems.push('step failed: ' + e.message);
  }
  await browser.close();
  server.close();
  if (problems.length) {
    console.error('\nProblems:\n' + problems.join('\n'));
    process.exit(1);
  }
  console.log('\nThe demo works.');
})();
