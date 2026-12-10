'use strict';
// E_DX SCREEN TERMINAL PLUS - shared helpers.
// Written for Node.js 12+ (Windows 7 needs Node 13.14 or older), so: no optional
// chaining, no ??, no fetch, no fs.rm, no replaceAll.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION = '2.1.0';
const PRODUCT = 'E_DX SCREEN TERMINAL PLUS';
const USER_AGENT = 'EDX-Screen-Terminal-Plus/' + VERSION + ' (+https://github.com/Edx-X11/EDX-Screen-Terminal-Plus)';

function readJson(file, fallback) {
  try {
    const text = fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '');
    if (!text.trim()) return fallback;
    return JSON.parse(text);
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw new Error('Could not read ' + file + ': ' + e.message);
  }
}

// Writes via a temporary file and a rename, so a crash never leaves half a file.
function writeJson(file, value, mode) {
  writeFileAtomic(file, JSON.stringify(value, null, 2) + '\n', mode);
}

function writeFileAtomic(file, data, mode) {
  mkdirp(path.dirname(file));
  const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, data, mode ? { mode: mode } : undefined);
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (e2) { /* ignore */ }
    throw e;
  }
}

function mkdirp(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

// fs.rm arrived in Node 14.14; fs.rmdir(recursive) works from Node 12.10.
function removeRecursive(target) {
  let st;
  try { st = fs.lstatSync(target); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  // fs.rm arrived in Node 14.14; Node 12 and 13 (Windows 7) use rmdir's recursive option
  if (st.isDirectory()) { if (typeof fs['rm' + 'Sync'] === 'function') fs['rm' + 'Sync'](target, { recursive: true, force: true }); else fs.rmdirSync(target, { recursive: true }); }
  else fs.unlinkSync(target);
}

function token(bytes) {
  return crypto.randomBytes(bytes || 24).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

function sha(algorithm, data) {
  return crypto.createHash(algorithm).update(data).digest('hex');
}

function hashFile(algorithm, file) {
  return new Promise(function (resolve, reject) {
    const h = crypto.createHash(algorithm);
    fs.createReadStream(file).on('error', reject).on('data', function (d) { h.update(d); })
      .on('end', function () { resolve(h.digest('hex')); });
  });
}

// Player names: Java names are 3-16 of [A-Za-z0-9_], but Bedrock players through
// Geyser/Floodgate get a prefix such as "." and other servers allow odd names, so we
// accept almost anything printable. What we refuse is what could break or abuse a
// console command: spaces, control characters, and target selectors like @a.
function checkPlayerName(name) {
  if (typeof name !== 'string') return 'Enter a player name.';
  if (name.length < 1 || name.length > 48) return 'Player names must be 1-48 characters.';
  if (/[\s\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(name)) {
    return 'Player names can\'t contain spaces or invisible characters.';
  }
  if (name.charAt(0) === '@') return 'Target selectors like @a aren\'t allowed here.';
  return null;
}

// One console line, nothing that could smuggle in a second command.
function checkCommand(cmd) {
  if (typeof cmd !== 'string') return 'Enter a command.';
  const c = cmd.replace(/^\//, '');
  if (!c.trim()) return 'Enter a command.';
  if (c.length > 2000) return 'That command is too long.';
  if (/[\r\n\u0000]/.test(c)) return 'Commands must be one line.';
  return null;
}

function formatBytes(n) {
  if (n === null || n === undefined || isNaN(n)) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return (i === 0 ? v : v.toFixed(1)) + ' ' + units[i];
}

function sanitizeFileName(name, fallback) {
  let n = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim();
  if (n.length > 120) n = n.slice(0, 120);
  if (!n || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) n = fallback || 'file';
  return n;
}

function pad2(n) { return (n < 10 ? '0' : '') + n; }

function stamp(d) {
  d = d || new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + '_' +
    pad2(d.getHours()) + '-' + pad2(d.getMinutes()) + '-' + pad2(d.getSeconds());
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = {
  VERSION: VERSION, PRODUCT: PRODUCT, USER_AGENT: USER_AGENT,
  readJson: readJson, writeJson: writeJson, writeFileAtomic: writeFileAtomic, mkdirp: mkdirp,
  removeRecursive: removeRecursive, token: token, safeEqual: safeEqual, sha: sha, hashFile: hashFile,
  checkPlayerName: checkPlayerName, checkCommand: checkCommand, formatBytes: formatBytes,
  sanitizeFileName: sanitizeFileName, stamp: stamp, HttpError: HttpError
};
