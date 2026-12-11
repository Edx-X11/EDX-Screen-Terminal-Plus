'use strict';
// E_DX SCREEN TERMINAL PLUS: puts every part together and serves the web panel and API.

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const URL = require('url').URL;

const util = require('./util');
const web = require('./web');
const Config = require('./config').Config;
const authLib = require('./auth');
const tlsLib = require('./tls');
const ServerProcess = require('./procman').ServerProcess;
const Properties = require('./props').Properties;
const Players = require('./players').Players;
const Files = require('./files').Files;
const Shares = require('./share').Shares;
const FtpServer = require('./ftp').FtpServer;
const Software = require('./software').Software;
const Plugins = require('./plugins').Plugins;
const Backups = require('./backups').Backups;
const Updater = require('./updater').Updater;
const Scheduler = require('./schedule').Scheduler;
const network = require('./network');
const commands = require('./commands');
const sysinfo = require('./sysinfo');
const zip = require('./zip');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const UPLOAD_LIMIT = 8 * 1024 * 1024 * 1024;

class App {
  constructor(serverDir, overrides) {
    this.config = new Config(serverDir);
    if (overrides) {
      Object.keys(overrides).forEach(function (k) { if (overrides[k] !== undefined) this.config.data.panel[k] = overrides[k]; }, this);
    }
    this.auditFile = this.config.dataPath('audit.log');
    this.audit = [];
    const log = this.log.bind(this);
    this.auth = new authLib.Auth(this.config);
    this.proc = new ServerProcess(this.config, log);
    this.props = new Properties(this.config);
    this.players = new Players(this.config, this.proc, this.props);
    this.files = new Files(this.config);
    this.shares = new Shares(this.config, this.files);
    this.software = new Software(this.config, this.proc, log);
    this.plugins = new Plugins(this.config, this.software, log);
    this.commands = new commands.Commands(this.config, this.plugins);
    this.backups = new Backups(this.config, this.proc, this.files, log);
    this.scheduler = new Scheduler(this.config, this.proc, this.backups, log);
    this.upnp = new network.Upnp(log);
    this.updater = new Updater(this.config, this.proc, log);
    // Read the server's full command list once it's up, when plugins changed since the last read
    const self0 = this;
    this.proc.on('state', function (st) {
      if (st !== 'running') return;
      const t = setTimeout(function () {
        if (self0.proc.state !== 'running' || !self0.commands.needsScan()) return;
        self0.commands.scanServer(self0.proc).catch(function () { /* next start */ });
      }, 20000);
      if (t.unref) t.unref();
    });
    this.tunnel = new network.Tunnel(this.config, log);
    this.router = new web.Router();
    this.routes();
  }

  log(action, details) {
    const entry = { t: new Date().toISOString(), action: action, details: details || {} };
    this.audit.push(entry);
    if (this.audit.length > 500) this.audit.shift();
    try { fs.appendFileSync(this.auditFile, JSON.stringify(entry) + '\n'); } catch (e) { /* ignore */ }
  }

  async start() {
    const panel = this.config.get('panel');
    this.tls = panel.https ? tlsLib.loadOrCreate(this.config) : null;
    const handler = this.handle.bind(this);
    this.server = this.tls ? https.createServer({ cert: this.tls.cert, key: this.tls.key }, handler) : http.createServer(handler);
    this.server.keepAliveTimeout = 65000;
    this.server.headersTimeout = 70000;
    const self = this;
    await new Promise(function (resolve, reject) {
      self.server.once('error', reject);
      self.server.listen(panel.port, panel.host, resolve);
    });
    this.port = this.server.address().port;
    this.writeLock();
    if (this.config.get('ftp').enabled) await this.startFtp();
    this.backups.startAuto();
    this.updater.start();
    if (this.config.get('server').autoStart) this.proc.safeStart('auto-start');
    if (this.config.get('network').upnp) this.applyUpnp().catch(function (e) { self.proc.note('UPnP: ' + e.message); });
    this.log('panel started', { port: this.port, https: !!this.tls });
    return this.port;
  }

