'use strict';
// The file manager's sandbox. Every path from a browser, FTP or share link goes through
// resolve(), which keeps it inside the server folder and away from the panel's private
// .edx-terminal folder (accounts, certificates). Symlinks pointing outside are refused.

const fs = require('fs');
const path = require('path');
const util = require('./util');
const DATA_DIR = require('./config').DATA_DIR;

const TEXT_LIMIT = 4 * 1024 * 1024;

class Files {
  constructor(config) {
    this.root = fs.realpathSync(config.serverDir);
    this.config = config;
  }

  // Turns "/plugins/x.yml" (always forward slashes, relative to the server folder)
  // into a real path, or throws.
  resolve(rel, opts) {
    opts = opts || {};
    if (typeof rel !== 'string') rel = '';
    if (/\u0000/.test(rel)) throw new util.HttpError(400, 'Bad path.');
    const clean = rel.replace(/\\/g, '/').split('/').filter(function (p) { return p && p !== '.'; });
    if (clean.some(function (p) { return p === '..'; })) throw new util.HttpError(400, 'Paths can\'t go up out of the server folder.');
    if (clean.length && clean[0].toLowerCase() === DATA_DIR) {
      throw new util.HttpError(403, 'The panel\'s private folder can\'t be opened here.');
    }
    if (process.platform === 'win32' && clean.some(function (p) { return /[<>:"|?*]/.test(p) || /[. ]$/.test(p); })) {
      throw new util.HttpError(400, 'That name isn\'t allowed on Windows.');
    }
    const full = path.join(this.root, clean.join(path.sep));
    // Follow symlinks for the part that exists, and make sure it's still inside.
    let existing = full;
    while (existing !== this.root && !fs.existsSync(existing)) existing = path.dirname(existing);
    let real;
    try { real = fs.realpathSync(existing); } catch (e) { real = existing; }
    if (real !== this.root && real.indexOf(this.root + path.sep) !== 0) {
      throw new util.HttpError(403, 'That path leads outside the server folder.');
    }
    if (opts.mustExist && !fs.existsSync(full)) throw new util.HttpError(404, 'Not found: /' + clean.join('/'));
    return full;
  }

  // True for the panel's private folder (and anything in it).
  isPrivate(full) {
    const r = path.relative(this.root, full).split(path.sep);
    return r[0] && r[0].toLowerCase() === DATA_DIR;
  }

  // For zip.addFolder: leaves out the private folder whatever folder is being zipped.
  skipper(baseFull, extraSkip) {
    const self = this;
    return function (childRel, isDir) {
      if (self.isPrivate(path.join(baseFull, childRel))) return true;
      return extraSkip ? extraSkip(childRel, isDir) : false;
    };
  }

  rel(full) {
    return '/' + path.relative(this.root, full).split(path.sep).join('/');
  }

  list(rel) {
    const dir = this.resolve(rel, { mustExist: true });
    const st = fs.statSync(dir);
    if (!st.isDirectory()) throw new util.HttpError(400, 'That\'s a file, not a folder.');
    const self = this;
    const entries = fs.readdirSync(dir).filter(function (n) {
      return !(dir === self.root && n.toLowerCase() === DATA_DIR);
    }).map(function (n) {
      const full = path.join(dir, n);
      let s;
      try { s = fs.statSync(full); } catch (e) { return { name: n, type: 'broken', size: 0, mtime: 0 }; }
      return { name: n, type: s.isDirectory() ? 'dir' : 'file', size: s.isDirectory() ? 0 : s.size, mtime: s.mtimeMs };
    });
    entries.sort(function (a, b) {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    return { path: this.rel(dir), entries: entries };
  }

  readText(rel) {
    const file = this.resolve(rel, { mustExist: true });
    const st = fs.statSync(file);
    if (!st.isFile()) throw new util.HttpError(400, 'That\'s a folder.');
    if (st.size > TEXT_LIMIT) throw new util.HttpError(413, 'That file is too big to edit here (over 4 MB). Download it instead.');
    const buf = fs.readFileSync(file);
    if (buf.indexOf(0) >= 0) throw new util.HttpError(415, 'That looks like a binary file. Download it instead.');
    return { path: this.rel(file), text: buf.toString('utf8'), mtime: st.mtimeMs };
  }

  writeText(rel, text, expectedMtime) {
    if (typeof text !== 'string') throw new util.HttpError(400, 'Nothing to save.');
    const file = this.resolve(rel);
    if (expectedMtime && fs.existsSync(file) && Math.abs(fs.statSync(file).mtimeMs - expectedMtime) > 1) {
      throw new util.HttpError(409, 'The file changed since you opened it. Reload it, then make your edit again.');
    }
    util.writeFileAtomic(file, text);
    return { path: this.rel(file), mtime: fs.statSync(file).mtimeMs };
  }

  mkdir(rel) {
    const dir = this.resolve(rel);
    if (fs.existsSync(dir)) throw new util.HttpError(409, 'That already exists.');
    util.mkdirp(dir);
  }

  rename(from, to) {
    const a = this.resolve(from, { mustExist: true });
    const b = this.resolve(to);
    if (a === this.root) throw new util.HttpError(400, 'You can\'t move the server folder itself.');
    if (fs.existsSync(b) && a.toLowerCase() !== b.toLowerCase()) throw new util.HttpError(409, 'Something with that name already exists.');
    util.mkdirp(path.dirname(b));
    fs.renameSync(a, b);
  }

  remove(rel) {
    const target = this.resolve(rel, { mustExist: true });
    if (target === this.root) throw new util.HttpError(400, 'You can\'t delete the server folder itself.');
    util.removeRecursive(target);
  }

  // Streams an upload body straight to disk (no size limit in memory).
  upload(req, dirRel, name, overwrite, maxBytes) {
    const self = this;
    const safe = util.sanitizeFileName(name, 'upload');
    const file = this.resolve((dirRel || '/') + '/' + safe);
    if (fs.existsSync(file) && !overwrite) return Promise.reject(new util.HttpError(409, '"' + safe + '" already exists.'));
    const parent = path.dirname(file);
    if (fs.existsSync(parent) && !fs.statSync(parent).isDirectory()) return Promise.reject(new util.HttpError(400, 'That upload folder is a file.'));
    util.mkdirp(parent);
    const tmp = file + '.uploading';
    return new Promise(function (resolve, reject) {
      let size = 0;
      const out = fs.createWriteStream(tmp);
      req.on('data', function (c) {
        size += c.length;
        if (size > maxBytes) { req.destroy(); out.destroy(); fs.unlink(tmp, function () {}); reject(new util.HttpError(413, 'That file is bigger than the upload limit.')); }
      });
      req.on('aborted', function () { out.destroy(); fs.unlink(tmp, function () {}); reject(new util.HttpError(400, 'The upload was cancelled.')); });
      out.on('error', function (e) { reject(e); });
      out.on('finish', function () {
        try {
          if (fs.existsSync(file)) fs.unlinkSync(file);
          fs.renameSync(tmp, file);
          resolve({ path: self.rel(file), size: size });
        } catch (e) { reject(e); }
      });
      req.pipe(out);
    });
  }
}

module.exports = { Files: Files };
