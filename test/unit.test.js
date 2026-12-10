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
