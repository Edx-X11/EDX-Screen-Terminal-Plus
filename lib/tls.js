'use strict';
// HTTPS (and FTPS) certificate. If you give the panel a real certificate (for example
// from Let's Encrypt) it uses that; otherwise it makes its own self-signed one, in pure
// Node.js so no OpenSSL is needed (Windows 7 doesn't ship it). Browsers will warn about a
// self-made certificate once; the connection is still encrypted.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const net = require('net');
const util = require('./util');

// ---- tiny DER (ASN.1) writer
function len(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  while (n > 0) { bytes.unshift(n & 0xff); n = n >> 8; }
  return Buffer.from([0x80 | bytes.length].concat(bytes));
}
function tlv(tag, body) { return Buffer.concat([Buffer.from([tag]), len(body.length), body]); }
function seq() { return tlv(0x30, Buffer.concat(Array.prototype.slice.call(arguments))); }
function set() { return tlv(0x31, Buffer.concat(Array.prototype.slice.call(arguments))); }
// DER INTEGER: the shortest encoding. A leading zero byte is only allowed when the next byte has
// its top bit set; OpenSSL 3 rejects anything else ("illegal padding").
function int(buf) {
  let i = 0;
  while (i < buf.length - 1 && buf[i] === 0 && !(buf[i + 1] & 0x80)) i++;
  buf = buf.slice(i);
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0]), buf]);
  return tlv(0x02, buf);
}
function oid(dotted) {
  const p = dotted.split('.').map(Number);
  const out = [40 * p[0] + p[1]];
  p.slice(2).forEach(function (v) {
    const stack = [v & 0x7f];
    v = Math.floor(v / 128);
    while (v > 0) { stack.unshift((v & 0x7f) | 0x80); v = Math.floor(v / 128); }
    Array.prototype.push.apply(out, stack);
  });
  return tlv(0x06, Buffer.from(out));
}
function utf8(s) { return tlv(0x0c, Buffer.from(s, 'utf8')); }
function utcTime(d) {
  const s = d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z';
  return tlv(0x17, Buffer.from(s, 'ascii'));
}
function bitString(buf) { return tlv(0x03, Buffer.concat([Buffer.from([0]), buf])); }
function octet(buf) { return tlv(0x04, buf); }
function ctx(n, body, constructed) { return tlv((constructed ? 0xa0 : 0x80) | n, body); }

function name(cn) {
  return seq(set(seq(oid('2.5.4.3'), utf8(cn))), set(seq(oid('2.5.4.10'), utf8('EDX_X11'))));
}

function ipBytes(ip) {
  if (net.isIPv4(ip)) return Buffer.from(ip.split('.').map(Number));
  if (net.isIPv6(ip)) {
    // expand :: then pack 8 groups
    const halves = ip.split('::');
    const head = halves[0] ? halves[0].split(':') : [];
    const tail = halves.length > 1 && halves[1] ? halves[1].split(':') : [];
    const groups = head.concat(new Array(8 - head.length - tail.length).fill('0'), tail);
    const b = Buffer.alloc(16);
    groups.forEach(function (g, i) { b.writeUInt16BE(parseInt(g || '0', 16), i * 2); });
    return b;
  }
  return null;
}

function makeSelfSigned(hosts) {
  const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spki = keys.publicKey.export({ type: 'spki', format: 'der' });
  const notBefore = new Date(Date.now() - 24 * 3600 * 1000);
  const notAfter = new Date(Date.now() + 5 * 365 * 24 * 3600 * 1000);
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40; // positive and a full 16 bytes

  const san = [];
  hosts.forEach(function (h) {
    const ip = ipBytes(h);
    if (ip) san.push(ctx(7, ip, false));
    else if (h) san.push(ctx(2, Buffer.from(h, 'ascii'), false));
  });
  const sigAlg = seq(oid('1.2.840.113549.1.1.11'), tlv(0x05, Buffer.alloc(0)));
  const extensions = ctx(3, seq(
    seq(oid('2.5.29.17'), octet(seq.apply(null, san))),
    seq(oid('2.5.29.19'), octet(seq())),
    seq(oid('2.5.29.37'), octet(seq(oid('1.3.6.1.5.5.7.3.1'))))
  ), true);
  const subject = name('E_DX SCREEN TERMINAL PLUS');
  const tbs = seq(ctx(0, int(Buffer.from([2])), true), int(serial), sigAlg, subject,
    seq(utcTime(notBefore), utcTime(notAfter)), subject, spki, extensions);
  const signature = crypto.sign('sha256', tbs, keys.privateKey);
  const der = seq(tbs, sigAlg, bitString(signature));
  const pem = '-----BEGIN CERTIFICATE-----\n' +
    der.toString('base64').match(/.{1,64}/g).join('\n') + '\n-----END CERTIFICATE-----\n';
  return { cert: pem, key: keys.privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

function localHosts(extra) {
  const hosts = ['localhost', '127.0.0.1', '::1', os.hostname()];
  const ifaces = os.networkInterfaces();
  Object.keys(ifaces).forEach(function (k) {
    (ifaces[k] || []).forEach(function (a) { if (!a.internal) hosts.push(a.address.split('%')[0]); });
  });
  if (extra) hosts.push(extra);
  return hosts.filter(function (h, i) { return h && hosts.indexOf(h) === i; });
}

// Returns { cert, key, selfSigned, fingerprint }.
function loadOrCreate(config) {
  const panel = config.get('panel');
  if (panel.tlsCert && panel.tlsKey) {
    return finish({ cert: fs.readFileSync(panel.tlsCert, 'utf8'), key: fs.readFileSync(panel.tlsKey, 'utf8'), selfSigned: false });
  }
  const certFile = config.dataPath('tls', 'self-signed-cert.pem');
  const keyFile = config.dataPath('tls', 'self-signed-key.pem');
  const hostsFile = config.dataPath('tls', 'hosts.json');
  const hosts = localHosts(panel.publicHost);
  const saved = util.readJson(hostsFile, []);
  const missing = hosts.some(function (h) { return saved.indexOf(h) < 0; });
  if (fs.existsSync(certFile) && fs.existsSync(keyFile) && !missing) {
    return finish({ cert: fs.readFileSync(certFile, 'utf8'), key: fs.readFileSync(keyFile, 'utf8'), selfSigned: true });
  }
  const made = makeSelfSigned(hosts);
  util.writeFileAtomic(keyFile, made.key, 0o600);
  util.writeFileAtomic(certFile, made.cert);
  util.writeJson(hostsFile, hosts);
  return finish({ cert: made.cert, key: made.key, selfSigned: true });
}

function finish(t) {
  const b64 = t.cert.replace(/-----[^-]+-----|\s/g, '');
  t.fingerprint = crypto.createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex')
    .toUpperCase().match(/.{2}/g).join(':');
  return t;
}

module.exports = { loadOrCreate: loadOrCreate, makeSelfSigned: makeSelfSigned, localHosts: localHosts, derInt: int };
