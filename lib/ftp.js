'use strict';
// Built-in FTP server for the server folder, with explicit FTPS (AUTH TLS).
// Logins are panel accounts that have FTP turned on; viewers can download, and anyone
// with "files.write" can upload. Passive mode only (works behind home routers).

const net = require('net');
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const util = require('./util');

const IDLE_MS = 15 * 60 * 1000;

function months(i) { return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i]; }
function two(n) { return (n < 10 ? '0' : '') + n; }

function lsLine(name, st) {
  const d = st.mtime;
  const recent = Date.now() - d.getTime() < 180 * 24 * 3600 * 1000;
  const when = months(d.getMonth()) + ' ' + (d.getDate() < 10 ? ' ' : '') + d.getDate() + ' ' +
    (recent ? two(d.getHours()) + ':' + two(d.getMinutes()) : ' ' + d.getFullYear());
  const size = String(st.isDirectory() ? 0 : st.size);
  return (st.isDirectory() ? 'drwxr-xr-x' : '-rw-r--r--') + ' 1 owner group ' +
    new Array(Math.max(1, 13 - size.length)).join(' ') + size + ' ' + when + ' ' + name;
}

function mlsxFacts(name, st) {
  const d = st.mtime;
  const modify = d.getUTCFullYear() + two(d.getUTCMonth() + 1) + two(d.getUTCDate()) +
    two(d.getUTCHours()) + two(d.getUTCMinutes()) + two(d.getUTCSeconds());
  return 'type=' + (st.isDirectory() ? 'dir' : 'file') + ';size=' + (st.isDirectory() ? 0 : st.size) +
    ';modify=' + modify + '; ' + name;
}

class FtpServer {
  constructor(opts) {
    this.config = opts.config;
    this.auth = opts.auth;
    this.files = opts.files;
    this.tlsInfo = opts.tlsInfo;
    this.log = opts.log || function () {};
    this.server = null;
    this.sessions = new Set();
    this.usedPorts = new Set();
    this.secureContext = this.tlsInfo ? tls.createSecureContext({ cert: this.tlsInfo.cert, key: this.tlsInfo.key }) : null;
  }

  start() {
    const c = this.config.get('ftp');
    const self = this;
    return new Promise(function (resolve, reject) {
      self.server = net.createServer(function (socket) { self.sessions.add(new Session(self, socket)); });
      self.server.on('error', reject);
      self.server.listen(c.port, c.host || '0.0.0.0', function () { resolve(self.server.address().port); });
    });
  }

  stop() {
    this.sessions.forEach(function (s) { s.close(); });
    if (this.server) this.server.close();
    this.server = null;
  }

  // Finds a free passive port in the configured range.
  listenPassive(secure) {
    const c = this.config.get('ftp');
    const self = this;
    const ports = [];
    for (let p = c.passivePortMin; p <= c.passivePortMax; p++) if (!self.usedPorts.has(p)) ports.push(p);
    ports.sort(function () { return Math.random() - 0.5; });
    return new Promise(function (resolve, reject) {
      function attempt(i) {
        if (i >= ports.length) return reject(new Error('No free passive ports.'));
        const srv = net.createServer();
        srv.once('error', function () { attempt(i + 1); });
        srv.listen(ports[i], c.host || '0.0.0.0', function () {
          self.usedPorts.add(ports[i]);
          srv.once('close', function () { self.usedPorts.delete(ports[i]); });
          resolve(srv);
        });
      }
      attempt(0);
    });
  }
}

class Session {
  constructor(server, socket) {
    this.srv = server;
    this.socket = socket;
    this.ip = String(socket.remoteAddress || '').replace(/^::ffff:/, '');
    this.cwd = '/';
    this.user = null;
    this.pendingUser = null;
    this.secure = false;
    this.protP = false;
    this.pasv = null;
    this.dataWaiters = [];
    this.dataSocket = null;
    this.rest = 0;
    this.renameFrom = null;
    this.buffer = '';
    this.busy = Promise.resolve();
    this.bind(socket);
    this.reply(220, 'E_DX SCREEN TERMINAL PLUS FTP ready.' + (this.srv.secureContext ? ' Use AUTH TLS (FTPS).' : ''));
  }

