'use strict';
// Unit tests for the parts that don't need a running panel.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const util = require('../lib/util');
const props = require('../lib/props');
const zip = require('../lib/zip');
const commands = require('../lib/commands');
const config = require('../lib/config');
const auth = require('../lib/auth');
const tlsLib = require('../lib/tls');
const players = require('../lib/players');
const plugins = require('../lib/plugins');
const schedule = require('../lib/schedule');
const ServerProcess = require('../lib/procman').ServerProcess;

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'edx-unit-')); }

test('player names: odd names are fine, abuse is not', function () {
  ['Steve', '.Bedrock_Steve', 'null', 'a', 'x'.repeat(48), '*Floodgate', 'Wolf-1'].forEach(function (n) {
    assert.strictEqual(util.checkPlayerName(n), null, n);
  });
  ['', 'two words', '@a', '@p', 'bad\nline', 'zero\u200bwidth', 'x'.repeat(49), 'rtl\u202eoverride'].forEach(function (n) {
    assert.ok(util.checkPlayerName(n), JSON.stringify(n));
  });
});

test('console commands must be one line', function () {
  assert.strictEqual(util.checkCommand('say hi'), null);
  assert.strictEqual(util.checkCommand('/say hi'), null);
  assert.ok(util.checkCommand('say hi\nop me'));
  assert.ok(util.checkCommand('say hi\rop me'));
  assert.ok(util.checkCommand('   '));
});

test('server.properties keeps comments, order, unicode and escapes', function () {
  const text = '#Minecraft server properties\n#date\nmotd=\u00a78[\u00a72\u00a7lRB\u00a78] \u00a77Co-Op\\n\u00a7a\u2726 Home\nlevel-type=minecraft\\:normal\nwhite-list=true\n';
  const entries = props.parse(text);
  const motd = entries.find(function (e) { return e.key === 'motd'; });
  assert.ok(motd.value.indexOf('\n') > 0, 'newline unescaped');
  assert.strictEqual(entries.find(function (e) { return e.key === 'level-type'; }).value, 'minecraft:normal');
  const out = props.serialize(entries);
  assert.strictEqual(out, text);
});

test('server.properties hides secrets and keeps them when unchanged', function () {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, 'server.properties'), 'rcon.password=hunter2\nmanagement-server-secret=abc\nmax-players=20\n');
  const p = new props.Properties({ serverDir: dir });
  const list = p.list();
  assert.strictEqual(list.find(function (x) { return x.key === 'rcon.password'; }).value, props.HIDDEN);
  p.update({ 'rcon.password': props.HIDDEN, 'max-players': '30' });
  const text = fs.readFileSync(path.join(dir, 'server.properties'), 'utf8');
  assert.ok(/rcon.password=hunter2/.test(text));
  assert.ok(/max-players=30/.test(text));
  assert.throws(function () { p.update({ 'bad\nkey': 'x' }); });
});

test('zip writer output is valid and the reader reads it back', async function () {
  const dir = tmpdir();
  fs.mkdirSync(path.join(dir, 'src', 'sub'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'a.txt'), 'hello');
  const big = crypto.randomBytes(300000);
  fs.writeFileSync(path.join(dir, 'src', 'sub', 'b.bin'), big);
  fs.writeFileSync(path.join(dir, 'src', 'sub', 'plugin.yml'), 'name: Test\nversion: 1.2\n');
  const out = path.join(dir, 'x.zip');
  const w = new zip.ZipWriter(fs.createWriteStream(out));
  await zip.addFolder(w, path.join(dir, 'src'), '', null);
  await w.finish();
  assert.strictEqual(zip.readEntry(out, 'a.txt').data.toString(), 'hello');
  assert.ok(zip.readEntry(out, 'sub/b.bin', 1024 * 1024).data.equals(big));
  assert.strictEqual(zip.readEntry(out, 'missing'), null);
});

