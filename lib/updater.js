'use strict';
// Keeps the panel up to date from GitHub:
//  - channel "release": the newest release (checked against its SHA256SUMS)
//  - channel "main": every change merged into the main branch (newest features, less tested)
//  - channel "off": never checks
// A copy installed by a package manager (a PACKAGED file next to package.json) is left to it.
// Only the panel's own files are replaced (bin, lib, public, launchers). The bundled Node.js,
// your server folder and all settings stay. The panel never updates while the Minecraft server
// is running: with automatic updates on, it waits until the server has been stopped for a while.
// The new version is checked (it must start and report its version) before anything is replaced,
// and the old files are kept so a failed swap is rolled back.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const childProcess = require('child_process');
const EventEmitter = require('events');
const util = require('./util');
const net = require('./net');

const REPO = 'Edx-X11/EDX-Screen-Terminal-Plus';
const API = 'https://api.github.com/repos/' + REPO;
const ITEMS = ['bin', 'lib', 'public', 'package.json', 'README.md', 'LICENSE.md', 'EDX Screen Terminal Plus.cmd', 'Connect to a Panel.cmd', 'edx-screen-terminal.sh'];
const CHANNELS = ['release', 'main', 'off'];

// "2.1.0" vs "2.0.10": 1 if a is newer, -1 if older, 0 if the same.
function compareVersions(a, b) {
  const x = String(a).replace(/^v/, '').split(/[.-]/).map(function (n) { return parseInt(n, 10) || 0; });
  const y = String(b).replace(/^v/, '').split(/[.-]/).map(function (n) { return parseInt(n, 10) || 0; });
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
  }
  return 0;
}

