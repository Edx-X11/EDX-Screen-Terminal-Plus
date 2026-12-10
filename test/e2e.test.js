'use strict';
// End-to-end: a real panel, a pretend Paper server, and real HTTPS requests.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const childProcess = require('child_process');
const App = require('../lib/app').App;
const zip = require('../lib/zip');
const helpers = require('./helpers');

const FAKE = path.join(__dirname, 'fake-paper.js');
let app;
let c;
let dir;

function sleep(ms) { return helpers.wait(ms); }
async function until(fn, ms) {
  const end = Date.now() + (ms || 8000);
  while (Date.now() < end) { if (await fn()) return true; await sleep(100); }
  throw new Error('condition not met in time');
}

test('panel starts and first-run setup needs the one-time code', async function () {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edx-e2e-'));
  fs.writeFileSync(path.join(dir, 'server.properties'), 'motd=\u00a76Test \u00a7lServer\nlevel-name=world\nserver-port=25565\nwhite-list=false\nrcon.password=secret\n');
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n');
  fs.writeFileSync(path.join(dir, 'start.bat'), 'java -Xms1G -Xmx2G -jar paper.jar --nogui\n');
  fs.mkdirSync(path.join(dir, 'world', 'datapacks'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'world', 'level.dat'), 'fake');
  fs.writeFileSync(path.join(dir, 'whitelist.json'), '[]');
  fs.writeFileSync(path.join(dir, 'usercache.json'), JSON.stringify([{ name: 'TestPlayer', uuid: '00000000-0000-4000-8000-000000000001' }]));
  app = new App(dir, { port: 0, host: '127.0.0.1' });
  app.config.update('server', { command: [process.execPath, FAKE] });
  const port = await app.start();
  c = helpers.client(port);
  let r = await c.get('/api/state');
  assert.strictEqual(r.json.needsSetup, true);
  assert.strictEqual(r.json.title, 'Test Server');
  r = await c.post('/api/setup', { code: 'BADCODE1', username: 'Matt', password: 'correct horse battery' });
  assert.strictEqual(r.status, 403);
  r = await c.post('/api/setup', { code: app.auth.setupCode, username: 'Matt', password: 'correct horse battery' });
  assert.strictEqual(r.status, 200);
  r = await c.post('/api/setup', { code: 'x', username: 'Evil', password: 'correct horse battery' });
  assert.strictEqual(r.status, 409);
});

test('security headers and CSRF are enforced', async function () {
  let r = await c.get('/');
  assert.ok(/default-src 'self'/.test(r.headers['content-security-policy']));
  assert.strictEqual(r.headers['x-frame-options'], 'DENY');
  const token = c.cookie();
  c.setCsrf('wrong');
  r = await c.post('/api/power', { action: 'start' });
  assert.strictEqual(r.status, 403);
  r = await c.get('/api/me');
  c.setCsrf(r.json.csrf);
  assert.ok(token);
  const anon = helpers.client(app.port);
  r = await anon.get('/api/status');
  assert.strictEqual(r.status, 401);
});

