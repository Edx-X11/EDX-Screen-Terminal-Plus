'use strict';
// HTTP file sharing: a secret link to one file or folder that works without logging in,
// until it expires or is deleted. Folders can be browsed or downloaded as a .zip.

const fs = require('fs');
const path = require('path');
const util = require('./util');
const web = require('./web');
const zip = require('./zip');

class Shares {
  constructor(config, files) {
    this.config = config;
    this.files = files;
    this.file = config.dataPath('shares.json');
    this.items = util.readJson(this.file, []);
    this.prune();
  }

  save() { util.writeJson(this.file, this.items, 0o600); }

  prune() {
    const now = Date.now();
    const before = this.items.length;
    this.items = this.items.filter(function (s) { return !s.expires || s.expires > now; });
    if (this.items.length !== before) this.save();
  }

  list() { this.prune(); return this.items.map(function (s) { return Object.assign({}, s); }); }

  create(rel, hours, maxDownloads, who) {
    const full = this.files.resolve(rel, { mustExist: true });
    const h = Number(hours);
    const share = {
      id: util.token(18),
      path: this.files.rel(full),
      isDir: fs.statSync(full).isDirectory(),
      created: Date.now(),
      expires: h > 0 ? Date.now() + Math.min(h, 24 * 365) * 3600 * 1000 : null,
      maxDownloads: maxDownloads > 0 ? Math.floor(maxDownloads) : null,
      downloads: 0,
      by: who
    };
    this.items.push(share);
    this.save();
    return share;
  }

  remove(id) {
    const before = this.items.length;
    this.items = this.items.filter(function (s) { return s.id !== id; });
    if (this.items.length === before) throw new util.HttpError(404, 'No such share link.');
    this.save();
  }

  find(id) {
    this.prune();
    return this.items.find(function (s) { return util.safeEqual(s.id, id); }) || null;
  }

  // Public handler for /s/<id>/<sub path>
  async handle(req, res, id, sub) {
    if (!this.config.get('share').enabled) return web.sendText(res, 404, 'Sharing is turned off.');
    const share = this.find(id);
    if (!share) return web.sendText(res, 404, 'This share link has expired or doesn\'t exist.');
    if (share.maxDownloads && share.downloads >= share.maxDownloads) return web.sendText(res, 410, 'This share link has been used up.');
    let target;
    try {
      const subClean = String(sub || '').replace(/\\/g, '/').split('/').filter(Boolean);
      if (subClean.some(function (p) { return p === '..'; })) throw new util.HttpError(400, 'Bad path.');
      if (!share.isDir && subClean.length) throw new util.HttpError(404, 'Not found.');
      target = this.files.resolve(share.path + '/' + subClean.join('/'), { mustExist: true });
    } catch (e) {
      return web.sendText(res, e.status || 404, e.message);
    }
    const st = fs.statSync(target);
    const url = new (require('url').URL)(req.url, 'http://x');
    if (st.isDirectory() && url.searchParams.get('zip') === '1') {
      this.count(share);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/zip');
      const zname = (path.basename(target) || 'share') + '.zip';
      res.setHeader('Content-Disposition', 'attachment; filename="' + zname.replace(/[^\x20-\x7e]|"/g, '_') + '"');
      const writer = new zip.ZipWriter(res);
      await zip.addFolder(writer, target, '', this.files.skipper(target));
      await writer.finish();
      return;
    }
    if (st.isDirectory()) return this.listing(res, share, target);
    if (req.method !== 'HEAD' && !req.headers.range) this.count(share);
    web.sendFile(req, res, target, { download: url.searchParams.get('view') !== '1', type: url.searchParams.get('view') === '1' ? 'text/plain; charset=utf-8' : undefined });
  }

  count(share) { share.downloads++; this.save(); }

  listing(res, share, dir) {
    const base = '/s/' + encodeURIComponent(share.id);
    const sharedRoot = this.files.resolve(share.path);
    const sub = path.relative(sharedRoot, dir).split(path.sep).filter(Boolean);
    const here = base + (sub.length ? '/' + sub.map(encodeURIComponent).join('/') : '');
    const self = this;
    const names = fs.readdirSync(dir).filter(function (n) { return !self.files.isPrivate(path.join(dir, n)); }).sort();
    const rows = (sub.length ? '<li><a href="' + base + (sub.length > 1 ? '/' + sub.slice(0, -1).map(encodeURIComponent).join('/') : '') + '/">..</a></li>' : '') +
      names.map(function (n) {
        let s;
        try { s = fs.statSync(path.join(dir, n)); } catch (e) { return ''; }
        const href = here + '/' + encodeURIComponent(n) + (s.isDirectory() ? '/' : '');
        return '<li><a href="' + web.escapeHtml(href) + '">' + web.escapeHtml(n) + (s.isDirectory() ? '/' : '') + '</a>' +
          (s.isDirectory() ? '' : ' <span>' + util.formatBytes(s.size) + '</span>') + '</li>';
      }).join('');
    const title = path.basename(dir) || 'Shared files';
    const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + web.escapeHtml(title) + '</title><link rel="stylesheet" href="/share.css"></head><body><main>' +
      '<h1>&#9608; ' + web.escapeHtml(title) + '</h1><p>Shared with E_DX SCREEN TERMINAL PLUS' +
      (share.expires ? ' &middot; expires ' + web.escapeHtml(new Date(share.expires).toUTCString()) : '') + '</p>' +
      '<p><a class="btn" href="' + web.escapeHtml(here) + '/?zip=1">Download everything as .zip</a></p><ul>' + rows + '</ul></main></body></html>';
    web.sendText(res, 200, html, 'text/html; charset=utf-8');
  }
}

module.exports = { Shares: Shares };