  bind(socket) {
    const self = this;
    socket.setEncoding('utf8');
    socket.setTimeout(IDLE_MS, function () { self.reply(421, 'Idle too long, goodbye.'); self.close(); });
    socket.on('data', function (d) { self.onData(d); });
    socket.on('error', function () { self.close(); });
    socket.on('close', function () { self.close(); });
  }

  onData(d) {
    this.buffer += d;
    if (this.buffer.length > 8192) { this.close(); return; }
    let i;
    while ((i = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, i).replace(/\r$/, '');
      this.buffer = this.buffer.slice(i + 1);
      const self = this;
      this.busy = this.busy.then(function () { return self.handle(line); }).catch(function (e) {
        self.reply(e.ftpCode || 550, e.message || 'Error.');
      });
    }
  }

  reply(code, text) {
    if (!this.socket || this.socket.destroyed) return;
    const lines = String(text).split('\n');
    let out = '';
    if (lines.length === 1) out = code + ' ' + lines[0] + '\r\n';
    else {
      out = code + '-' + lines[0] + '\r\n';
      for (let i = 1; i < lines.length - 1; i++) out += ' ' + lines[i] + '\r\n';
      out += code + ' ' + lines[lines.length - 1] + '\r\n';
    }
    this.socket.write(out);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.closePasv();
    if (this.socket) this.socket.destroy();
    this.srv.sessions.delete(this);
  }

  closePasv() {
    if (this.pasv) { try { this.pasv.close(); } catch (e) { /* ignore */ } this.pasv = null; }
    if (this.dataSocket) { this.dataSocket.destroy(); this.dataSocket = null; }
  }

  can(perm) { return this.user && this.srv.auth.can(this.user, perm); }

  fail(code, msg) { const e = new Error(msg); e.ftpCode = code; return e; }

  ftpPath(arg) {
    const p = path.posix.normalize(path.posix.isAbsolute(arg || '') ? arg : path.posix.join(this.cwd, arg || '.'));
    return p.replace(/\/+$/, '') || '/';
  }

  real(arg, mustExist) {
    try { return this.srv.files.resolve(this.ftpPath(arg), { mustExist: mustExist }); }
    catch (e) { throw this.fail(550, e.message); }
  }

  async handle(line) {
    const sp = line.indexOf(' ');
    const cmd = (sp < 0 ? line : line.slice(0, sp)).toUpperCase();
    const arg = sp < 0 ? '' : line.slice(sp + 1);
    const open = ['USER', 'PASS', 'AUTH', 'PBSZ', 'PROT', 'FEAT', 'SYST', 'QUIT', 'NOOP', 'OPTS', 'HELP'];
    if (!this.user && open.indexOf(cmd) < 0) return this.reply(530, 'Please log in first.');
    const h = this['cmd_' + cmd];
    if (!h) return this.reply(502, cmd + ' isn\'t supported.');
    return h.call(this, arg);
  }

  // ---- login and TLS
  cmd_AUTH(arg) {
    if (!/^(TLS|SSL|TLS-C)$/i.test(arg)) return this.reply(504, 'Only AUTH TLS is supported.');
    if (!this.srv.secureContext) return this.reply(431, 'FTPS isn\'t available.');
    if (this.secure) return this.reply(503, 'Already secure.');
    this.reply(234, 'Starting TLS.');
    const raw = this.socket;
    raw.removeAllListeners('data');
    raw.removeAllListeners('close');
    raw.removeAllListeners('error');
    raw.setTimeout(0);
    const secure = new tls.TLSSocket(raw, { isServer: true, secureContext: this.srv.secureContext });
    this.socket = secure;
    this.secure = true;
    this.buffer = '';
    this.bind(secure);
  }