test('start, console, odd player names, size, TPS, stop', async function () {
  let r = await c.post('/api/power', { action: 'start' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  await until(function () { return app.proc.state === 'running'; });
  await c.post('/api/console', { command: 'join .Bedrock_Steve' });
  await c.post('/api/console', { command: '/join null' });
  await until(function () { return app.proc.players.size === 2; });
  r = await c.post('/api/players', { action: 'scale', name: '.Bedrock_Steve', value: 0.25 });
  assert.strictEqual(r.json.command, 'attribute .Bedrock_Steve minecraft:scale base set 0.25');
  r = await c.post('/api/players', { action: 'op', name: '@a' });
  assert.strictEqual(r.status, 400);
  r = await c.post('/api/console', { command: 'say hi\nop everyone' });
  assert.strictEqual(r.status, 400);
  await c.post('/api/console', { command: 'tps' });
  await until(function () { return app.proc.perf && app.proc.perf.tps; });
  r = await c.get('/api/status');
  assert.deepStrictEqual(r.json.server.players.map(function (p) { return p.name; }).sort(), ['.Bedrock_Steve', 'null']);
  assert.ok(/Paper/.test(r.json.server.version));
  // Paper 26.x with a plugin that rewords joins ("System chat: Overworld | X joined the game"),
  // plus chat that only looks like a join
  await c.post('/api/console', { command: 'join26 TestPlayer' });
  await c.post('/api/console', { command: 'chatjoin Prankster Herobrine' });
  await until(function () { return app.proc.players.has('TestPlayer'); });
  await sleep(300);
  assert.ok(!app.proc.players.has('Herobrine'), 'chat must not count as a join');
  assert.ok(!app.proc.players.has('Overworld'));
  await c.post('/api/console', { command: 'prompty' });
  await until(function () { return app.proc.players.has('Prompty_Player') && app.proc.perf.tps[0] === 19.5; });
  const shown = app.proc.lines.filter(function (l) { return /Prompty_Player joined/.test(l.text); })[0];
  assert.ok(shown && /^\[/.test(shown.text), 'the prompt is removed from the shown line: ' + JSON.stringify(shown && shown.text));
  await c.post('/api/console', { command: 'leave Prompty_Player' });
  // Every command the server knows, read with /help (plugins that register in code included)
  r = await c.post('/api/commands/scan', {});
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const scanned = r.json.commands.filter(function (x) { return x.fromServer; }).map(function (x) { return x.name; });
  assert.ok(scanned.indexOf('secretplugin') >= 0 && scanned.indexOf('ajleaderboards') >= 0, JSON.stringify(scanned));
  assert.ok(scanned.indexOf('minecraft:help') < 0 && scanned.indexOf('advancement') < 0, 'namespaced and known commands are not added twice');
  assert.strictEqual(r.json.commands.filter(function (x) { return x.name === 'secretplugin'; })[0].description, 'Opens the secret menu.');
  assert.ok(r.json.scannedAt);
  r = await c.get('/api/commands');
  assert.ok(r.json.commands.some(function (x) { return x.name === 'secretplugin'; }), 'remembered after the scan');
  await c.post('/api/console', { command: 'quit26 TestPlayer' });
  await until(function () { return !app.proc.players.has('TestPlayer'); });
  r = await c.get('/api/players');
  assert.deepStrictEqual(r.json.online.map(function (p) { return p.name; }).sort(), ['.Bedrock_Steve', 'null']);
  r = await c.post('/api/power', { action: 'stop' });
  await until(function () { return app.proc.state === 'stopped'; });
});

test('a server whose lines start with the "> " prompt still reaches RUNNING', async function () {
  process.env.FAKE_PROMPT = '1';
  try {
    await c.post('/api/power', { action: 'start' });
    await until(function () { return app.proc.state === 'running'; }, 5000);
  } finally {
    delete process.env.FAKE_PROMPT;
  }
  await c.post('/api/power', { action: 'stop' });
  await until(function () { return app.proc.state === 'stopped'; });
});

test('crash triggers auto-restart', async function () {
  await c.post('/api/power', { action: 'start' });
  await until(function () { return app.proc.state === 'running'; });
  await c.post('/api/console', { command: 'crash' });
  await until(function () { return app.proc.state === 'crashed'; }, 5000);
  await until(function () { return app.proc.state === 'running'; }, 15000);
  await c.post('/api/power', { action: 'stop' });
  await until(function () { return app.proc.state === 'stopped'; });
});

test('players while stopped edit the files', async function () {
  let r = await c.post('/api/players', { action: 'whitelist-add', name: 'TestPlayer' });
  assert.strictEqual(r.json.via, 'file');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'whitelist.json'), 'utf8'))[0].uuid, '00000000-0000-4000-8000-000000000001');
  r = await c.post('/api/players', { action: 'whitelist-on', name: '' });
  assert.ok(/white-list=true/.test(fs.readFileSync(path.join(dir, 'server.properties'), 'utf8')));
});

