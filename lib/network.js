'use strict';
// Reaching the server from outside without fiddling with the router:
//  - UPnP: asks the home router to forward the game, panel and FTP ports, and reads the
//    public IP from the router itself (no outside "what's my IP" service).
//  - Quick tunnel: if cloudflared is installed, gives the panel a public https address
//    (https://<random>.trycloudflare.com) with no account and no port forwarding.

const dgram = require('dgram');
const http = require('http');
const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');
const URL = require('url').URL;
const util = require('./util');
const sysinfo = require('./sysinfo');

const SSDP_ADDR = '239.255.255.250';
const SERVICES = ['urn:schemas-upnp-org:service:WANIPConnection:2', 'urn:schemas-upnp-org:service:WANIPConnection:1',
  'urn:schemas-upnp-org:service:WANPPPConnection:1'];

function discover(timeoutMs) {
  return new Promise(function (resolve) {
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const found = [];
    let done = false;
    function finish() { if (done) return; done = true; try { sock.close(); } catch (e) { /* ignore */ } resolve(found); }
    sock.on('message', function (msg) {
      const m = /^location:\s*(\S+)/im.exec(msg.toString());
      if (m && found.indexOf(m[1]) < 0) found.push(m[1]);
    });
    sock.on('error', finish);
    sock.bind(0, function () {
      ['urn:schemas-upnp-org:device:InternetGatewayDevice:1', 'urn:schemas-upnp-org:service:WANIPConnection:1'].forEach(function (st) {
        const msg = Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: ' + SSDP_ADDR + ':1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ' + st + '\r\n\r\n');
        sock.send(msg, 0, msg.length, 1900, SSDP_ADDR);
      });
    });
    setTimeout(finish, timeoutMs || 3000);
  });
}

function httpText(url, opts) {
  return new Promise(function (resolve, reject) {
    const u = new URL(url);
    if (u.protocol !== 'http:') return reject(new Error('Router used an unexpected address.'));
    const req = http.request(u, Object.assign({ timeout: 5000 }, opts || {}), function (res) {
      const chunks = [];
      let size = 0;
      res.on('data', function (c) { size += c.length; if (size < 1024 * 1024) chunks.push(c); });
      res.on('end', function () { resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }); });
    });
    req.on('timeout', function () { req.destroy(new Error('The router didn\'t answer.')); });
    req.on('error', reject);
    if (opts && opts.body) req.end(opts.body); else req.end();
  });
}