// Reads a .tar (ustar, with GNU long names and pax headers, as made by GNU tar and GitHub).
// Returns [{ name, type: 'file'|'dir', mode, data }].
function readTar(buf) {
  const out = [];
  let off = 0;
  let longName = null;
  let paxPath = null;
  const str = function (b, s, n) { const t = b.slice(s, s + n); const z = t.indexOf(0); return (z >= 0 ? t.slice(0, z) : t).toString('utf8'); };
  while (off + 512 <= buf.length) {
    const h = buf.slice(off, off + 512);
    if (h.every(function (x) { return x === 0; })) break;
    const sum = h.reduce(function (a, x, i) { return a + (i >= 148 && i < 156 ? 32 : x); }, 0);
    if (parseInt(str(h, 148, 8).trim(), 8) !== sum) throw new Error('The download is damaged (bad tar header).');
    let name = str(h, 0, 100);
    const size = parseInt(str(h, 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(h[156] || 48);
    const prefix = str(h, 257, 6).indexOf('ustar') === 0 ? str(h, 345, 155) : '';
    if (prefix) name = prefix + '/' + name;
    const data = buf.slice(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') { longName = data.toString('utf8').replace(/\0+$/, ''); continue; }
    if (type === 'x') {
      const m = /\d+ path=([^\n]*)\n/.exec(data.toString('utf8'));
      paxPath = m ? m[1] : null;
      continue;
    }
    if (type === 'g') continue; // GitHub's global header with the commit id
    if (longName) { name = longName; longName = null; }
    if (paxPath) { name = paxPath; paxPath = null; }
    const mode = parseInt(str(h, 100, 8).trim() || '644', 8);
    if (type === '5') out.push({ name: name.replace(/\/$/, ''), type: 'dir', mode: mode });
    else if (type === '0' || type === '\0' || type === '7') out.push({ name: name, type: 'file', mode: mode, data: data });
    // links and devices are skipped: the panel doesn't ship any
  }
  return out;
}

// Writes tar entries under dir, refusing anything that would land outside it.
function extract(entries, dir) {
  const root = path.resolve(dir);
  entries.forEach(function (e) {
    const target = path.resolve(root, e.name);
    if (target !== root && target.indexOf(root + path.sep) !== 0) throw new Error('The download has a bad path: ' + e.name);
    if (e.type === 'dir') { util.mkdirp(target); return; }
    util.mkdirp(path.dirname(target));
    fs.writeFileSync(target, e.data);
    if (process.platform !== 'win32' && (e.mode & 0o111)) { try { fs.chmodSync(target, 0o755); } catch (err) { /* fine */ } }
  });
}

function copyRecursive(from, to) {
  const st = fs.statSync(from);
  if (st.isDirectory()) {
    util.mkdirp(to);
    fs.readdirSync(from).forEach(function (n) { copyRecursive(path.join(from, n), path.join(to, n)); });
  } else {
    fs.copyFileSync(from, to);
    try { fs.chmodSync(to, st.mode); } catch (e) { /* fine */ }
  }
}

class Updater extends EventEmitter {
  constructor(config, proc, log, opts) {
    super();
    opts = opts || {};
    this.config = config;
    this.proc = proc;
    this.log = log || function () {};
    this.root = opts.root || path.join(__dirname, '..');
    this.version = opts.version || util.VERSION;
    this.api = {
      getJson: function (u) { return net.getJson(u, { headers: { Accept: 'application/vnd.github+json' } }); },
      getBuffer: async function (u) {
        const r = await net.request(u, { accept: '*/*', maxBytes: 200 * 1024 * 1024, timeoutMs: 120000 });
        if (r.status !== 200) throw new Error('GitHub answered ' + r.status + '.');
        return r.body;
      }
    };
    this.busy = false;
    this.last = null; // last check result
    this.stoppedSince = proc && proc.state === 'stopped' ? Date.now() : 0;
    const self = this;
    if (proc && proc.on) proc.on('state', function (s) { self.stoppedSince = s === 'stopped' ? Date.now() : 0; });
  }

  settings() {
    const u = this.config.get('updates') || {};
    return {
      channel: CHANNELS.indexOf(u.channel) >= 0 ? u.channel : 'release',
      auto: u.auto !== false,
      checkHours: Math.max(1, Math.min(168, parseInt(u.checkHours, 10) || 6))
    };
  }

  setSettings(v) {
    if (!v || CHANNELS.indexOf(v.channel) < 0) throw new util.HttpError(400, 'Pick release, main or off.');
    const hours = parseInt(v.checkHours, 10);
    if (v.checkHours !== undefined && !(hours >= 1 && hours <= 168)) throw new util.HttpError(400, 'Check every 1 to 168 hours.');
    this.config.update('updates', { channel: v.channel, auto: v.auto !== false, checkHours: hours || 6 });
    this.last = null;
    return this.info();
  }

  build() {
    return util.readJson(path.join(this.root, 'BUILD.json'), {}) || {};
  }

  fromGit() {
    return fs.existsSync(path.join(this.root, '.git'));
  }

  // A copy installed by a package manager (pacman, apt...) has a PACKAGED file naming it. That
  // manager owns the files and updates them, so the panel never replaces them itself.
  managedBy() {
    try {
      const v = fs.readFileSync(path.join(this.root, 'PACKAGED'), 'utf8').trim().split(/\r?\n/)[0];
      return v ? v.slice(0, 120) : 'your package manager';
    } catch (e) {
      return null;
    }
  }

  info() {
    const b = this.build();
    return { settings: this.settings(), version: this.version, commit: b.commit || null, channel: b.channel || null,
      fromGit: this.fromGit(), managedBy: this.managedBy(), last: this.last, busy: this.busy, serverRunning: !!(this.proc && this.proc.child) };
  }

  // Asks GitHub what's newest on the chosen channel.
  async check() {
    const s = this.settings();
    const b = this.build();
    let result;
    if (s.channel === 'off') {
      result = { channel: 'off', available: false, checkedAt: Date.now() };
    } else if (s.channel === 'release') {
      const rel = await this.api.getJson(API + '/releases/latest');
      if (!rel || !rel.tag_name) throw new Error('No release found on GitHub.');
      const version = String(rel.tag_name).replace(/^v/, '');
      const asset = (rel.assets || []).find(function (a) { return /-any-os\.tar\.gz$/.test(a.name); });
      const sums = (rel.assets || []).find(function (a) { return a.name === 'SHA256SUMS'; });
      result = { channel: 'release', version: version, date: rel.published_at, notes: String(rel.body || '').slice(0, 4000), url: rel.html_url,
        download: asset ? asset.browser_download_url : null, asset: asset ? asset.name : null, sums: sums ? sums.browser_download_url : null,
        available: compareVersions(version, this.version) > 0 || (compareVersions(version, this.version) === 0 && b.channel === 'main'),
        checkedAt: Date.now() };
      if (result.available && (!result.download || !result.sums)) { result.available = false; result.problem = 'That release has no any-os package or SHA256SUMS.'; }
    } else {
      const c = await this.api.getJson(API + '/commits/main');
      if (!c || !c.sha) throw new Error('Couldn\'t read the main branch from GitHub.');
      result = { channel: 'main', commit: c.sha, date: c.commit && c.commit.committer ? c.commit.committer.date : null,
        notes: c.commit ? String(c.commit.message || '').slice(0, 2000) : '', url: c.html_url,
        download: 'https://codeload.github.com/' + REPO + '/tar.gz/' + c.sha, available: b.commit !== c.sha, checkedAt: Date.now() };
    }
    this.last = result;
    return result;
  }

  // Downloads, checks and installs the newest version, then asks for a restart ('restart' event).
  async apply(who) {
    if (this.busy) throw new util.HttpError(409, 'An update is already running.');
    if (this.fromGit()) throw new util.HttpError(409, 'This copy runs from a git checkout: update it with "git pull" instead.');
    const managed = this.managedBy();
    if (managed) throw new util.HttpError(409, 'This copy was installed by ' + managed + ', which keeps it up to date.');
    if (this.proc && this.proc.child) throw new util.HttpError(409, 'Stop the Minecraft server first. The panel restarts to update, and that would stop the server.');
    this.busy = true;
    const work = this.config.dataPath('update');
    try {
      const target = this.last && this.last.available ? this.last : await this.check();
      if (!target.available) throw new util.HttpError(409, 'You already have the newest version.');
      util.removeRecursive(work);
      util.mkdirp(work);
      const pkg = await this.api.getBuffer(target.download);
      if (target.channel === 'release') {
        const sums = (await this.api.getBuffer(target.sums)).toString('utf8');
        const line = sums.split(/\r?\n/).find(function (l) { return l.trim().split(/\s+\*?/)[1] === target.asset; });
        const want = line ? line.trim().split(/\s+/)[0].toLowerCase() : null;
        const got = crypto.createHash('sha256').update(pkg).digest('hex');
        if (!want || want !== got) throw new Error('The download didn\'t match its SHA-256 checksum, so it wasn\'t installed.');
      }
      const entries = readTar(zlib.gunzipSync(pkg));
      const staged = path.join(work, 'new');
      extract(entries, staged);
      // The package has one top folder (EDX-Screen-Terminal-Plus-<version>-any-os or <repo>-<sha>)
      const tops = fs.readdirSync(staged);
      const src = tops.length === 1 ? path.join(staged, tops[0]) : staged;
      if (!fs.existsSync(path.join(src, 'bin', 'edx-terminal.js')) || !fs.existsSync(path.join(src, 'lib', 'app.js'))) {
        throw new Error('The download doesn\'t look like the panel.');
      }
      // The new version must start and report a version before anything is replaced
      const check = childProcess.spawnSync(process.execPath, [path.join(src, 'bin', 'edx-terminal.js'), '--version'], { encoding: 'utf8', timeout: 30000 });
      const newVersion = String(check.stdout || '').trim();
      if (check.status !== 0 || !/^\d+\.\d+\.\d+/.test(newVersion)) {
        throw new Error('The new version didn\'t start (' + (String(check.stderr || '').trim().split('\n').pop() || 'no output') + '), so it wasn\'t installed.');
      }
      const load = childProcess.spawnSync(process.execPath, ['-e', 'require(process.argv[1])', path.join(src, 'lib', 'app.js')], { encoding: 'utf8', timeout: 30000 });
      if (load.status !== 0) throw new Error('The new version has an error, so it wasn\'t installed: ' + String(load.stderr || '').trim().split('\n').slice(-1)[0]);
      fs.writeFileSync(path.join(src, 'BUILD.json'), JSON.stringify({ version: newVersion, channel: target.channel, commit: target.commit || null,
        installed: new Date().toISOString() }, null, 2) + '\n');
      this.swap(src, ITEMS.concat(['BUILD.json']));
      this.log('panel updated', { by: who, from: this.version, to: newVersion, channel: target.channel, commit: target.commit || null });
      util.removeRecursive(work);
      const self = this;
      setTimeout(function () { self.emit('restart', { version: newVersion }); }, 300);
      return { ok: true, version: newVersion, commit: target.commit || null };
    } catch (e) {
      try { util.removeRecursive(work); } catch (e2) { /* fine */ }
      throw e;
    } finally {
      this.busy = false;
    }
  }

  // Puts the new files in place next to the old ones, then switches them over; on any failure the
  // old files come back.
  swap(src, items) {
    const root = this.root;
    const present = items.filter(function (i) { return fs.existsSync(path.join(src, i)); });
    const done = [];
    try {
      present.forEach(function (i) {
        const nw = path.join(root, i + '.edx-new');
        util.removeRecursive(nw);
        copyRecursive(path.join(src, i), nw);
      });
      present.forEach(function (i) {
        const cur = path.join(root, i);
        const old = path.join(root, i + '.edx-old');
        util.removeRecursive(old);
        if (fs.existsSync(cur)) fs.renameSync(cur, old);
        fs.renameSync(path.join(root, i + '.edx-new'), cur);
        done.push(i);
      });
    } catch (e) {
      done.forEach(function (i) {
        try { util.removeRecursive(path.join(root, i)); fs.renameSync(path.join(root, i + '.edx-old'), path.join(root, i)); } catch (e2) { /* best effort */ }
      });
      present.forEach(function (i) { try { util.removeRecursive(path.join(root, i + '.edx-new')); } catch (e2) { /* fine */ } });
      throw new Error('Couldn\'t replace the panel\'s files (' + e.message + '). Nothing was changed.');
    }
    present.forEach(function (i) { try { util.removeRecursive(path.join(root, i + '.edx-old')); } catch (e) { /* fine */ } });
  }

  // Checks on a timer; with automatic updates on, installs once the server has been stopped for
  // two minutes (so a scheduled restart isn't interrupted).
  start() {
    const self = this;
    const tick = async function () {
      const s = self.settings();
      if (s.channel === 'off' || self.busy || self.fromGit() || self.managedBy()) return;
      try {
        if (!self.last || Date.now() - self.last.checkedAt > s.checkHours * 3600000) await self.check();
        if (s.auto && self.last && self.last.available && self.proc && !self.proc.child && self.stoppedSince && Date.now() - self.stoppedSince > 120000) {
          await self.apply('automatic update');
        }
      } catch (e) {
        self.lastError = e.message;
      }
    };
    this.timer = setInterval(tick, 60000);
    if (this.timer.unref) this.timer.unref();
    const first = setTimeout(tick, 15000);
    if (first.unref) first.unref();
  }

  stop() { clearInterval(this.timer); }
}

module.exports = { Updater: Updater, readTar: readTar, extract: extract, compareVersions: compareVersions, CHANNELS: CHANNELS };