  cmd_PBSZ() { this.reply(200, 'PBSZ=0'); }
  cmd_PROT(arg) {
    if (/^P$/i.test(arg)) { if (!this.secure) return this.reply(503, 'Use AUTH TLS first.'); this.protP = true; return this.reply(200, 'Data connections will be encrypted.'); }
    if (/^C$/i.test(arg)) {
      if (this.srv.config.get('ftp').requireTls) return this.reply(534, 'Encrypted data connections are required.');
      this.protP = false; return this.reply(200, 'Data connections won\'t be encrypted.');
    }
    this.reply(504, 'Use PROT P.');
  }

  cmd_USER(arg) {
    if (this.srv.config.get('ftp').requireTls && !this.secure) {
      return this.reply(530, 'This server requires FTPS. Set your FTP program to "Require explicit FTP over TLS".');
    }
    this.pendingUser = arg;
    this.user = null;
    this.reply(331, 'Password please.');
  }

  async cmd_PASS(arg) {
    if (this.pendingUser === null) return this.reply(503, 'Send USER first.');
    let user;
    try { user = await this.srv.auth.checkLogin(this.pendingUser, arg, this.ip); } catch (e) {
      await new Promise(function (r) { setTimeout(r, 1000); });
      return this.reply(530, e.message);
    }
    if (!user.ftp || !this.srv.auth.can(user, 'files.read')) return this.reply(530, 'FTP isn\'t turned on for this account.');
    this.user = user;
    if (this.srv.config.get('ftp').requireTls) this.protP = true;
    this.srv.log('ftp login', { user: user.name, ip: this.ip });
    this.reply(230, 'Welcome, ' + user.name + '. ' + (this.can('files.write') ? 'You can upload and change files.' : 'Read-only access.'));
  }

  cmd_QUIT() { this.reply(221, 'Bye.'); this.close(); }
  cmd_NOOP() { this.reply(200, 'OK'); }
  cmd_SYST() { this.reply(215, 'UNIX Type: L8'); }
  cmd_FEAT() { this.reply(211, 'Features:\nUTF8\nEPSV\nPASV\nSIZE\nMDTM\nREST STREAM\nMLSD\nMLST type*;size*;modify*;\n' + (this.srv.secureContext ? 'AUTH TLS\nPBSZ\nPROT\n' : '') + 'End'); }
  cmd_OPTS(arg) { if (/^UTF8( ON)?$/i.test(arg)) return this.reply(200, 'UTF8 is always on.'); this.reply(501, 'Unknown option.'); }
  cmd_HELP() { this.reply(214, 'E_DX SCREEN TERMINAL PLUS FTP.'); }
  cmd_TYPE(arg) { if (/^[AI]/i.test(arg)) return this.reply(200, 'Type set.'); this.reply(504, 'Only A and I.'); }
  cmd_MODE(arg) { this.reply(/^S$/i.test(arg) ? 200 : 504, /^S$/i.test(arg) ? 'OK' : 'Only stream mode.'); }
  cmd_STRU(arg) { this.reply(/^F$/i.test(arg) ? 200 : 504, /^F$/i.test(arg) ? 'OK' : 'Only file structure.'); }
  cmd_ALLO() { this.reply(202, 'Not needed.'); }