  async startFtp() {
    if (this.ftp) this.ftp.stop();
    const ftpTls = this.tls || tlsLib.loadOrCreate(this.config);
    this.ftp = new FtpServer({ config: this.config, auth: this.auth, files: this.files, tlsInfo: ftpTls, log: this.log.bind(this) });
    try { this.ftpPort = await this.ftp.start(); } catch (e) { this.ftp = null; this.proc.note('FTP couldn\'t start: ' + e.message); throw e; }
  }

  async applyUpnp() {
    const n = this.config.get('network');
    const props = this.props;
    const done = [];
    if (n.upnpGamePort) { const p = parseInt(props.get('server-port') || '25565', 10); await this.upnp.map(p, 'TCP', 'Minecraft'); done.push('game ' + p); }
    if (n.upnpPanel) { await this.upnp.map(this.port, 'TCP', 'panel'); done.push('panel ' + this.port); }
    if (n.upnpFtp && this.ftp) {
      const f = this.config.get('ftp');
      await this.upnp.map(this.ftpPort, 'TCP', 'FTP');
      for (let p = f.passivePortMin; p <= f.passivePortMax; p++) await this.upnp.map(p, 'TCP', 'FTP data');
      done.push('FTP ' + this.ftpPort + ' + ' + f.passivePortMin + '-' + f.passivePortMax);
    }
    this.proc.note('UPnP: the router is forwarding ' + (done.join(', ') || 'nothing') + '.');
    return done;
  }

  /** .edx-terminal/panel.lock: which process runs this folder's panel, and the hand-over secret. */
  lockFile() {
    return this.config.dataPath('panel.lock');
  }

  writeLock() {
    this.handoverToken = util.token(32);
    try {
      fs.writeFileSync(this.lockFile(), JSON.stringify({ pid: process.pid, port: this.port, https: !!this.tls, version: util.VERSION, token: this.handoverToken }), { mode: 0o600 });
    } catch (e) { this.handoverToken = null; }
  }

  removeLock() {
    try {
      const l = JSON.parse(fs.readFileSync(this.lockFile(), 'utf8'));
      if (l.pid === process.pid) fs.unlinkSync(this.lockFile());
    } catch (e) { /* already gone */ }
  }

  async stop() {
    this.removeLock();
    this.scheduler.close();
    this.backups.stopAuto();
    this.updater.stop();
    this.auth.close();
    this.tunnel.stop();
    if (this.ftp) this.ftp.stop();
    await this.upnp.unmapAll();
    if (this.proc.child) {
      this.proc.stop('panel shutting down');
      const self = this;
      await new Promise(function (resolve) {
        const t = setInterval(function () { if (!self.proc.child) { clearInterval(t); resolve(); } }, 250);
      });
    }
    this.proc.close();
    if (this.server) await new Promise(function (r) { this.server.close(r); }.bind(this));
  }

  url() {
    return (this.tls ? 'https' : 'http') + '://localhost:' + this.port + '/';
  }