test('files: sandbox, private folder, upload, edit, YAML check', async function () {
  let r = await c.get('/api/files?path=/');
  assert.ok(r.json.entries.some(function (e) { return e.name === 'world'; }));
  assert.ok(!r.json.entries.some(function (e) { return e.name === '.edx-terminal'; }));
  r = await c.get('/api/files/read?path=' + encodeURIComponent('/.edx-terminal/users.json'));
  assert.strictEqual(r.status, 403);
  r = await c.get('/api/files/read?path=' + encodeURIComponent('/../../etc/hosts'));
  assert.strictEqual(r.status, 400);
  r = await c.get('/api/files/read?path=' + encodeURIComponent('/.EDX-TERMINAL/users.json'));
  assert.strictEqual(r.status, 403);
  r = await c.req('PUT', '/api/files/upload?dir=/plugins&name=' + encodeURIComponent('My Plugin.jar'), undefined, Buffer.from('PK\u0003\u0004fake'));
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  r = await c.req('PUT', '/api/files/upload?dir=/&name=' + encodeURIComponent('../escape.txt'), undefined, Buffer.from('x'));
  assert.ok(!fs.existsSync(path.join(dir, '..', 'escape.txt')));
  r = await c.put('/api/files/write', { path: '/plugins/Essentials/kits.yml', text: 'kits:\n   a:\n    delay: 1\n  b:\n    delay: 2\n' });
  assert.strictEqual(r.json.ok, false);
  assert.strictEqual(r.json.problems[0].line, 4);
  r = await c.put('/api/files/write', { path: '/plugins/Essentials/kits.yml', text: 'kits:\n  a:\n    delay: 1\n' });
  assert.strictEqual(r.json.ok, true);
  r = await c.get('/api/files/read?path=/plugins/Essentials/kits.yml');
  assert.ok(/delay: 1/.test(r.json.text));
});

test('folder zip download leaves out the private folder', async function () {
  const r = await c.get('/api/files/zip?path=/');
  assert.strictEqual(r.status, 200);
  const f = path.join(dir, 'dl.zip.tmp');
  fs.writeFileSync(f, r.body);
  assert.ok(zip.readEntry(f, 'world/level.dat'));
  assert.strictEqual(zip.readEntry(f, '.edx-terminal/users.json'), null);
  fs.unlinkSync(f);
});

test('share links work without login and expire', async function () {
  let r = await c.post('/api/shares', { path: '/', hours: 1 });
  const anon = helpers.client(app.port);
  let page = await anon.get('/s/' + r.json.id + '/');
  assert.strictEqual(page.status, 200);
  assert.ok(!/edx-terminal/i.test(page.body.toString()) || !/\.edx-terminal/.test(page.body.toString()));
  page = await anon.get('/s/' + r.json.id + '/.edx-terminal/users.json');
  assert.notStrictEqual(page.status, 200);
  page = await anon.get('/s/' + r.json.id + '/eula.txt');
  assert.ok(/eula=true/.test(page.body.toString()));
  await c.del('/api/shares/' + r.json.id);
  page = await anon.get('/s/' + r.json.id + '/eula.txt');
  assert.strictEqual(page.status, 404);
});

test('datapack scaffold uses min_format/max_format', async function () {
  const r = await c.post('/api/datapacks/create', { name: 'Test Pack', namespace: 'test_pack' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'world', 'datapacks', 'Test Pack', 'pack.mcmeta'), 'utf8'));
  assert.ok(Array.isArray(meta.pack.min_format));
  assert.strictEqual(meta.pack.pack_format, undefined);
  assert.ok(fs.existsSync(path.join(dir, 'world', 'datapacks', 'Test Pack', 'data', 'minecraft', 'tags', 'function', 'load.json')));
  const bad = await c.post('/api/datapacks/create', { name: 'x', namespace: 'minecraft' });
  assert.strictEqual(bad.status, 400);
});

