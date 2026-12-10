'use strict';
// Backups as .zip files in <server>/backups (so they can be downloaded from the file
// manager). While the server runs, saving is paused around the copy so the world on disk
// is consistent, then turned back on.

const fs = require('fs');
const path = require('path');
const util = require('./util');
const zip = require('./zip');

const AUTO_PRESETS = [5, 10, 24];
const AUTO_PREFIX = 'backup-auto-';
const HOUR = 3600000;

// Checks automatic backup settings sent by the panel. Returns the clean values.
function checkAuto(a) {
  if (!a || typeof a !== 'object') throw new util.HttpError(400, 'Bad automatic backup settings.');
  const hours = Number(a.hours);
  if (!isFinite(hours) || Math.floor(hours) !== hours || hours < 1 || hours > 168) throw new util.HttpError(400, 'Back up every 1 to 168 hours (whole hours).');
  const keep = Number(a.keep);
  if (!isFinite(keep) || Math.floor(keep) !== keep || keep < 1 || keep > 200) throw new util.HttpError(400, 'Keep 1 to 200 automatic backups.');
  if (a.what !== 'world' && a.what !== 'full') throw new util.HttpError(400, 'Back up the world or everything.');
  return { enabled: a.enabled === true, hours: hours, what: a.what, keep: keep, onlyWhenUsed: a.onlyWhenUsed !== false };
}

const SKIP_TOP = ['cache', 'libraries', 'versions', 'logs', 'crash-reports', '.paper', '.lss', 'node_modules'];

class Backups {
  constructor(config, proc, files, log) {
    this.config = config;
    this.proc = proc;
    this.files = files;
    this.log = log || function () {};
    this.running = null;
    this.used = false;
    this.autoBusy = false;
    const self = this;
    if (proc && proc.on) proc.on('state', function (st) { if (st === 'running') self.used = true; });
  }

  // ---- automatic backups
  autoSettings() {
    const a = (this.config.get('backups') || {}).auto || {};
    try { return checkAuto(Object.assign({ enabled: true, hours: 10, what: 'world', keep: 10, onlyWhenUsed: true }, a)); } catch (e) {
      return { enabled: true, hours: 10, what: 'world', keep: 10, onlyWhenUsed: true };
    }
  }

  stateFile() { return this.config.dataPath('auto-backup.json'); }
  autoState() { return util.readJson(this.stateFile(), {}) || {}; }
  saveAutoState(st) { try { util.writeJson(this.stateFile(), st); } catch (e) { /* not fatal */ } }

  setAuto(values) {
    const a = checkAuto(values);
    this.config.update('backups', { auto: a });
    return this.autoInfo();
  }

  autoInfo() {
    const a = this.autoSettings();
    const st = this.autoState();
    const base = st.last || st.since || Date.now();
    return { settings: a, presets: AUTO_PRESETS, last: st.lastMade || null, lastError: st.lastError || null,
      next: a.enabled ? base + a.hours * HOUR : null };
  }

  startAuto() {
    const self = this;
    const st = this.autoState();
    if (!st.last && !st.since) { st.since = Date.now(); this.saveAutoState(st); }
    this.autoTimer = setInterval(function () { self.autoTick(Date.now()).catch(function () {}); }, 60000);
    if (this.autoTimer.unref) this.autoTimer.unref();
  }

  stopAuto() { clearInterval(this.autoTimer); }

  // Makes an automatic backup when one is due. Returns the file name, or null.
  async autoTick(now) {
    const a = this.autoSettings();
    if (!a.enabled || this.autoBusy || this.running) return null;
    const st = this.autoState();
    const base = st.last || st.since;
    if (!base) { st.since = now; this.saveAutoState(st); return null; }
    if (now - base < a.hours * HOUR) return null;
    if (this.proc.child) this.used = true;
    if (a.onlyWhenUsed && !this.used) {
      // Nothing changed since the last backup: don't fill the disk with copies
      st.last = now;
      this.saveAutoState(st);
      return null;
    }
    this.autoBusy = true;
    try {
      const r = await this.create(a.what, 'automatic backup', { auto: true });
      this.used = !!this.proc.child;
      st.last = now; st.lastMade = Date.now(); st.lastError = null;
      this.saveAutoState(st);
      return r.file;
    } catch (e) {
      // Try again in 15 minutes
      st.last = now - a.hours * HOUR + 15 * 60000;
      st.lastError = e.message;
      this.saveAutoState(st);
      if (this.proc.note) this.proc.note('Automatic backup failed: ' + e.message + ' (trying again in 15 minutes)');
      this.log('automatic backup failed', { error: e.message });
      return null;
    } finally {
      this.autoBusy = false;
    }
  }

