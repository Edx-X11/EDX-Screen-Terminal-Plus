'use strict';
// A small, dependency-free web framework: routing, JSON, static files, cookies and
// security headers. Express is avoided so the panel runs on Node 12 with no installs.

const fs = require('fs');
const path = require('path');
const util = require('./util');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.yml': 'text/plain; charset=utf-8',
  '.yaml': 'text/plain; charset=utf-8', '.properties': 'text/plain; charset=utf-8', '.jar': 'application/java-archive',
  '.zip': 'application/zip', '.gz': 'application/gzip', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.gif': 'image/gif'
};

function mimeFor(file) { return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'; }

class Router {
  constructor() { this.routes = []; }
  add(method, pattern, opts, handler) {
    if (typeof opts === 'function') { handler = opts; opts = {}; }
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)\*?/g, function (m, k) {
      keys.push(k);
      return m.slice(-1) === '*' ? '(.*)' : '([^/]+)';
    }) + '$');
    this.routes.push({ method: method, re: re, keys: keys, opts: opts, handler: handler });
  }
  match(method, pathname) {
    for (let i = 0; i < this.routes.length; i++) {
      const r = this.routes[i];
      if (r.method !== method && !(r.method === 'GET' && method === 'HEAD')) continue;
      const m = r.re.exec(pathname);
      if (!m) continue;
      const params = {};
      r.keys.forEach(function (k, j) {
        try { params[k] = decodeURIComponent(m[j + 1]); } catch (e) { params[k] = m[j + 1]; }
      });
      return { route: r, params: params };
    }
    return null;
  }
}

function securityHeaders(res, https) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https:; style-src 'self'; " +
    "script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (https) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
}

function sendJson(res, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', data.length);
  res.end(data);
}

function sendText(res, status, text, type) {
  const data = Buffer.from(text);
  res.statusCode = status;
  res.setHeader('Content-Type', type || 'text/plain; charset=utf-8');
  res.setHeader('Content-Length', data.length);
  res.end(data);
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > limit) {
        reject(new util.HttpError(413, 'That request is too big.'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, 1024 * 1024);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch (e) { throw new util.HttpError(400, 'Bad JSON.'); }
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(function (part) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

// Streams a file with Range support (resume, video/audio seeking).
function sendFile(req, res, file, opts) {
  opts = opts || {};
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) return sendJson(res, 404, { error: 'File not found.' });
    const type = opts.type || mimeFor(file);
    res.setHeader('Content-Type', type);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Last-Modified', st.mtime.toUTCString());
    if (opts.download) {
      const name = opts.name || path.basename(file);
      res.setHeader('Content-Disposition', 'attachment; filename="' + name.replace(/[^\x20-\x7e]|"/g, '_') +
        '"; filename*=UTF-8\'\'' + encodeURIComponent(name));
    }
    if (opts.cache) res.setHeader('Cache-Control', opts.cache);
    let start = 0;
    let end = st.size - 1;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && st.size > 0) {
      if (range[1] === '') { start = Math.max(0, st.size - parseInt(range[2], 10)); }
      else {
        start = parseInt(range[1], 10);
        if (range[2] !== '') end = Math.min(end, parseInt(range[2], 10));
      }
      if (start > end || start >= st.size) {
        res.statusCode = 416;
        res.setHeader('Content-Range', 'bytes */' + st.size);
        return res.end();
      }
      res.statusCode = 206;
      res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + st.size);
    } else {
      res.statusCode = 200;
    }
    res.setHeader('Content-Length', st.size === 0 ? 0 : end - start + 1);
    if (req.method === 'HEAD' || st.size === 0) return res.end();
    const stream = fs.createReadStream(file, { start: start, end: end });
    stream.on('error', function () { res.destroy(); });
    stream.pipe(res);
  });
}

function serveStatic(req, res, root, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  try { rel = decodeURIComponent(rel); } catch (e) { return false; }
  const file = path.normalize(path.join(root, rel));
  if (file.indexOf(path.normalize(root + path.sep)) !== 0) return false;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  sendFile(req, res, file, { cache: /\.html$/.test(file) ? 'no-cache' : 'public, max-age=300' });
  return true;
}

function clientIp(req) {
  return String((req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

module.exports = { Router: Router, securityHeaders: securityHeaders, sendJson: sendJson, sendText: sendText,
  readBody: readBody, readJson: readJson, parseCookies: parseCookies, sendFile: sendFile, serveStatic: serveStatic,
  clientIp: clientIp, escapeHtml: escapeHtml, mimeFor: mimeFor };