test('backups make a valid zip of the world', async function () {
  const r = await c.post('/api/backups', { what: 'world' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const f = path.join(dir, 'backups', r.json.file);
  assert.ok(zip.readEntry(f, 'world/level.dat'));
  assert.strictEqual(zip.readEntry(f, 'eula.txt'), null);
});

test('first launch: the Minecraft EULA must be accepted before starting', async function () {
  const saved = app.config.get('server').command;
  app.config.update('server', { command: null });
  app.config.data.server.command = null;
  fs.writeFileSync(path.join(dir, 'eula.txt'), '#eula=true would be a comment\neula=false\n');
  let r = await c.get('/api/status');
  assert.deepStrictEqual([r.json.eula.accepted, r.json.eula.needed], [false, true]);
  assert.strictEqual(r.json.eula.folder, dir);
  r = await c.post('/api/power', { action: 'start' });
  assert.strictEqual(r.status, 400);
  assert.ok(/Accept the Minecraft EULA in your server directory to start the server/.test(r.json.error), r.json.error);
  r = await c.post('/api/eula', { accept: false });
  assert.strictEqual(r.status, 400);
  r = await c.post('/api/eula', { accept: true });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.eula.accepted, true);
  assert.ok(/^eula=true$/m.test(fs.readFileSync(path.join(dir, 'eula.txt'), 'utf8')));
  r = await c.get('/api/status');
  assert.strictEqual(r.json.eula.needed, false);
  app.config.update('server', { command: saved });
  // A custom start command never needs the prompt
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=false\n');
  r = await c.get('/api/status');
  assert.strictEqual(r.json.eula.needed, false);
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n');
});

test('automatic backups: presets, custom hours, separate pruning, skip when unused', async function () {
  let r = await c.get('/api/backups');
  assert.deepStrictEqual(r.json.auto.presets, [5, 10, 24]);
  assert.strictEqual(r.json.auto.settings.hours, 10);
  assert.strictEqual(r.json.auto.settings.enabled, true);
  for (const bad of [{ hours: 0 }, { hours: 169 }, { hours: 2.5 }, { hours: 'x' }, { keep: 0 }, { what: 'disk' }]) {
    r = await c.put('/api/backups/auto', Object.assign({ enabled: true, hours: 5, what: 'world', keep: 2, onlyWhenUsed: true }, bad));
    assert.strictEqual(r.status, 400, JSON.stringify(bad));
  }
  r = await c.put('/api/backups/auto', { enabled: true, hours: 7, what: 'world', keep: 2, onlyWhenUsed: true });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.settings.hours, 7);
  const H = 3600000;
  const now = Date.now();
  // Not due yet
  app.backups.saveAutoState({ last: now - 6 * H });
  assert.strictEqual(await app.backups.autoTick(now), null);
  // Due, but nobody used the server since: skipped, clock reset
  app.backups.used = false;
  app.backups.saveAutoState({ last: now - 8 * H });
  assert.strictEqual(await app.backups.autoTick(now), null);
  assert.strictEqual(app.backups.autoState().last, now);
  // Due and used: makes backup-auto-world-*.zip, three times; only 2 are kept, manual ones untouched
  const manualBefore = app.backups.list().items.filter(function (b) { return !b.auto; }).length;
  for (let i = 0; i < 3; i++) {
    app.backups.used = true;
    app.backups.saveAutoState({ last: now - 8 * H });
    const file = await app.backups.autoTick(now);
    assert.ok(/^backup-auto-world-.+\.zip$/.test(file), String(file));
    assert.ok(zip.readEntry(path.join(dir, 'backups', file), 'world/level.dat'));
    await sleep(1100); // names have a seconds timestamp
  }
  const items = app.backups.list().items;
  assert.strictEqual(items.filter(function (b) { return b.auto; }).length, 2);
  assert.strictEqual(items.filter(function (b) { return !b.auto; }).length, manualBefore);
  r = await c.get('/api/backups');
  assert.ok(r.json.auto.last);
  assert.ok(r.json.auto.next > now);
  // Off means off
  await c.put('/api/backups/auto', { enabled: false, hours: 24, what: 'world', keep: 2, onlyWhenUsed: true });
  app.backups.used = true;
  app.backups.saveAutoState({ last: now - 100 * H });
  assert.strictEqual(await app.backups.autoTick(now), null);
  r = await c.get('/api/backups');
  assert.strictEqual(r.json.auto.next, null);
});

