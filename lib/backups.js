'use strict';
// Backups as .zip files in <server>/backups (so they can be downloaded from the file
// manager). While the server runs, saving is paused around the copy so the world on disk
// is consistent, then turned back on.

const fs = require('fs');
const path = require('path');
const util = require('./util');
const zip = require('./zip');

const SKIP_TOP = ['cache', 'libraries', 'versions', 'logs', 'crash-reports', '.paper', '.lss', 'node_modules'];

class Backups {
  constructor(config, proc, files, log) {
    this.config = config;
    this.proc = proc;
    this.files = files;
    this.log = log || function () {};
    this.running = null;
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
      return { file: n, size: st.size, created: st.mtimeMs };
    }).sort(function (a, b) { return b.created - a.created; });
    return { folder: path.basename(dir), items: items, busy: !!this.running };
  }

  // what: 'world' (world folders only) or 'full' (whole server minus caches).
  async create(what, who) {
    if (this.running) throw new util.HttpError(409, 'A backup is already running.');
    const self = this;
    this.running = (async function () {
      const dir = self.dir();
      util.mkdirp(dir);
      const name = 'backup-' + (what === 'full' ? 'full' : 'world') + '-' + util.stamp() + '.zip';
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
      self.prune();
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

  prune() {
    const keep = Math.max(1, this.config.get('backups').keep || 10);
    const items = this.list().items;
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

module.exports = { Backups: Backups };
