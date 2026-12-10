// Smoke test: every file parses, and the server answers its main routes.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('every JavaScript file parses', () => {
  const files = ['index.js', 'server.js', 'config.js', 'public/terminal.js',
    ...fs.readdirSync(path.join(root, 'middleware')).map((f) => `middleware/${f}`)];
  for (const f of files) {
    execFileSync(process.execPath, ['--check', path.join(root, f)]);
  }
});

test('server serves the terminal page and /data', async () => {
  const app = require('../server');
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(`${base}/`);
    assert.strictEqual(page.status, 200);
    assert.match(await page.text(), /<html/i);

    const data = await fetch(`${base}/data`);
    assert.strictEqual(data.status, 200);
    assert.deepStrictEqual(await data.json(), { message: 'Data from the server' });
  } finally {
    server.close();
  }
});