test('settings hide secrets; roles limit access', async function () {
  let r = await c.get('/api/properties');
  assert.notStrictEqual(r.json.properties.find(function (p) { return p.key === 'rcon.password'; }).value, 'secret');
  r = await c.post('/api/users', { name: 'viewer1', password: 'viewer password', role: 'viewer' });
  assert.strictEqual(r.status, 200);
  const v = helpers.client(app.port);
  r = await v.post('/api/login', { username: 'viewer1', password: 'viewer password' });
  assert.strictEqual(r.status, 200);
  r = await v.get('/api/status');
  assert.strictEqual(r.status, 200);
  r = await v.get('/api/files?path=/');
  assert.strictEqual(r.status, 403);
  r = await v.post('/api/power', { action: 'start' });
  assert.strictEqual(r.status, 403);
  r = await v.get('/api/users');
  assert.strictEqual(r.status, 403);
});

test('FTPS works when curl is available', async function () {
  const curl = await new Promise(function (resolve) { childProcess.execFile('curl', ['--version'], function (e) { resolve(!e); }); });
  if (!curl) { console.log('       (curl not found: FTP test skipped)'); return; }
  await c.put('/api/settings', { settings: { ftp: { enabled: true, port: 0, host: '127.0.0.1', passivePortMin: 50200, passivePortMax: 50210, requireTls: true } } });
  await c.put('/api/users/Matt', { ftp: true });
  const base = 'ftp://127.0.0.1:' + app.ftpPort + '/';
  function curlRun(args) {
    return new Promise(function (resolve) {
      childProcess.execFile('curl', ['-sS', '--noproxy', '*', '--max-time', '15', '-k'].concat(args), function (e, out, err) { resolve({ ok: !e, out: String(out), err: String(err) }); });
    });
  }
  let r = await curlRun(['-u', 'Matt:correct horse battery', base]);
  assert.ok(!r.ok, 'plain FTP must be refused');
  r = await curlRun(['--ssl-reqd', '-u', 'Matt:correct horse battery', base]);
  assert.ok(r.ok, r.err);
  assert.ok(/world/.test(r.out));
  assert.ok(!/\.edx-terminal/.test(r.out));
  r = await curlRun(['--ssl-reqd', '-u', 'Matt:correct horse battery', base + 'eula.txt']);
  assert.ok(/eula=true/.test(r.out));
});

test('a new panel window can take over only with the secret in panel.lock', async function () {
  const lock = JSON.parse(fs.readFileSync(app.lockFile(), 'utf8'));
  assert.strictEqual(lock.pid, process.pid);
  assert.strictEqual(lock.port, app.port);
  assert.ok(lock.token && lock.token.length > 30);
  let asked = 0;
  app.onHandover = function () { asked++; };
  let r = await c.post('/api/handover', { token: 'wrong' });
  assert.strictEqual(r.status, 403);
  r = await c.post('/api/handover', {});
  assert.strictEqual(r.status, 403);
  r = await c.post('/api/handover', { token: lock.token });
  assert.strictEqual(r.status, 200);
  await new Promise(function (res) { setTimeout(res, 300); });
  assert.strictEqual(asked, 1);
  app.onHandover = null;
});

test('panel shuts down cleanly', async function () {
  await app.stop();
  assert.ok(!fs.existsSync(app.lockFile()), 'the lock is removed on exit');
});