  // ---- navigation
  cmd_PWD() { this.reply(257, '"' + this.cwd.replace(/"/g, '""') + '" is the current folder.'); }
  cmd_XPWD() { this.cmd_PWD(); }
  cmd_CWD(arg) {
    const full = this.real(arg, true);
    if (!fs.statSync(full).isDirectory()) throw this.fail(550, 'Not a folder.');
    this.cwd = this.srv.files.rel(full).replace(/^\/\.$/, '/') || '/';
    if (this.cwd === '/.') this.cwd = '/';
    this.reply(250, 'Now in ' + this.cwd);
  }
  cmd_XCWD(arg) { return this.cmd_CWD(arg); }
  cmd_CDUP() { return this.cmd_CWD('..'); }
  cmd_XCUP() { return this.cmd_CWD('..'); }

  // ---- passive data connections
  async openPassive() {
    this.closePasv();
    const srv = await this.srv.listenPassive();
    this.pasv = srv;
    const self = this;
    srv.on('connection', function (sock) {
      const ip = String(sock.remoteAddress || '').replace(/^::ffff:/, '');
      if (ip !== self.ip) { sock.destroy(); return; }   // refuse data connections from anyone else
      srv.close();
      if (self.protP) {
        const s = new tls.TLSSocket(sock, { isServer: true, secureContext: self.srv.secureContext });
        s.once('secure', function () { self.gotData(s); });
        s.on('error', function () { s.destroy(); });
      } else {
        self.gotData(sock);
      }
    });
    return srv.address().port;
  }

  gotData(sock) {
    this.dataSocket = sock;
    const w = this.dataWaiters.shift();
    if (w) w(sock);
  }

  async cmd_PASV() {
    let host = this.srv.config.get('ftp').passiveAddress || String(this.socket.localAddress || '').replace(/^::ffff:/, '');
    if (!net.isIPv4(host)) return this.reply(425, 'Use EPSV on IPv6 connections.');
    const port = await this.openPassive();
    this.reply(227, 'Entering Passive Mode (' + host.split('.').join(',') + ',' + (port >> 8) + ',' + (port & 255) + ').');
  }

  async cmd_EPSV(arg) {
    if (/^ALL$/i.test(arg)) return this.reply(200, 'EPSV only from now on.');
    const port = await this.openPassive();
    this.reply(229, 'Entering Extended Passive Mode (|||' + port + '|).');
  }

  cmd_PORT() { this.reply(502, 'Active mode isn\'t supported. Turn on passive mode in your FTP program.'); }
  cmd_EPRT() { this.cmd_PORT(); }

  data() {
    const self = this;
    if (this.dataSocket) return Promise.resolve(this.dataSocket);
    if (!this.pasv) return Promise.reject(this.fail(425, 'Use PASV or EPSV first.'));
    return new Promise(function (resolve, reject) {
      const t = setTimeout(function () { reject(self.fail(425, 'The data connection never arrived.')); }, 30000);
      self.dataWaiters.push(function (s) { clearTimeout(t); resolve(s); });
    });
  }

  finishData() {
    if (this.dataSocket) { this.dataSocket.end(); this.dataSocket = null; }
    this.closePasv();
  }

  async sendData(text) {
    this.reply(150, 'Here it comes.');
    const sock = await this.data();
    await new Promise(function (resolve) { sock.end(Buffer.from(text, 'utf8'), resolve); });
    this.dataSocket = null;
    this.closePasv();
    this.reply(226, 'Done.');
  }

  listDir(arg) {
    const target = this.real(String(arg || '').replace(/^-[a-zA-Z]+\s*/, ''), true);
    const st = fs.statSync(target);
    if (!st.isDirectory()) return [{ name: path.basename(target), st: st }];
    const self = this;
    return fs.readdirSync(target).filter(function (n) { return !self.srv.files.isPrivate(path.join(target, n)); })
      .map(function (n) {
        try { return { name: n, st: fs.statSync(path.join(target, n)) }; } catch (e) { return null; }
      }).filter(Boolean);
  }

  cmd_LIST(arg) { return this.sendData(this.listDir(arg).map(function (e) { return lsLine(e.name, e.st); }).join('\r\n') + '\r\n'); }
  cmd_NLST(arg) { return this.sendData(this.listDir(arg).map(function (e) { return e.name; }).join('\r\n') + '\r\n'); }
  cmd_MLSD(arg) { return this.sendData(this.listDir(arg).map(function (e) { return mlsxFacts(e.name, e.st); }).join('\r\n') + '\r\n'); }
  cmd_MLST(arg) {
    const full = this.real(arg, true);
    this.reply(250, 'Listing\n' + mlsxFacts(this.srv.files.rel(full), fs.statSync(full)) + '\nEnd');
  }

  cmd_SIZE(arg) {
    const full = this.real(arg, true);
    const st = fs.statSync(full);
    if (!st.isFile()) throw this.fail(550, 'Not a file.');
    this.reply(213, String(st.size));
  }

  cmd_MDTM(arg) {
    const st = fs.statSync(this.real(arg, true));
    this.reply(213, mlsxFacts('', st).split(';')[2].split('=')[1]);
  }

  cmd_REST(arg) {
    const n = parseInt(arg, 10);
    if (!(n >= 0)) return this.reply(501, 'Bad offset.');
    this.rest = n;
    this.reply(350, 'Restarting at ' + n + '.');
  }

  async cmd_RETR(arg) {
    const full = this.real(arg, true);
    if (!fs.statSync(full).isFile()) throw this.fail(550, 'Not a file.');
    const start = this.rest; this.rest = 0;
    this.reply(150, 'Sending ' + path.basename(full) + '.');
    const sock = await this.data();
    await new Promise(function (resolve, reject) {
      const rs = fs.createReadStream(full, { start: start });
      rs.on('error', reject);
      sock.on('error', reject);
      rs.pipe(sock);
      rs.on('end', resolve);
    }).then(null, function (e) { throw new Error('Transfer failed: ' + e.message); });
    this.finishData();
    this.reply(226, 'Transfer complete.');
  }

  async store(arg, append) {
    if (!this.can('files.write')) throw this.fail(550, 'Your account is read-only.');
    const full = this.real(arg, false);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) throw this.fail(550, 'That\'s a folder.');
    const start = this.rest; this.rest = 0;
    this.reply(150, 'Ready for data.');
    const sock = await this.data();
    const flags = append ? 'a' : (start > 0 && fs.existsSync(full) ? 'r+' : 'w');
    await new Promise(function (resolve, reject) {
      const ws = fs.createWriteStream(full, start > 0 && !append ? { flags: flags, start: start } : { flags: flags });
      ws.on('error', reject);
      ws.on('finish', resolve);
      sock.on('error', reject);
      sock.pipe(ws);
    });
    this.dataSocket = null;
    this.closePasv();
    this.srv.log('ftp upload', { user: this.user.name, path: this.srv.files.rel(full) });
    this.reply(226, 'Saved.');
  }
  cmd_STOR(arg) { return this.store(arg, false); }
  cmd_APPE(arg) { return this.store(arg, true); }

  cmd_DELE(arg) {
    if (!this.can('files.write')) throw this.fail(550, 'Your account is read-only.');
    const full = this.real(arg, true);
    if (!fs.statSync(full).isFile()) throw this.fail(550, 'Not a file.');
    fs.unlinkSync(full);
    this.reply(250, 'Deleted.');
  }

  cmd_MKD(arg) {
    if (!this.can('files.write')) throw this.fail(550, 'Your account is read-only.');
    const full = this.real(arg, false);
    util.mkdirp(full);
    this.reply(257, '"' + this.srv.files.rel(full).replace(/"/g, '""') + '" created.');
  }
  cmd_XMKD(arg) { return this.cmd_MKD(arg); }

  cmd_RMD(arg) {
    if (!this.can('files.write')) throw this.fail(550, 'Your account is read-only.');
    const full = this.real(arg, true);
    if (full === this.srv.files.root) throw this.fail(550, 'Can\'t remove the server folder.');
    fs.rmdirSync(full);
    this.reply(250, 'Folder removed.');
  }
  cmd_XRMD(arg) { return this.cmd_RMD(arg); }

  cmd_RNFR(arg) {
    if (!this.can('files.write')) throw this.fail(550, 'Your account is read-only.');
    this.renameFrom = this.real(arg, true);
    this.reply(350, 'Ready for the new name.');
  }

  cmd_RNTO(arg) {
    if (!this.renameFrom) return this.reply(503, 'Send RNFR first.');
    const to = this.real(arg, false);
    fs.renameSync(this.renameFrom, to);
    this.renameFrom = null;
    this.reply(250, 'Renamed.');
  }

  cmd_ABOR() { this.finishData(); this.reply(226, 'Aborted.'); }
}

module.exports = { FtpServer: FtpServer };