  // ------------------------------------------------------------------ request handling
  async handle(req, res) {
    web.securityHeaders(res, !!this.tls);
    let url;
    try { url = new URL(req.url, 'http://panel'); } catch (e) { return web.sendText(res, 400, 'Bad request.'); }
    req.query = url.searchParams;
    const pathname = url.pathname;
    try {
      if (pathname.indexOf('/s/') === 0) {
        const m = /^\/s\/([^/]+)\/?(.*)$/.exec(pathname);
        return await this.shares.handle(req, res, decodeURIComponent(m ? m[1] : ''), m ? decodeURIComponent(m[2]) : '');
      }
      if (pathname === '/server-icon.png') {
        const icon = path.join(this.config.serverDir, 'server-icon.png');
        return web.sendFile(req, res, fs.existsSync(icon) ? icon : path.join(PUBLIC_DIR, 'icon.png'), { cache: 'no-cache' });
      }
      if (pathname.indexOf('/api/') !== 0) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return web.sendText(res, 405, 'Method not allowed.');
        if (web.serveStatic(req, res, PUBLIC_DIR, pathname)) return;
        return web.sendText(res, 404, 'Not found.');
      }
      const match = this.router.match(req.method, pathname);
      if (!match) return web.sendJson(res, 404, { error: 'No such API.' });
      const opts = match.route.opts;
      const ctx = { req: req, res: res, params: match.params, query: url.searchParams, ip: web.clientIp(req) };
      const cookies = web.parseCookies(req.headers.cookie);
      const s = this.auth.getSession(cookies.edxsid);
      if (s) { ctx.user = s.user; ctx.session = s.session; }
      if (!opts.public) {
        if (!ctx.user) return web.sendJson(res, 401, { error: 'Please log in.' });
        if (opts.perm && !this.auth.can(ctx.user, opts.perm)) return web.sendJson(res, 403, { error: 'Your account isn\'t allowed to do that.' });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        // Same-origin check, plus a CSRF token for logged-in requests.
        const origin = req.headers.origin;
        if (origin && origin !== 'null') {
          let host = '';
          try { host = new URL(origin).host; } catch (e) { /* bad origin */ }
          if (host !== req.headers.host) return web.sendJson(res, 403, { error: 'Cross-site request refused.' });
        }
        if (ctx.session && !util.safeEqual(req.headers['x-csrf-token'] || '', ctx.session.csrf)) {
          return web.sendJson(res, 403, { error: 'Your session expired. Reload the page.' });
        }
      }
      const result = await match.route.handler.call(this, ctx);
      if (result === undefined) return;
      web.sendJson(res, 200, result);
    } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      let status = e.status || 500;
      if (!e.status && /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|CERT_|UNABLE_TO)/.test(e.code || '')) {
        status = 502;
        e.message = 'Couldn\'t reach ' + (e.hostname || 'the download site') + '. Check this PC\'s internet connection, then try again.';
      }
      if (status >= 500) this.log('error', { path: pathname, message: e.message });
      web.sendJson(res, status, { error: e.message || 'Something went wrong.' });
    }
  }

  setCookie(res, value, maxAge) {
    res.setHeader('Set-Cookie', 'edxsid=' + value + '; Path=/; HttpOnly; SameSite=Strict' +
      (this.tls ? '; Secure' : '') + (maxAge !== undefined ? '; Max-Age=' + maxAge : ''));
  }

  // { accepted, needed, folder }: needed is false when a custom start command is used
  eulaState() {
    const file = path.join(this.config.serverDir, 'eula.txt');
    let accepted = false;
    try { accepted = /^\s*eula\s*=\s*true\s*$/im.test(fs.readFileSync(file, 'utf8')); } catch (e) { /* no file yet */ }
    return { accepted: accepted, needed: !accepted && !this.config.get('server').command, folder: this.config.serverDir };
  }

  writeEula(accept) {
    util.writeFileAtomic(path.join(this.config.serverDir, 'eula.txt'),
      '#By changing the setting below to TRUE you are indicating your agreement to the EULA (https://aka.ms/MinecraftEULA).\n#' +
      new Date().toString() + '\neula=' + (accept ? 'true' : 'false') + '\n');
  }

  me(ctx) {
    return { user: authLib.publicUser(ctx.user), csrf: ctx.session.csrf };
  }

  // ------------------------------------------------------------------ routes
  routes() {
    const r = this.router;
    const app = this;
    const body = web.readJson;
    function who(ctx) { return ctx.user ? ctx.user.name : 'someone'; }

    // ---- session
    r.add('GET', '/api/state', { public: true }, function (ctx) {
      const panel = app.config.get('panel');
      return { product: util.PRODUCT, version: util.VERSION, needsSetup: app.auth.needsSetup(), loggedIn: !!ctx.user,
        title: panel.title || 'Minecraft Server', theme: panel.theme, me: ctx.user ? app.me(ctx) : null,
        build: app.updater.build().commit || null };
    });
    // A new panel window for the same server asks this one to step aside (e.g. after copying in
    // new files). Only from this PC, and only with the secret in .edx-terminal/panel.lock, which
    // only someone who can read the server folder has.
    r.add('POST', '/api/handover', { public: true }, async function (ctx) {
      const b = await body(ctx.req);
      const local = /^(127\.|::1$|localhost$)/.test(ctx.ip);
      if (!local || !app.handoverToken || !util.safeEqual(b.token || '', app.handoverToken)) throw new util.HttpError(403, 'Not allowed.');
      app.log('panel handed over to a new window', {});
      setTimeout(function () { if (app.onHandover) app.onHandover(); }, 100);
      return { ok: true, version: util.VERSION };
    });
    r.add('POST', '/api/setup', { public: true }, async function (ctx) {
      const b = await body(ctx.req);
      const user = await app.auth.setup(b.code, b.username, b.password);
      app.log('owner account created', { user: user.name, ip: ctx.ip });
      const full = app.auth.find(user.name);
      const s = app.auth.startSession(full, ctx.ip);
      app.setCookie(ctx.res, s.token);
      return { ok: true, me: { user: user, csrf: s.csrf } };
    });
    r.add('POST', '/api/login', { public: true }, async function (ctx) {
      const b = await body(ctx.req);
      let user;
      try { user = await app.auth.checkLogin(b.username, b.password, ctx.ip); } catch (e) {
        app.log('login failed', { user: String(b.username || '').slice(0, 40), ip: ctx.ip });
        throw e;
      }
      const s = app.auth.startSession(user, ctx.ip);
      app.setCookie(ctx.res, s.token);
      app.log('login', { user: user.name, ip: ctx.ip });
      return { ok: true, me: { user: authLib.publicUser(user), csrf: s.csrf } };
    });
    r.add('POST', '/api/logout', {}, function (ctx) {
      app.auth.endSession(ctx.session.token);
      app.setCookie(ctx.res, '', 0);
      return { ok: true };
    });
    r.add('GET', '/api/me', {}, function (ctx) { return app.me(ctx); });
    r.add('POST', '/api/me/password', {}, async function (ctx) {
      const b = await body(ctx.req);
      await app.auth.checkLogin(ctx.user.name, b.current, ctx.ip);
      await app.auth.update(ctx.user.name, { password: b.password }, { sessionToken: ctx.session.token });
      app.log('password changed', { user: ctx.user.name });
      return { ok: true };
    });

    // ---- status and power
    r.add('GET', '/api/status', { perm: 'status' }, function () {
      return { server: app.proc.status(), system: sysinfo.systemStats(), software: app.software.current(),
        lan: sysinfo.lanAddresses(), port: parseInt(app.props.get('server-port') || '25565', 10),
        ftp: app.ftp ? { port: app.ftpPort } : null, panelPort: app.port, https: !!app.tls, eula: app.eulaState() };
    });
    // First launch: the Minecraft EULA has to be accepted before the server can start
    r.add('POST', '/api/eula', { perm: 'settings' }, async function (ctx) {
      const b = await body(ctx.req);
      if (b.accept !== true) throw new util.HttpError(400, 'Tick "I accept" to accept the EULA.');
      app.writeEula(true);
      app.log('Minecraft EULA accepted', { by: who(ctx) });
      return { ok: true, eula: app.eulaState() };
    });
    // ---- updates of the panel itself
    r.add('GET', '/api/updates', { perm: 'settings' }, function () { return app.updater.info(); });
    r.add('PUT', '/api/updates', { perm: 'settings' }, async function (ctx) {
      const info = app.updater.setSettings(await body(ctx.req));
      app.log('update settings changed', { by: who(ctx), settings: info.settings });
      return info;
    });
    r.add('POST', '/api/updates/check', { perm: 'settings' }, async function () {
      try { await app.updater.check(); } catch (e) { throw new util.HttpError(502, 'Couldn\'t check GitHub: ' + e.message); }
      return app.updater.info();
    });
    r.add('POST', '/api/updates/apply', { perm: 'settings' }, async function (ctx) { return app.updater.apply(who(ctx)); });
    r.add('POST', '/api/power', { perm: 'power' }, async function (ctx) {
      const b = await body(ctx.req);
      const p = app.proc;
      if (b.action === 'start') p.start('started by ' + who(ctx));
      else if (b.action === 'stop') p.stop(who(ctx));
      else if (b.action === 'restart') p.restart(who(ctx));
      else if (b.action === 'kill') p.kill();
      else throw new util.HttpError(400, 'Unknown action.');
      app.log('power ' + b.action, { by: who(ctx) });
      return { ok: true, state: p.state };
    });
    r.add('POST', '/api/perf', { perm: 'console.send' }, function (ctx) {
      const soft = app.software.current();
      app.proc.send('tps', who(ctx));
      if (soft.type === 'paper') app.proc.send('mspt', who(ctx));
      return { ok: true };
    });

    // ---- console
    r.add('GET', '/api/console', { perm: 'console.view' }, function (ctx) {
      return { lines: app.proc.history(parseInt(ctx.query.get('after'), 10) || 0), state: app.proc.state };
    });
    r.add('GET', '/api/console/stream', { perm: 'console.view' }, function (ctx) {
      const res = ctx.res;
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'Connection': 'keep-alive' });
      const send = function (event, data) { res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'); };
      const after = parseInt(ctx.query.get('after'), 10) || 0;
      send('history', { lines: app.proc.history(after).slice(-1000) });
      send('state', { state: app.proc.state });
      const onLine = function (l) { send('line', l); };
      const onState = function (s) { send('state', { state: s }); };
      const onPlayers = function () { send('players', { players: app.proc.status().players }); };
      const onPerf = function () { send('perf', app.proc.perf); };
      app.proc.on('line', onLine); app.proc.on('state', onState); app.proc.on('players', onPlayers); app.proc.on('perf', onPerf);
      const ping = setInterval(function () { res.write(': ping\n\n'); }, 20000);
      ctx.req.on('close', function () {
        clearInterval(ping);
        app.proc.removeListener('line', onLine); app.proc.removeListener('state', onState);
        app.proc.removeListener('players', onPlayers); app.proc.removeListener('perf', onPerf);
      });
      return undefined;
    });
    r.add('POST', '/api/console', { perm: 'console.send' }, async function (ctx) {
      const b = await body(ctx.req);
      const cmd = String(b.command || '').replace(/^\//, '');
      if (/^(stop|end|restart)\b/i.test(cmd) && !app.auth.can(ctx.user, 'power')) throw new util.HttpError(403, 'Your account can\'t stop the server.');
      if (/^(op|deop)\b/i.test(cmd) && !app.auth.can(ctx.user, 'players')) throw new util.HttpError(403, 'Your account can\'t change operators.');
      app.proc.send(cmd, who(ctx));
      app.log('console command', { by: who(ctx), command: cmd.slice(0, 200) });
      return { ok: true };
    });
    r.add('GET', '/api/commands', { perm: 'console.view' }, function () { return app.commands.catalog(); });
    r.add('POST', '/api/commands/scan', { perm: 'console.send' }, async function (ctx) {
      const r2 = await app.commands.scanServer(app.proc);
      app.log('command list read from the server', { by: who(ctx), count: r2.commands.length });
      return Object.assign({ count: r2.commands.length }, app.commands.catalog());
    });

    // ---- players
    r.add('GET', '/api/players', { perm: 'status' }, function () { return app.players.overview(); });
    r.add('POST', '/api/players', { perm: 'players' }, async function (ctx) {
      const b = await body(ctx.req);
      const result = await app.players.act(b, who(ctx));
      app.log('player ' + b.action, { by: who(ctx), name: b.name });
      return result;
    });
    r.add('POST', '/api/players/essentials', { perm: 'players' }, async function (ctx) {
      const b = await body(ctx.req);
      if (b.action !== 'broadcast') {
        const err = util.checkPlayerName(b.name);
        if (err) throw new util.HttpError(400, err);
      }
      const cmd = commands.essentialsCommand(b.action, b.name, b.args);
      app.proc.send(cmd, who(ctx));
      app.log('essentials ' + b.action, { by: who(ctx), name: b.name });
      return { ok: true, command: cmd };
    });

    // ---- server.properties and settings
    r.add('GET', '/api/properties', { perm: 'settings' }, function () { return { properties: app.props.list(), running: !!app.proc.child }; });
    r.add('PUT', '/api/properties', { perm: 'settings' }, async function (ctx) {
      const b = await body(ctx.req);
      app.props.update(b.changes || {});
      app.log('server.properties changed', { by: who(ctx), keys: Object.keys(b.changes || {}) });
      return { ok: true, restartNeeded: !!app.proc.child };
    });
    r.add('GET', '/api/settings', { perm: 'settings' }, function () {
      const d = JSON.parse(JSON.stringify(app.config.data));
      delete d.schedules;
      return { settings: d, eula: app.eulaState().accepted,
        jars: fs.readdirSync(app.config.serverDir).filter(function (n) { return /\.jar$/i.test(n); }),
        tlsFingerprint: app.tls ? app.tls.fingerprint : null, selfSigned: app.tls ? app.tls.selfSigned : null,
        cloudflared: !!network.findCloudflared(app.config) };
    });
    r.add('PUT', '/api/settings', { perm: 'settings' }, async function (ctx) {
      const b = await body(ctx.req);
      const allowed = ['panel', 'server', 'ftp', 'share', 'backups', 'network', 'plugins'];
      Object.keys(b.settings || {}).forEach(function (section) {
        if (allowed.indexOf(section) < 0) return;
        const v = b.settings[section];
        if (section === 'server') {
          if (v.jar !== undefined && (typeof v.jar !== 'string' || /[\\/]/.test(v.jar) || (v.jar && !/\.jar$/i.test(v.jar)))) throw new util.HttpError(400, 'Pick a .jar from the server folder.');
          if (v.memoryMin !== undefined && !/^\d+[MG]?$/i.test(v.memoryMin)) throw new util.HttpError(400, 'Memory looks like 2G or 4096M.');
          if (v.memoryMax !== undefined && !/^\d+[MG]?$/i.test(v.memoryMax)) throw new util.HttpError(400, 'Memory looks like 2G or 4096M.');
          ['jvmArgs', 'serverArgs'].forEach(function (k) {
            if (v[k] !== undefined && (!Array.isArray(v[k]) || v[k].some(function (a) { return typeof a !== 'string' || /[\r\n\u0000]/.test(a); }))) throw new util.HttpError(400, 'Bad ' + k + '.');
          });
          if (v.command !== undefined && v.command !== null && !app.auth.can(ctx.user, 'users')) throw new util.HttpError(403, 'Only the owner can set a custom start command.');
        }
        app.config.update(section, v);
      });
      if (typeof b.eula === 'boolean') app.writeEula(b.eula);
      app.log('settings changed', { by: who(ctx), sections: Object.keys(b.settings || {}) });
      if (b.settings && b.settings.ftp) {
        if (app.config.get('ftp').enabled) await app.startFtp();
        else if (app.ftp) { app.ftp.stop(); app.ftp = null; }
      }
      return { ok: true, note: b.settings && b.settings.panel ? 'Panel address or HTTPS changes apply after restarting the panel.' : null };
    });

    // ---- files
    r.add('GET', '/api/files', { perm: 'files.read' }, function (ctx) { return app.files.list(ctx.query.get('path') || '/'); });
    r.add('GET', '/api/files/read', { perm: 'files.read' }, function (ctx) { return app.files.readText(ctx.query.get('path')); });
    r.add('PUT', '/api/files/write', { perm: 'files.write' }, async function (ctx) {
      const b = await web.readJson(ctx.req).catch(function (e) { throw e; });
      const problems = /\.ya?ml$/i.test(b.path || '') && !b.force ? commands.lintYaml(b.text || '') : [];
      if (problems.length) return { ok: false, problems: problems };
      const res = app.files.writeText(b.path, b.text, b.mtime);
      app.log('file saved', { by: who(ctx), path: res.path });
      return Object.assign({ ok: true }, res);
    });
    r.add('POST', '/api/files/lint', { perm: 'files.read' }, async function (ctx) {
      const b = await body(ctx.req);
      return { problems: commands.lintYaml(String(b.text || '')) };
    });
    r.add('PUT', '/api/files/upload', { perm: 'files.write' }, async function (ctx) {
      const res = await app.files.upload(ctx.req, ctx.query.get('dir') || '/', ctx.query.get('name') || 'upload', ctx.query.get('overwrite') === '1', UPLOAD_LIMIT);
      app.log('file uploaded', { by: who(ctx), path: res.path, size: res.size });
      return res;
    });
    r.add('GET', '/api/files/download', { perm: 'files.read' }, function (ctx) {
      const file = app.files.resolve(ctx.query.get('path'), { mustExist: true });
      web.sendFile(ctx.req, ctx.res, file, { download: ctx.query.get('inline') !== '1', type: ctx.query.get('inline') === '1' ? 'text/plain; charset=utf-8' : undefined });
      return undefined;
    });
    r.add('GET', '/api/files/zip', { perm: 'files.read' }, async function (ctx) {
      const dir = app.files.resolve(ctx.query.get('path') || '/', { mustExist: true });
      if (!fs.statSync(dir).isDirectory()) throw new util.HttpError(400, 'Pick a folder.');
      const res = ctx.res;
      const name = (path.basename(dir) || 'server') + '.zip';
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="' + name.replace(/[^\x20-\x7e]|"/g, '_') + '"; filename*=UTF-8\'\'' + encodeURIComponent(name));
      const writer = new zip.ZipWriter(res);
      await zip.addFolder(writer, dir, '', app.files.skipper(dir));
      await writer.finish();
      return undefined;
    });
    r.add('POST', '/api/files/mkdir', { perm: 'files.write' }, async function (ctx) { const b = await body(ctx.req); app.files.mkdir(b.path); return { ok: true }; });
    r.add('POST', '/api/files/rename', { perm: 'files.write' }, async function (ctx) {
      const b = await body(ctx.req);
      app.files.rename(b.from, b.to);
      app.log('file moved', { by: who(ctx), from: b.from, to: b.to });
      return { ok: true };
    });
    r.add('POST', '/api/files/delete', { perm: 'files.write' }, async function (ctx) {
      const b = await body(ctx.req);
      (Array.isArray(b.paths) ? b.paths : [b.path]).forEach(function (p) { app.files.remove(p); });
      app.log('file deleted', { by: who(ctx), paths: b.paths || [b.path] });
      return { ok: true };
    });

    // ---- share links
    r.add('GET', '/api/shares', { perm: 'shares' }, function () { return { shares: app.shares.list() }; });
    r.add('POST', '/api/shares', { perm: 'shares' }, async function (ctx) {
      const b = await body(ctx.req);
      const s = app.shares.create(b.path, b.hours === undefined ? app.config.get('share').defaultHours : b.hours, b.maxDownloads, who(ctx));
      app.log('share link made', { by: who(ctx), path: s.path });
      return s;
    });
    r.add('DELETE', '/api/shares/:id', { perm: 'shares' }, function (ctx) { app.shares.remove(ctx.params.id); return { ok: true }; });

    // ---- server software
    r.add('GET', '/api/software', { perm: 'status' }, function () { return app.software.current(); });
    r.add('GET', '/api/software/paper', { perm: 'paper' }, async function (ctx) {
      const v = ctx.query.get('version');
      return v ? { builds: (await app.software.paperBuilds(v)).slice(0, 30) } : { versions: await app.software.paperVersions() };
    });
    r.add('GET', '/api/software/fabric', { perm: 'paper' }, async function () { return app.software.fabricVersions(); });
    r.add('POST', '/api/software/install', { perm: 'paper' }, async function (ctx) { return app.software.install(await body(ctx.req), who(ctx)); });

    // ---- plugins, mods, datapacks
    r.add('GET', '/api/plugins', { perm: 'plugins' }, function () {
      return { installed: app.plugins.installed(), datapacks: app.plugins.datapacks(), defaultSource: app.config.get('plugins').defaultSource };
    });
    r.add('GET', '/api/plugins/search', { perm: 'plugins' }, function (ctx) {
      const q = {};
      ['source', 'type', 'q', 'sort', 'offset', 'category', 'anyVersion'].forEach(function (k) { q[k] = ctx.query.get(k); });
      return app.plugins.search(q);
    });
    r.add('POST', '/api/plugins/install', { perm: 'plugins' }, async function (ctx) { return app.plugins.install(await body(ctx.req), who(ctx)); });
    r.add('GET', '/api/plugins/updates', { perm: 'plugins' }, function (ctx) { return app.plugins.checkUpdates(ctx.query.get('target') === 'datapacks' ? 'datapacks' : 'plugins'); });
    r.add('POST', '/api/plugins/update', { perm: 'plugins' }, async function (ctx) {
      const b = await body(ctx.req);
      return app.plugins.update(b.file, who(ctx), b.type === 'datapack' ? 'datapacks' : 'plugins');
    });
    r.add('POST', '/api/plugins/toggle', { perm: 'plugins' }, async function (ctx) { const b = await body(ctx.req); return app.plugins.toggle(b.file, !!b.enable, b.type); });
    r.add('POST', '/api/plugins/remove', { perm: 'plugins' }, async function (ctx) {
      const b = await body(ctx.req);
      const res = app.plugins.remove(b.file, b.type);
      app.log('removed ' + (b.type || 'plugin'), { by: who(ctx), file: b.file });
      return res;
    });
    r.add('POST', '/api/datapacks/create', { perm: 'plugins' }, async function (ctx) { return app.plugins.createDatapack(await body(ctx.req)); });

    // ---- backups and schedules
    r.add('GET', '/api/backups', { perm: 'backups' }, function () { return Object.assign(app.backups.list(), { auto: app.backups.autoInfo() }); });
    r.add('PUT', '/api/backups/auto', { perm: 'backups' }, async function (ctx) {
      const info = app.backups.setAuto(await body(ctx.req));
      app.log('automatic backups changed', { by: who(ctx), settings: info.settings });
      return info;
    });
    r.add('POST', '/api/backups', { perm: 'backups' }, async function (ctx) { const b = await body(ctx.req); return app.backups.create(b.what, who(ctx)); });
    r.add('DELETE', '/api/backups/:file', { perm: 'backups' }, function (ctx) { app.backups.remove(ctx.params.file); return { ok: true }; });
    r.add('GET', '/api/schedules', { perm: 'schedules' }, function () { return { tasks: app.scheduler.list() }; });
    r.add('PUT', '/api/schedules', { perm: 'schedules' }, async function (ctx) {
      const b = await body(ctx.req);
      const tasks = app.scheduler.save(b.tasks);
      app.log('schedules changed', { by: who(ctx), count: tasks.length });
      return { tasks: tasks };
    });

    // ---- users
    r.add('GET', '/api/users', { perm: 'users' }, function () { return { users: app.auth.list(), roles: authLib.ROLE_LABELS }; });
    r.add('POST', '/api/users', { perm: 'users' }, async function (ctx) {
      const b = await body(ctx.req);
      const u = await app.auth.create({ name: b.name, password: b.password, role: b.role, ftp: b.ftp });
      app.log('user added', { by: who(ctx), user: u.name, role: u.role });
      return u;
    });
    r.add('PUT', '/api/users/:name', { perm: 'users' }, async function (ctx) {
      const b = await body(ctx.req);
      const u = await app.auth.update(ctx.params.name, b, { sessionToken: ctx.session.token });
      app.log('user changed', { by: who(ctx), user: u.name });
      return u;
    });
    r.add('DELETE', '/api/users/:name', { perm: 'users' }, function (ctx) {
      if (ctx.params.name.toLowerCase() === ctx.user.name.toLowerCase()) throw new util.HttpError(400, 'You can\'t delete your own account.');
      app.auth.remove(ctx.params.name);
      app.log('user removed', { by: who(ctx), user: ctx.params.name });
      return { ok: true };
    });
    r.add('GET', '/api/audit', { perm: 'users' }, function () { return { entries: app.audit.slice(-200).reverse() }; });

    // ---- network: UPnP and quick tunnel
    r.add('GET', '/api/network', { perm: 'network' }, function () {
      return { upnp: app.config.get('network'), mappings: app.upnp.mappings, tunnel: app.tunnel.status(),
        lan: sysinfo.lanAddresses(), panelPort: app.port, ftpPort: app.ftp ? app.ftpPort : null,
        gamePort: parseInt(app.props.get('server-port') || '25565', 10) };
    });
    r.add('POST', '/api/network/upnp', { perm: 'network' }, async function (ctx) {
      const b = await body(ctx.req);
      if (b.action === 'detect') {
        const gw = await app.upnp.findGateway();
        let ip = null;
        try { ip = await app.upnp.publicIp(); } catch (e) { /* some routers hide it */ }
        return { router: gw.name, publicIp: ip };
      }
      if (b.action === 'apply') {
        app.config.update('network', { upnp: true, upnpGamePort: !!b.game, upnpPanel: !!b.panel, upnpFtp: !!b.ftp });
        await app.upnp.unmapAll();
        return { mapped: await app.applyUpnp() };
      }
      if (b.action === 'remove') { app.config.update('network', { upnp: false }); await app.upnp.unmapAll(); return { ok: true }; }
      throw new util.HttpError(400, 'Unknown action.');
    });
    r.add('POST', '/api/network/tunnel', { perm: 'network' }, async function (ctx) {
      const b = await body(ctx.req);
      if (b.action === 'start') { app.log('quick tunnel started', { by: who(ctx) }); return app.tunnel.start(app.url().replace('localhost', '127.0.0.1')); }
      return app.tunnel.stop();
    });
  }
}

module.exports = { App: App };
