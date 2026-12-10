'use strict';
// HTTPS requests for Paper, Modrinth, Spigot (Spiget) and Mojang, built on Node's https
// module (fetch isn't in Node 12). Follows redirects, caps sizes, and checks hashes.

const fs = require('fs');
const https = require('https');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const URL = require('url').URL;
const util = require('./util');

function request(url, opts) {
  opts = opts || {};
  const maxBytes = opts.maxBytes || 8 * 1024 * 1024;
  const redirects = opts.redirects === undefined ? 5 : opts.redirects;
  return new Promise(function (resolve, reject) {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('Bad URL: ' + url)); }
    if (u.protocol !== 'https:' && !(opts.allowHttp && u.protocol === 'http:')) {
      return reject(new Error('Only https downloads are allowed (' + u.host + ').'));
    }
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request(u, {
      method: 'GET',
      headers: Object.assign({ 'User-Agent': util.USER_AGENT, 'Accept': opts.accept || 'application/json' }, opts.headers || {}),
      timeout: opts.timeoutMs || 20000
    }, function (res) {
      if ([301, 302, 303, 307, 308].indexOf(res.statusCode) >= 0 && res.headers.location) {
        res.resume();
        if (redirects <= 0) return reject(new Error('Too many redirects.'));
        const next = new URL(res.headers.location, u).toString();
        return resolve(request(next, Object.assign({}, opts, { redirects: redirects - 1 })));
      }
      if (opts.stream) return resolve({ res: res, url: u.toString() });
      const chunks = [];
      let size = 0;
      res.on('data', function (c) {
        size += c.length;
        if (size > maxBytes) { req.destroy(new Error('The reply was too big.')); return; }
        chunks.push(c);
      });
      res.on('end', function () {
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), url: u.toString() });
      });
      res.on('error', reject);
    });
    req.on('timeout', function () { req.destroy(new Error('The request timed out.')); });
    req.on('error', reject);
    req.end();
  });
}

async function getJson(url, opts) {
  const r = await request(url, opts);
  if (r.status === 404 || r.status === 204) return null;
  if (r.status < 200 || r.status >= 300) throw new Error(new URL(url).host + ' answered ' + r.status + '.');
  try { return JSON.parse(r.body.toString('utf8')); } catch (e) { throw new Error(new URL(url).host + ' sent a bad reply.'); }
}

// Downloads to dest via a temporary file; checks size and an optional hash
// ({ sha256 | sha512 | sha1 }) before moving it into place.
async function download(url, dest, opts) {
  opts = opts || {};
  const maxBytes = opts.maxBytes || 1024 * 1024 * 1024;
  const got = await request(url, Object.assign({}, opts, { stream: true, accept: '*/*', timeoutMs: 60000 }));
  const res = got.res;
  if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); throw new Error('Download failed (' + res.statusCode + ').'); }
  util.mkdirp(path.dirname(dest));
  const tmp = dest + '.' + crypto.randomBytes(4).toString('hex') + '.part';
  const algos = ['sha512', 'sha256', 'sha1'].filter(function (a) { return opts[a]; });
  const hashes = {};
  algos.forEach(function (a) { hashes[a] = crypto.createHash(a); });
  let size = 0;
  let first = null;
  await new Promise(function (resolve, reject) {
    const out = fs.createWriteStream(tmp);
    res.on('data', function (c) {
      if (!first) first = c.slice(0, 4);
      size += c.length;
      if (size > maxBytes) { res.destroy(new Error('The download was bigger than allowed.')); return; }
      algos.forEach(function (a) { hashes[a].update(c); });
    });
    res.on('error', function (e) { out.destroy(); reject(e); });
    out.on('error', reject);
    out.on('finish', resolve);
    res.pipe(out);
  }).catch(function (e) { try { fs.unlinkSync(tmp); } catch (e2) { /* ignore */ } throw e; });
  for (let i = 0; i < algos.length; i++) {
    const a = algos[i];
    const actual = hashes[a].digest('hex');
    if (actual.toLowerCase() !== String(opts[a]).toLowerCase()) {
      fs.unlinkSync(tmp);
      throw new Error('The download didn\'t match its ' + a.toUpperCase() + ' checksum, so it was thrown away.');
    }
  }
  if (opts.expectZip && !(first && first[0] === 0x50 && first[1] === 0x4b)) {
    fs.unlinkSync(tmp);
    throw new Error('That download isn\'t a .jar file (it may be a web page). Download it by hand instead.');
  }
  fs.renameSync(tmp, dest);
  return { size: size, url: got.url };
}

module.exports = { request: request, getJson: getJson, download: download };