test('crc32 matches the standard check value', function () {
  assert.strictEqual(zip.crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('start scripts are imported (Aikar flags, memory, jar)', function () {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, 'start1.bat'), '@echo off\r\njava -Xms6G -Xmx6G -XX:+UseG1GC -XX:MaxGCPauseMillis=200 -jar myserver.jar --nogui\r\npause\r\n');
  const r = config.importStartScript(dir);
  assert.strictEqual(r.jar, 'myserver.jar');
  assert.strictEqual(r.memoryMin, '6G');
  assert.strictEqual(r.memoryMax, '6G');
  assert.deepStrictEqual(r.jvmArgs, ['-XX:+UseG1GC', '-XX:MaxGCPauseMillis=200']);
  assert.deepStrictEqual(r.serverArgs, ['--nogui']);
  fs.writeFileSync(path.join(dir, 'start.sh'), '#!/bin/sh\n"/opt/jdk 25/bin/java" -Xmx4G -jar "paper 26.jar" nogui "$@"\n');
  fs.unlinkSync(path.join(dir, 'start1.bat'));
  const r2 = config.importStartScript(dir);
  assert.strictEqual(r2.java, '/opt/jdk 25/bin/java');
  assert.strictEqual(r2.jar, 'paper 26.jar');
  assert.deepStrictEqual(r2.serverArgs, ['nogui']);
});

test('passwords: scrypt hashes verify, and weak ones are refused', async function () {
  const h = await auth.hashPassword('correct horse battery');
  assert.ok(/^scrypt\$/.test(h));
  assert.strictEqual(await auth.verifyPassword('correct horse battery', h), true);
  assert.strictEqual(await auth.verifyPassword('wrong', h), false);
  assert.ok(auth.checkPassword('short'));
  assert.ok(auth.checkPassword('aaaaaaaaaaaa'));
  assert.strictEqual(auth.checkPassword('a decent passphrase'), null);
});

test('login lockout after repeated failures', async function () {
  const dir = tmpdir();
  const a = new auth.Auth(new config.Config(dir));
  await a.create({ name: 'owner', password: 'a decent passphrase', role: 'owner' });
  for (let i = 0; i < 8; i++) { try { await a.checkLogin('owner', 'nope', '1.2.3.4'); } catch (e) { /* expected */ } }
  await assert.rejects(a.checkLogin('owner', 'a decent passphrase', '1.2.3.4'), /Too many/);
  assert.ok(await a.checkLogin('owner', 'a decent passphrase', '5.6.7.8'));
  a.close();
});

test('certificate numbers use the shortest DER encoding (OpenSSL 3 refuses padding)', function () {
  const tlsLib = require('../lib/tls');
  const hex = function (b) { return tlsLib.derInt(Buffer.from(b)).toString('hex'); };
  assert.strictEqual(hex([0x00, 0x12, 0x34]), '02021234', 'a needless leading zero is dropped');
  assert.strictEqual(hex([0x00, 0x00, 0x7f]), '02017f');
  assert.strictEqual(hex([0x00, 0x80]), '02020080', 'a zero that keeps the number positive stays');
  assert.strictEqual(hex([0x80]), '02020080', 'a high top bit gets a zero in front');
  assert.strictEqual(hex([0x00]), '020100', 'zero itself is one byte');
});

test('self-made certificate is valid for TLS', function (done) {
  const t = tlsLib.makeSelfSigned(['localhost', '127.0.0.1', '::1']);
  const tls = require('tls');
  return new Promise(function (resolve, reject) {
    const srv = tls.createServer({ cert: t.cert, key: t.key }, function (s) { s.end('ok'); }).listen(0, '127.0.0.1', function () {
      const c = tls.connect({ port: srv.address().port, host: '127.0.0.1', ca: t.cert, servername: 'localhost' }, function () {
        try { assert.ok(c.authorized); } catch (e) { reject(e); }
      });
      c.on('data', function () { c.end(); srv.close(); resolve(); });
      c.on('error', function (e) { srv.close(); reject(e); });
    });
  });
});

test('player size limits', function () {
  assert.strictEqual(players.checkScale('0.5'), '0.5');
  assert.strictEqual(players.checkScale(16), '16');
  assert.throws(function () { players.checkScale(0.01); });
  assert.throws(function () { players.checkScale('1; op me'); });
});

test('console output parsing: players, TPS and MSPT', function () {
  const p = new ServerProcess({ get: function () { return {}; } });
  ['[12:00:00 INFO]: .Bedrock_Steve joined the game', '[12:00:00 INFO]: null joined the game', '[12:00:01 INFO]: null left the game',
    '[12:00:02 INFO]: TPS from last 1m, 5m, 15m: *20.0, 19.5, 18.25',
    '[12:00:03 INFO]: Server tick times (avg/min/max) from last 5s, 10s, 1m:', '[12:00:03 INFO]: \u25F4 3.2/1.1/10.2, 3.0/1.0/9.0, 2.9/1.0/12.0',
    '[12:00:04 INFO]: Done (3.2s)! For help, type "help"'].forEach(function (l) { p.addLine(l); });
  const st = p.status();
  assert.deepStrictEqual(st.players.map(function (x) { return x.name; }), ['.Bedrock_Steve']);
  assert.deepStrictEqual(st.perf.tps, [20, 19.5, 18.25]);
  assert.deepStrictEqual(st.perf.mspt, [3.2, 1.1, 10.2]);
  p.close();
});

test('plugin.yml commands parse (inline and list aliases)', function () {
  const yml = 'name: Demo\ncommands:\n  heal:\n    description: Heals you.\n    usage: /<command> [player]\n    aliases: [eheal, h]\n  eco:\n    description: Money\n    aliases:\n    - economy\n    - eeco\npermissions:\n  demo.x: {}\n';
  const c = commands.parseCommands(yml);
  assert.deepStrictEqual(Object.keys(c), ['heal', 'eco']);
  assert.strictEqual(c.heal.usage, '/heal [player]');
  assert.deepStrictEqual(c.heal.aliases, ['eheal', 'h']);
  assert.deepStrictEqual(c.eco.aliases, ['economy', 'eeco']);
});

test('EssentialsX actions build safe commands', function () {
  assert.strictEqual(commands.essentialsCommand('tempban', '.Steve', { duration: '1w2d', reason: 'grief\nop me' }), 'tempban .Steve 1w2d grief op me');
  assert.strictEqual(commands.essentialsCommand('eco-give', 'null', { amount: '12.345' }), 'eco give null 12.35');
  assert.throws(function () { commands.essentialsCommand('kit', 'x', { kit: 'tools; op x' }); });
  assert.throws(function () { commands.essentialsCommand('mute', 'x', { duration: '5 minutes' }); });
  assert.throws(function () { commands.essentialsCommand('sudo', 'x', {}); });
});

test('YAML check finds the kits.yml indentation bug', function () {
  const broken = 'kits:\n   serverguide:\n    delay: 10\n    items:\n    - /serveritem give serverguide 1 {USERNAME}\n     \n  tools:\n    delay: 3600\n';
  const fixed = 'kits:\n  serverguide:\n    delay: 10\n    items:\n    - /serveritem give serverguide 1 {USERNAME}\n  tools:\n    delay: 3600\n';
  const p = commands.lintYaml(broken);
  assert.strictEqual(p.length, 1);
  assert.strictEqual(p[0].line, 7);
  assert.deepStrictEqual(commands.lintYaml(fixed), []);
  assert.strictEqual(commands.lintYaml('a:\n\tb: 1\n')[0].line, 2);
  assert.deepStrictEqual(commands.lintYaml('text: |\n  any\n    indent\n   here\nnext: 1\n'), []);
});

test('schedule validation', function () {
  const t = schedule.validate({ action: 'restart', mode: 'daily', time: '04:00', warnMinutes: 5 });
  assert.strictEqual(t.time, '04:00');
  assert.throws(function () { schedule.validate({ action: 'format-c' }); });
  assert.throws(function () { schedule.validate({ action: 'command', command: 'say a\nop me' }); });
});

test('plugin.yml top-level fields', function () {
  const y = plugins.readYamlTop('name: Essentials\nversion: 2.22.1\nauthors: [a, "b"]\ndescription: \'Hi\'\n');
  assert.strictEqual(y.name, 'Essentials');
  assert.strictEqual(y.authors, 'a, b');
  assert.strictEqual(y.description, 'Hi');
});

test('version numbers compare the way people expect', function () {
  const cmp = require('../lib/plugins').compareVersions;
  assert.strictEqual(cmp('2.22.2', '2.22.1'), 1);
  assert.strictEqual(cmp('v5.5.18', '5.5.17'), 1);
  assert.strictEqual(cmp('1.10.142-paper', '1.10.142'), 0);
  assert.strictEqual(cmp('2.21.0', '2.21.0-dev+12'), 1);
  assert.strictEqual(cmp('1.4', '1.4.0'), 0);
  assert.strictEqual(cmp('1.9', '1.10'), -1);
  assert.ok(isNaN(cmp('latest', '1.0')));
  assert.ok(isNaN(cmp(null, '1.0')));
});

test('update check: Modrinth by hash, SpigotMC by tracked id and by name, datapacks', async function () {
  const { Plugins } = require('../lib/plugins');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edx-upd-'));
  fs.mkdirSync(path.join(dir, 'plugins'));
  fs.mkdirSync(path.join(dir, 'world', 'datapacks', 'local_pack'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'world', 'datapacks', 'local_pack', 'pack.mcmeta'), '{"pack":{"description":"x","min_format":[121,0],"max_format":[121,0]}}');
  const makeZip = async function (file, entries) {
    const chunks = [];
    const sink = new (require('stream').Writable)({ write: function (c, e, cb) { chunks.push(c); cb(); } });
    const w = new zip.ZipWriter(sink);
    for (const name of Object.keys(entries)) await w.addBuffer(name, Buffer.from(entries[name]));
    await w.finish();
    fs.writeFileSync(file, Buffer.concat(chunks));
  };
  const jar = function (file, name, version) {
    return makeZip(path.join(dir, 'plugins', file), { 'plugin.yml': 'name: ' + name + '\nversion: ' + version + '\nmain: x.Y\n' });
  };
  await jar('FromModrinth.jar', 'FromModrinth', '1.0.0');
  await jar('OldModrinth.jar', 'OldModrinth', '3.0.0');
  await jar('Tracked.jar', 'Tracked', '2.0');
  await jar('Essentials.jar', 'Essentials', '2.22.1');
  await jar('Mystery.jar', 'Mystery', '0.1');
  const zipPack = path.join(dir, 'world', 'datapacks', 'terralith.zip');
  await makeZip(zipPack, { 'pack.mcmeta': '{"pack":{"description":"t","min_format":[121,0],"max_format":[121,0]}}' });
  const sha1 = function (f) { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); };
  const H = {
    fresh: sha1(path.join(dir, 'plugins', 'FromModrinth.jar')), old: sha1(path.join(dir, 'plugins', 'OldModrinth.jar')),
    pack: sha1(zipPack)
  };
  const cfg = new config.Config(dir);
  const p = new Plugins(cfg, { current: function () { return { type: 'paper', minecraft: '26.3' }; } });
  p.remember('Tracked.jar', { source: 'spigot', id: 555, version: '2.0' });
  const calls = [];
  p.api = {
    postJson: async function (url, body) {
      calls.push(url);
      if (/version_files\/update$/.test(url)) {
        const r = {};
        if (body.hashes.indexOf(H.fresh) >= 0) r[H.fresh] = { project_id: 'aaa', version_number: '1.0.0', files: [{ primary: true, hashes: { sha1: H.fresh } }] };
        if (body.hashes.indexOf(H.old) >= 0) r[H.old] = { project_id: 'bbb', version_number: '3.1.0', files: [{ primary: true, hashes: { sha1: 'ffff' } }] };
        if (body.hashes.indexOf(H.pack) >= 0) { assert.deepStrictEqual(body.loaders, ['datapack']); r[H.pack] = { project_id: 'ccc', version_number: '2.5.6', files: [{ primary: true, hashes: { sha1: 'eeee' } }] }; }
        return r;
      }
      const k = {};
      if (body.hashes.indexOf(H.fresh) >= 0) k[H.fresh] = { project_id: 'aaa', version_number: '1.0.0' };
      if (body.hashes.indexOf(H.old) >= 0) k[H.old] = { project_id: 'bbb', version_number: '3.0.0' };
      if (body.hashes.indexOf(H.pack) >= 0) k[H.pack] = { project_id: 'ccc', version_number: '2.5.1' };
      return k;
    },
    getJson: async function (url) {
      calls.push(url);
      if (/resources\/555\/versions\/latest/.test(url)) return { name: '2.1' };
      if (/search\/resources\/Essentials/.test(url)) return [{ id: 9089, name: 'EssentialsX' }, { id: 1, name: 'Essentials' }];
      if (/resources\/1\/versions\/latest/.test(url)) return { name: '2.22.2' };
      if (/search\/resources\/Mystery/.test(url)) return [];
      throw new Error('unexpected ' + url);
    }
  };
  const r = await p.checkUpdates('plugins');
  const by = {};
  r.items.forEach(function (it) { by[it.file] = it; });
  assert.deepStrictEqual([by['FromModrinth.jar'].status, by['FromModrinth.jar'].source], ['current', 'modrinth']);
  assert.deepStrictEqual([by['OldModrinth.jar'].status, by['OldModrinth.jar'].latest, by['OldModrinth.jar'].current, by['OldModrinth.jar'].canUpdate], ['update', '3.1.0', '3.0.0', true]);
  assert.deepStrictEqual([by['Tracked.jar'].status, by['Tracked.jar'].source, by['Tracked.jar'].latest, by['Tracked.jar'].canUpdate], ['update', 'spigot', '2.1', true]);
  assert.deepStrictEqual([by['Essentials.jar'].status, by['Essentials.jar'].source, by['Essentials.jar'].canUpdate], ['maybe', 'spigot-name', false]);
  assert.strictEqual(by['Mystery.jar'].status, 'unknown');
  assert.deepStrictEqual(r.updates.map(function (u) { return u.file; }).sort(), ['OldModrinth.jar', 'Tracked.jar']);
  const d = await p.checkUpdates('datapacks');
  const dp = {};
  d.items.forEach(function (it) { dp[it.file] = it; });
  assert.deepStrictEqual([dp['terralith.zip'].status, dp['terralith.zip'].current, dp['terralith.zip'].latest], ['update', '2.5.1', '2.5.6']);
  assert.strictEqual(dp.local_pack.status, 'local');
  // Not "maybe" ones: they need a look at the page first
  await assert.rejects(p.update('Essentials.jar', 'test', 'plugins'), /No update found/);
  // Offline: everything just becomes "can't check", nothing throws
  p.api = { postJson: async function () { throw new Error('offline'); }, getJson: async function () { throw new Error('offline'); } };
  const off = await p.checkUpdates('plugins');
  assert.ok(off.items.every(function (it) { return it.status === 'unknown'; }));
});

