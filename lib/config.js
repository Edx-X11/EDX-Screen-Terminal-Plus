'use strict';
// Settings live next to the server: <server>/edx-terminal.json (safe to edit by hand).
// Private data (accounts, shares, certificates, logs) lives in <server>/.edx-terminal/,
// which the file manager, FTP and share links can never open.

const fs = require('fs');
const path = require('path');
const util = require('./util');

const DATA_DIR = '.edx-terminal';
const CONFIG_FILE = 'edx-terminal.json';

function defaults() {
  return {
    panel: {
      host: '0.0.0.0',
      port: 25580,
      https: true,
      tlsCert: '',
      tlsKey: '',
      publicHost: '',
      openBrowser: true,
      theme: 'auto',
      title: ''
    },
    server: {
      jar: '',
      java: 'java',
      memoryMin: '2G',
      memoryMax: '4G',
      jvmArgs: [],
      serverArgs: ['--nogui'],
      command: null,
      autoStart: false,
      autoRestart: true,
      stopTimeoutSeconds: 60
    },
    ftp: {
      enabled: false,
      host: '0.0.0.0',
      port: 2121,
      passivePortMin: 50000,
      passivePortMax: 50010,
      passiveAddress: '',
      requireTls: true
    },
    share: { enabled: true, defaultHours: 24 },
    backups: { folder: 'backups', keep: 10, include: [],
      // Automatic backups: every 5, 10 or 24 hours (or any 1-168), only when the server has been used
      auto: { enabled: true, hours: 10, what: 'world', keep: 10, onlyWhenUsed: true } },
    network: { upnp: false, upnpGamePort: true, upnpPanel: false, upnpFtp: false },
    plugins: { defaultSource: 'modrinth' },
    // Updates of the panel itself from GitHub: 'release' (recommended), 'main' (every change) or 'off'
    updates: { channel: 'release', auto: true, checkHours: 6 },
    schedules: []
  };
}

function merge(base, extra) {
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return base;
  Object.keys(extra).forEach(function (k) {
    if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) &&
        extra[k] && typeof extra[k] === 'object' && !Array.isArray(extra[k])) {
      merge(base[k], extra[k]);
    } else if (extra[k] !== undefined) {
      base[k] = extra[k];
    }
  });
  return base;
}

// Reads a Windows .bat or a shell start script and pulls out the java line, so the
// panel starts the server exactly the way the owner already does.
function importStartScript(serverDir) {
  const names = fs.readdirSync(serverDir).filter(function (n) {
    return /\.(bat|cmd|sh)$/i.test(n) && !/edx/i.test(n);
  }).sort();
  for (let i = 0; i < names.length; i++) {
    let text;
    try { text = fs.readFileSync(path.join(serverDir, names[i]), 'utf8'); } catch (e) { continue; }
    const lines = text.split(/\r?\n/);
    for (let j = 0; j < lines.length; j++) {
      const line = lines[j].trim();
      if (!/(^|[\s"\/\\])java(\.exe|w\.exe)?"?\s/i.test(line) || !/-jar\s/i.test(line)) continue;
      const parts = splitArgs(line);
      const javaIdx = parts.findIndex(function (p) { return /(^|[\/\\])javaw?(\.exe)?$/i.test(p); });
      const jarIdx = parts.indexOf('-jar');
      if (javaIdx < 0 || jarIdx < 0 || !parts[jarIdx + 1]) continue;
      const result = { from: names[i], java: parts[javaIdx], jvmArgs: [], serverArgs: [], jar: parts[jarIdx + 1] };
      parts.slice(javaIdx + 1, jarIdx).forEach(function (a) {
        let m = /^-Xms(\S+)$/i.exec(a);
        if (m) { result.memoryMin = m[1]; return; }
        m = /^-Xmx(\S+)$/i.exec(a);
        if (m) { result.memoryMax = m[1]; return; }
        result.jvmArgs.push(a);
      });
      result.serverArgs = parts.slice(jarIdx + 2).filter(function (a) { return !/^(%\*|\$@|"\$@")$/.test(a); });
      return result;
    }
  }
  return null;
}

function splitArgs(line) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(line))) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

function findServerJar(serverDir) {
  const jars = fs.readdirSync(serverDir).filter(function (n) { return /\.jar$/i.test(n); });
  if (!jars.length) return '';
  const preferred = jars.filter(function (n) { return /paper|purpur|spigot|server|craftbukkit/i.test(n); });
  const pick = preferred.length ? preferred : jars;
  pick.sort(function (a, b) {
    return fs.statSync(path.join(serverDir, b)).size - fs.statSync(path.join(serverDir, a)).size;
  });
  return pick[0];
}

class Config {
  constructor(serverDir) {
    this.serverDir = path.resolve(serverDir);
    this.dataDir = path.join(this.serverDir, DATA_DIR);
    this.file = path.join(this.serverDir, CONFIG_FILE);
    util.mkdirp(this.dataDir);
    this.firstRun = !fs.existsSync(this.file);
    this.data = merge(defaults(), util.readJson(this.file, {}));
    if (this.firstRun) this.detect();
    this.save();
  }

  detect() {
    const s = this.data.server;
    const imported = importStartScript(this.serverDir);
    if (imported) {
      s.jar = imported.jar;
      s.java = imported.java;
      if (imported.memoryMin) s.memoryMin = imported.memoryMin;
      if (imported.memoryMax) s.memoryMax = imported.memoryMax;
      s.jvmArgs = imported.jvmArgs;
      s.serverArgs = imported.serverArgs.length ? imported.serverArgs : ['--nogui'];
      this.importedFrom = imported.from;
    }
    if (!s.jar) s.jar = findServerJar(this.serverDir);
    const props = path.join(this.serverDir, 'server.properties');
    if (fs.existsSync(props)) {
      const m = /^motd=(.*)$/m.exec(fs.readFileSync(props, 'utf8'));
      if (m) this.data.panel.title = m[1].replace(/§./g, '').replace(/\\n.*$/, '').trim().slice(0, 60);
    }
  }

  get(section) { return this.data[section]; }

  update(section, values) {
    this.data[section] = merge(this.data[section] || {}, values);
    this.save();
  }

  save() { util.writeJson(this.file, this.data); }

  dataPath() {
    return path.join.apply(path, [this.dataDir].concat(Array.prototype.slice.call(arguments)));
  }
}

module.exports = { Config: Config, DATA_DIR: DATA_DIR, CONFIG_FILE: CONFIG_FILE, splitArgs: splitArgs,
  importStartScript: importStartScript, findServerJar: findServerJar, defaults: defaults };
