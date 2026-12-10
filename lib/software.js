'use strict';
// Server software downloads: Paper (Fill API v3) and Fabric (meta.fabricmc.net).
// The new jar replaces the configured one (old one backed up), so start scripts keep working.

const fs = require('fs');
const path = require('path');
const util = require('./util');
const net = require('./net');
const zip = require('./zip');

const PAPER = 'https://fill.papermc.io/v3/projects/paper';
const FABRIC = 'https://meta.fabricmc.net/v2';

class Software {
  constructor(config, proc, log) {
    this.config = config;
    this.proc = proc;
    this.log = log || function () {};
    this.cache = {};
  }

  async cached(key, ms, fn) {
    const c = this.cache[key];
    if (c && Date.now() - c.at < ms) return c.value;
    const value = await fn();
    this.cache[key] = { at: Date.now(), value: value };
    return value;
  }

  // What's in the current jar: version.json holds the Minecraft version and data pack format.
  current() {
    const s = this.config.get('server');
    const jar = s.jar ? path.join(this.config.serverDir, s.jar) : null;
    const out = { jar: s.jar || null, exists: !!(jar && fs.existsSync(jar)), type: 'unknown', minecraft: null, dataFormat: null, javaVersion: null };
    if (!out.exists) return out;
    out.size = fs.statSync(jar).size;
    try {
      const v = zip.readEntry(jar, 'version.json', 256 * 1024);
      if (v) {
        const j = JSON.parse(v.data.toString('utf8'));
        out.minecraft = j.id || j.name || null;
        out.javaVersion = j.java_version || null;
        const pv = j.pack_version || {};
        out.dataFormat = typeof pv === 'object' ? [pv.data_major || pv.data || null, pv.data_minor || 0] : [pv, 0];
      }
      const m = zip.readEntry(jar, 'META-INF/MANIFEST.MF', 64 * 1024);
      const mf = m ? m.data.toString('utf8') : '';
      if (/paperclip/i.test(mf)) out.type = 'paper';
      else if (/fabric/i.test(mf) || zip.readEntry(jar, 'install.properties', 64 * 1024)) out.type = 'fabric';
      else if (/net\.minecraft\.(server\.)?Main|bundler/i.test(mf)) out.type = 'vanilla';
      if (out.type === 'fabric' && !out.minecraft) {
        const ip = zip.readEntry(jar, 'install.properties', 64 * 1024);
        const g = ip && /game-version=(.+)/.exec(ip.data.toString('utf8'));
        if (g) out.minecraft = g[1].trim();
      }
    } catch (e) { /* unreadable jar: leave unknown */ }
    if (this.proc.version) out.running = this.proc.version;
    return out;
  }

  // ---- Paper
  paperVersions() {
    return this.cached('paper-versions', 30 * 60 * 1000, async function () {
      const j = await net.getJson(PAPER);
      if (!j || !j.versions) throw new Error('Paper\'s download service didn\'t answer.');
      const list = [];
      Object.keys(j.versions).forEach(function (group) { j.versions[group].forEach(function (v) { list.push(v); }); });
      return list;
    });
  }

  paperBuilds(version) {
    if (!/^[0-9A-Za-z.\-_]{1,32}$/.test(version || '')) throw new util.HttpError(400, 'Bad version.');
    return this.cached('paper-builds-' + version, 10 * 60 * 1000, async function () {
      const builds = await net.getJson(PAPER + '/versions/' + encodeURIComponent(version) + '/builds');
      if (!Array.isArray(builds)) throw new Error('No builds for ' + version + '.');
      return builds.map(function (b) {
        const d = (b.downloads || {})['server:default'] || {};
        return { id: b.id, channel: b.channel, time: b.time, name: d.name, size: d.size, url: d.url,
          sha256: (d.checksums || {}).sha256,
          changes: (b.commits || []).slice(0, 5).map(function (c) { return String(c.message || '').split('\n')[0]; }) };
      }).sort(function (a, b) { return b.id - a.id; });
    });
  }

  // ---- Fabric
  fabricVersions() {
    return this.cached('fabric-versions', 30 * 60 * 1000, async function () {
      const games = await net.getJson(FABRIC + '/versions/game');
      const loaders = await net.getJson(FABRIC + '/versions/loader');
      const installers = await net.getJson(FABRIC + '/versions/installer');
      return {
        games: (games || []).filter(function (g) { return g.stable; }).map(function (g) { return g.version; }),
        loader: ((loaders || []).filter(function (l) { return l.stable; })[0] || {}).version,
        installer: ((installers || []).filter(function (i) { return i.stable; })[0] || {}).version
      };
    });
  }

  async install(body, who) {
    if (this.proc.child) throw new util.HttpError(409, 'Stop the server first: the jar can\'t be swapped while it\'s running.');
    const s = this.config.get('server');
    const jarName = s.jar && /\.jar$/i.test(s.jar) ? s.jar : 'server.jar';
    const dest = path.join(this.config.serverDir, jarName);
    const tmp = this.config.dataPath('downloads', 'new-server.jar');
    let label;
    if (body.type === 'paper') {
      const builds = await this.paperBuilds(body.version);
      const build = body.build ? builds.find(function (b) { return String(b.id) === String(body.build); }) : builds[0];
      if (!build || !build.url) throw new util.HttpError(404, 'That Paper build wasn\'t found.');
      await net.download(build.url, tmp, { sha256: build.sha256, expectZip: true, maxBytes: 300 * 1024 * 1024 });
      label = 'Paper ' + body.version + ' build ' + build.id;
    } else if (body.type === 'fabric') {
      const fv = await this.fabricVersions();
      if (fv.games.indexOf(body.version) < 0) throw new util.HttpError(400, 'Fabric doesn\'t support that version.');
      const url = FABRIC + '/versions/loader/' + encodeURIComponent(body.version) + '/' + encodeURIComponent(fv.loader) +
        '/' + encodeURIComponent(fv.installer) + '/server/jar';
      await net.download(url, tmp, { expectZip: true, maxBytes: 50 * 1024 * 1024 });
      label = 'Fabric ' + body.version + ' (loader ' + fv.loader + ')';
    } else {
      throw new util.HttpError(400, 'Pick Paper or Fabric.');
    }
    if (fs.existsSync(dest)) {
      const backup = this.config.dataPath('jar-backups', util.stamp() + '-' + jarName);
      util.mkdirp(path.dirname(backup));
      fs.copyFileSync(dest, backup);
    }
    fs.copyFileSync(tmp, dest);
    fs.unlinkSync(tmp);
    if (!s.jar) this.config.update('server', { jar: jarName });
    this.log('installed server software', { what: label, by: who });
    this.proc.note('Installed ' + label + ' as ' + jarName + ' (the old jar was backed up).');
    return { installed: label, jar: jarName };
  }
}

module.exports = { Software: Software };