// ---- panel updates
function tarOf(files) {
  // A small tar writer for the tests: ustar headers, a GNU long name and a pax path
  const blocks = [];
  const header = function (name, size, type) {
    const h = Buffer.alloc(512);
    h.write(name.slice(0, 100), 0);
    h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
    h.write(size.toString(8).padStart(11, '0') + '\0', 124);
    h.write('00000000000\0', 136);
    h.write('        ', 148);
    h.write(type, 156);
    h.write('ustar\0', 257); h.write('00', 263);
    let sum = 0; for (let i = 0; i < 512; i++) sum += h[i];
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    return h;
  };
  const pad = function (b) { return Buffer.concat([b, Buffer.alloc((512 - (b.length % 512)) % 512)]); };
  blocks.push(header('pax_global_header', 52, 'g'), pad(Buffer.from('52 comment=0123456789abcdef0123456789abcdef01234567\n')));
  Object.keys(files).forEach(function (name) {
    const data = Buffer.from(files[name]);
    if (name.length > 100) {
      const ln = Buffer.from(name + '\0');
      blocks.push(header('././@LongLink', ln.length, 'L'), pad(ln));
    }
    blocks.push(header(name.length > 100 ? name.slice(0, 99) : name, data.length, '0'), pad(data));
  });
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

test('update packages: tar reading, long names, and paths that try to escape', function () {
  const upd = require('../lib/updater');
  const long = 'pkg/' + 'deep/'.repeat(25) + 'file.txt';
  const entries = upd.readTar(tarOf({ 'pkg/a.txt': 'hello', [long]: 'deep' }));
  assert.deepStrictEqual(entries.map(function (e) { return e.name; }), ['pkg/a.txt', long]);
  assert.strictEqual(entries[1].data.toString(), 'deep');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edx-tar-'));
  upd.extract(entries, dir);
  assert.strictEqual(fs.readFileSync(path.join(dir, long), 'utf8'), 'deep');
  assert.throws(function () { upd.extract(upd.readTar(tarOf({ '../evil.txt': 'x' })), dir); }, /bad path/);
  const broken = tarOf({ 'a': 'b' }); broken[1024 + 10] ^= 0xff; // damage the file's header
  assert.throws(function () { upd.readTar(broken); }, /damaged/);
  assert.strictEqual(upd.compareVersions('2.1.0', '2.0.10'), 1);
  assert.strictEqual(upd.compareVersions('v2.1.0', '2.1.0'), 0);
});

test('panel update: checks the checksum, needs the server stopped, swaps files and asks to restart', async function () {
  const upd = require('../lib/updater');
  const ROOT = path.join(__dirname, '..');
  const install = fs.mkdtempSync(path.join(os.tmpdir(), 'edx-install-'));
  const server = fs.mkdtempSync(path.join(os.tmpdir(), 'edx-srv-'));
  const copy = function (from, to) {
    if (fs.statSync(from).isDirectory()) { fs.mkdirSync(to, { recursive: true }); fs.readdirSync(from).forEach(function (n) { copy(path.join(from, n), path.join(to, n)); }); }
    else fs.copyFileSync(from, to);
  };
  ['bin', 'lib', 'public', 'package.json'].forEach(function (i) { copy(path.join(ROOT, i), path.join(install, i)); });
  fs.writeFileSync(path.join(install, 'lib', 'OLD-MARKER'), 'old');
  // The "new version": the same code plus a marker file
  const files = {};
  const walk = function (rel) {
    const full = path.join(ROOT, rel);
    if (fs.statSync(full).isDirectory()) fs.readdirSync(full).forEach(function (n) { walk(rel + '/' + n); });
    else files['EDX-Screen-Terminal-Plus-9.9.9-any-os/' + rel] = fs.readFileSync(full);
  };
  ['bin', 'lib', 'public', 'package.json'].forEach(walk);
  files['EDX-Screen-Terminal-Plus-9.9.9-any-os/lib/NEW-MARKER'] = 'new';
  const pkg = require('zlib').gzipSync(tarOf(files));
  const good = crypto.createHash('sha256').update(pkg).digest('hex');
  let sums = good + '  EDX-Screen-Terminal-Plus-9.9.9-any-os.tar.gz\n';
  const fakeProc = new (require('events'))(); fakeProc.state = 'stopped'; fakeProc.child = null;
  const cfg = new config.Config(server);
  const u = new upd.Updater(cfg, fakeProc, function () {}, { root: install, version: '2.1.0' });
  u.api = {
    getJson: async function (url) {
      assert.ok(/releases\/latest$/.test(url), url);
      return { tag_name: 'v9.9.9', published_at: '2026-12-10T00:00:00Z', body: 'Notes', html_url: 'https://github.com/x',
        assets: [{ name: 'EDX-Screen-Terminal-Plus-9.9.9-any-os.tar.gz', browser_download_url: 'https://dl/pkg' }, { name: 'SHA256SUMS', browser_download_url: 'https://dl/sums' }] };
    },
    getBuffer: async function (url) { return url === 'https://dl/pkg' ? pkg : Buffer.from(sums); }
  };
  const c = await u.check();
  assert.strictEqual(c.available, true);
  assert.strictEqual(c.version, '9.9.9');
  // Server running: refused
  fakeProc.child = {};
  await assert.rejects(u.apply('test'), /Stop the Minecraft server/);
  fakeProc.child = null;
  // Wrong checksum: refused, nothing replaced
  sums = 'ab'.repeat(32) + '  EDX-Screen-Terminal-Plus-9.9.9-any-os.tar.gz\n';
  await assert.rejects(u.apply('test'), /checksum/);
  assert.ok(fs.existsSync(path.join(install, 'lib', 'OLD-MARKER')));
  // Right checksum: installed, old files gone, BUILD.json written, restart asked
  sums = good + '  EDX-Screen-Terminal-Plus-9.9.9-any-os.tar.gz\n';
  let restarted = null;
  u.on('restart', function (r) { restarted = r; });
  const r = await u.apply('test');
  assert.ok(/^\d+\.\d+\.\d+$/.test(r.version), r.version);
  assert.ok(fs.existsSync(path.join(install, 'lib', 'NEW-MARKER')));
  assert.ok(!fs.existsSync(path.join(install, 'lib', 'OLD-MARKER')));
  assert.ok(!fs.readdirSync(install).some(function (n) { return /\.edx-(new|old)$/.test(n); }), 'no leftovers');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(install, 'BUILD.json'), 'utf8')).channel, 'release');
  await new Promise(function (res) { setTimeout(res, 500); });
  assert.ok(restarted && restarted.version === r.version);
  // A git checkout never updates itself
  fs.mkdirSync(path.join(install, '.git'));
  u.last = c;
  await assert.rejects(u.apply('test'), /git pull/);
});

test('panel update: a copy installed by a package manager is left to it', async function () {
  const upd = require('../lib/updater');
  const install = fs.mkdtempSync(path.join(os.tmpdir(), 'edx-pkg-'));
  const server = fs.mkdtempSync(path.join(os.tmpdir(), 'edx-srv-'));
  const fakeProc = new (require('events'))(); fakeProc.state = 'stopped'; fakeProc.child = null;
  const u = new upd.Updater(new config.Config(server), fakeProc, function () {}, { root: install, version: '2.1.0' });
  assert.strictEqual(u.managedBy(), null);
  fs.writeFileSync(path.join(install, 'PACKAGED'), 'pacman (the RBI packages)\n');
  assert.strictEqual(u.managedBy(), 'pacman (the RBI packages)');
  assert.strictEqual(u.info().managedBy, 'pacman (the RBI packages)');
  await assert.rejects(u.apply('test'), function (e) { return e.status === 409 && /pacman \(the RBI packages\)/.test(e.message); });
  fs.writeFileSync(path.join(install, 'PACKAGED'), '');
  assert.strictEqual(u.managedBy(), 'your package manager');
});