function xmlEscape(s) { return String(s).replace(/[<>&'"]/g, function (c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]; }); }

class Upnp {
  constructor(log) { this.log = log || function () {}; this.gateway = null; this.mappings = []; }

  async findGateway() {
    if (this.gateway) return this.gateway;
    const locations = await discover(3000);
    for (let i = 0; i < locations.length; i++) {
      try {
        const desc = await httpText(locations[i]);
        for (let j = 0; j < SERVICES.length; j++) {
          const re = new RegExp('<serviceType>' + SERVICES[j].replace(/[.:]/g, '\\$&') + '</serviceType>[\\s\\S]*?<controlURL>([^<]+)</controlURL>');
          const m = re.exec(desc.body);
          if (m) {
            const name = (/<friendlyName>([^<]*)<\/friendlyName>/.exec(desc.body) || [])[1] || 'Router';
            this.gateway = { control: new URL(m[1], locations[i]).toString(), service: SERVICES[j], name: name };
            return this.gateway;
          }
        }
      } catch (e) { /* try the next one */ }
    }
    throw new util.HttpError(404, 'No UPnP router found. Turn on UPnP in your router\'s settings, or forward the ports by hand.');
  }

  async soap(action, args) {
    const gw = await this.findGateway();
    const body = '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" ' +
      's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:' + action + ' xmlns:u="' + gw.service + '">' +
      Object.keys(args || {}).map(function (k) { return '<' + k + '>' + xmlEscape(args[k]) + '</' + k + '>'; }).join('') +
      '</u:' + action + '></s:Body></s:Envelope>';
    const res = await httpText(gw.control, { method: 'POST', body: body, headers: {
      'Content-Type': 'text/xml; charset="utf-8"', 'SOAPAction': '"' + gw.service + '#' + action + '"', 'Content-Length': Buffer.byteLength(body) } });
    if (res.status !== 200) {
      const code = (/<errorCode>(\d+)<\/errorCode>/.exec(res.body) || [])[1];
      const desc = (/<errorDescription>([^<]*)<\/errorDescription>/.exec(res.body) || [])[1];
      throw new Error('The router refused (' + (code || res.status) + (desc ? ': ' + desc : '') + ').');
    }
    return res.body;
  }

  async publicIp() {
    const body = await this.soap('GetExternalIPAddress', {});
    return (/<NewExternalIPAddress>([^<]*)<\/NewExternalIPAddress>/.exec(body) || [])[1] || null;
  }

  async map(port, protocol, label) {
    const lan = sysinfo.lanAddresses()[0];
    if (!lan) throw new Error('No network address found on this computer.');
    await this.soap('AddPortMapping', {
      NewRemoteHost: '', NewExternalPort: port, NewProtocol: protocol, NewInternalPort: port, NewInternalClient: lan,
      NewEnabled: 1, NewPortMappingDescription: 'EDX Screen Terminal: ' + label, NewLeaseDuration: 0
    });
    if (!this.mappings.some(function (m) { return m.port === port && m.protocol === protocol; })) {
      this.mappings.push({ port: port, protocol: protocol, label: label });
    }
  }

  async unmapAll() {
    const list = this.mappings.slice();
    this.mappings = [];
    for (let i = 0; i < list.length; i++) {
      try { await this.soap('DeletePortMapping', { NewRemoteHost: '', NewExternalPort: list[i].port, NewProtocol: list[i].protocol }); } catch (e) { /* ignore */ }
    }
  }
}

// ---- Cloudflare quick tunnel
function findCloudflared(config) {
  const names = process.platform === 'win32' ? ['cloudflared.exe'] : ['cloudflared'];
  const dirs = [config.dataPath('bin')].concat(String(process.env.PATH || '').split(path.delimiter));
  for (let i = 0; i < dirs.length; i++) {
    for (let j = 0; j < names.length; j++) {
      const p = path.join(dirs[i], names[j]);
      try { if (fs.statSync(p).isFile()) return p; } catch (e) { /* keep looking */ }
    }
  }
  return null;
}

class Tunnel {
  constructor(config, log) { this.config = config; this.log = log || function () {}; this.child = null; this.url = null; this.lines = []; }

  status() { return { running: !!this.child, url: this.url, available: !!findCloudflared(this.config), recent: this.lines.slice(-8) }; }

  start(localUrl) {
    if (this.child) return this.status();
    const bin = findCloudflared(this.config);
    if (!bin) throw new util.HttpError(404, 'cloudflared isn\'t installed. Get it from Cloudflare\'s downloads page, or put it in .edx-terminal/bin.');
    const self = this;
    this.url = null;
    this.lines = [];
    const args = ['tunnel', '--no-autoupdate', '--url', localUrl];
    if (/^https:/.test(localUrl)) args.push('--no-tls-verify');
    const child = childProcess.spawn(bin, args, { windowsHide: true });
    this.child = child;
    function onData(d) {
      String(d).split(/\r?\n/).forEach(function (l) {
        if (!l.trim()) return;
        self.lines.push(l.replace(/^\S+\s+/, '').slice(0, 300));
        if (self.lines.length > 50) self.lines.shift();
        const m = /(https:\/\/[a-z0-9-]+\.trycloudflare\.com)/.exec(l);
        if (m && !self.url) { self.url = m[1]; self.log('quick tunnel up', { url: self.url }); }
      });
    }
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', function (e) { self.lines.push('Couldn\'t start cloudflared: ' + e.message); self.child = null; });
    child.on('exit', function () { if (self.child === child) { self.child = null; self.url = null; } });
    return this.status();
  }

  stop() { if (this.child) { try { this.child.kill(); } catch (e) { /* ignore */ } } this.child = null; this.url = null; return this.status(); }
}

module.exports = { Upnp: Upnp, Tunnel: Tunnel, discover: discover, findCloudflared: findCloudflared };