  dir() {
    const name = util.sanitizeFileName(this.config.get('backups').folder || 'backups', 'backups');
    return path.join(this.config.serverDir, name);
  }

  list() {
    const dir = this.dir();
    if (!fs.existsSync(dir)) return { folder: path.basename(dir), items: [], busy: !!this.running };
    const items = fs.readdirSync(dir).filter(function (n) { return /\.zip$/i.test(n); }).map(function (n) {
      const st = fs.statSync(path.join(dir, n));
      return { file: n, size: st.size, created: st.mtimeMs, auto: n.indexOf(AUTO_PREFIX) === 0 };
    }).sort(function (a, b) { return b.created - a.created; });
    return { folder: path.basename(dir), items: items, busy: !!this.running };
  }

  // what: 'world' (world folders only) or 'full' (whole server minus caches).
  async create(what, who, opts) {
    const auto = !!(opts && opts.auto);
    if (this.running) throw new util.HttpError(409, 'A backup is already running.');
    const self = this;
    this.running = (async function () {
      const dir = self.dir();
      util.mkdirp(dir);
      const name = (auto ? AUTO_PREFIX : 'backup-') + (what === 'full' ? 'full' : 'world') + '-' + util.stamp() + '.zip';
      const tmp = path.join(dir, name + '.part');
      const live = self.proc.child && self.proc.state === 'running';
      if (live) {
        self.proc.send('save-off', 'backup');
        const saved = self.proc.waitFor(/Saved the game|Saved the world|Saving is already turned off|Automatic saving is now disabled/i, 60000).catch(function () {});
        self.proc.send('save-all flush', 'backup');
        await saved;
        await new Promise(function (r) { setTimeout(r, 1500); });
      }
      try {
        const out = fs.createWriteStream(tmp);
        const writer = new zip.ZipWriter(out);
        const root = self.config.serverDir;
        const backupsName = path.basename(dir).toLowerCase();
        const worlds = what === 'full' ? null : self.worldFolders();
        await zip.addFolder(writer, root, '', self.files.skipper(root, function (rel, isDir) {
          const top = rel.split('/')[0].toLowerCase();
          if (top === backupsName || SKIP_TOP.indexOf(top) >= 0) return true;
          if (/\.part$|\.uploading$|session\.lock$/i.test(rel)) return true;
          if (worlds && worlds.indexOf(rel.split('/')[0]) < 0) return true;
          return false;
        }));
        await writer.finish();
        fs.renameSync(tmp, path.join(dir, name));
      } catch (e) {
        try { fs.unlinkSync(tmp); } catch (e2) { /* ignore */ }
        throw e;
      } finally {
        if (live && self.proc.child) self.proc.send('save-on', 'backup');
      }
      self.prune(auto);
      self.log('backup made', { file: name, by: who });
      self.proc.note('Backup saved: ' + path.basename(dir) + '/' + name);
      return { file: name };
    })();
    try { return await this.running; } finally { this.running = null; }
  }

  // The world folder plus its _nether and _the_end siblings (Paper/Bukkit layout).
  worldFolders() {
    let level = 'world';
    try {
      const m = /^level-name=(.*)$/m.exec(fs.readFileSync(path.join(this.config.serverDir, 'server.properties'), 'utf8'));
      if (m && m[1].trim()) level = m[1].trim();
    } catch (e) { /* default */ }
    const root = this.config.serverDir;
    return [level, level + '_nether', level + '_the_end'].filter(function (n) { return fs.existsSync(path.join(root, n)); });
  }

  // Manual and automatic backups are counted separately, so automatic ones never push out
  // a backup someone made by hand.
  prune(auto) {
    const keep = auto ? this.autoSettings().keep : Math.max(1, this.config.get('backups').keep || 10);
    const items = this.list().items.filter(function (b) { return (b.file.indexOf(AUTO_PREFIX) === 0) === !!auto; });
    const dir = this.dir();
    items.slice(keep).forEach(function (b) { try { fs.unlinkSync(path.join(dir, b.file)); } catch (e) { /* ignore */ } });
  }

  remove(file) {
    const name = path.basename(String(file || ''));
    const full = path.join(this.dir(), name);
    if (!/\.zip$/i.test(name) || !fs.existsSync(full)) throw new util.HttpError(404, 'No such backup.');
    fs.unlinkSync(full);
  }
}

module.exports = { Backups: Backups, checkAuto: checkAuto, AUTO_PRESETS: AUTO_PRESETS };
