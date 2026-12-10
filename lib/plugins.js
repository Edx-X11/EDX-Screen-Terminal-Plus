'use strict';
// Plugins (Paper), mods (Fabric) and datapacks: browse and install from Modrinth or
// SpigotMC (via the Spiget API), see what's installed, check for updates by file hash,
// turn things on/off, and create a new datapack with the right layout.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const util = require('./util');
const net = require('./net');
const zip = require('./zip');

const MODRINTH = 'https://api.modrinth.com/v2';
const SPIGET = 'https://api.spiget.org/v2';
const PLUGIN_LOADERS = ['paper', 'spigot', 'bukkit', 'purpur', 'folia'];

// Reads simple top-level "key: value" lines from plugin.yml / paper-plugin.yml.
function readYamlTop(text) {
  const out = {};
  text.split(/\r?\n/).forEach(function (line) {
    const m = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (!m) return;
    let v = m[2].trim().replace(/\s+#.*$/, '');
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map(function (s) { return s.trim().replace(/^['"]|['"]$/g, ''); }).join(', ');
    out[m[1]] = v.replace(/^['"]|['"]$/g, '');
  });
  return out;
}

// Since 1.21.9 (data format 82+) packs should declare min_format and max_format.
function metaNote(pack) {
  if (pack.min_format !== undefined && pack.max_format !== undefined) return null;
  if (pack.pack_format === undefined) return 'pack.mcmeta has no format fields, so Minecraft won\'t load this pack.';
  let lo = pack.pack_format;
  let hi = pack.pack_format;
  const sf = pack.supported_formats;
  if (Array.isArray(sf) && sf.length === 2) { lo = sf[0]; hi = sf[1]; }
  else if (sf && typeof sf === 'object' && sf.min_inclusive !== undefined) { lo = sf.min_inclusive; hi = sf.max_inclusive; }
  return 'Uses only the old "pack_format" fields. Since Minecraft 1.21.9 packs should also have ' +
    '"min_format": ' + lo + ', "max_format": ' + hi + ' in pack.mcmeta.';
}

function sha1File(file) { return util.hashFile('sha1', file); }

// Compares version strings like "2.22.1", "v5.5.18", "1.10.142-paper", "2.21.0-dev+12".
// Returns 1 if a is newer, -1 if older, 0 if the same, NaN if they can't be compared.
function compareVersions(a, b) {
  if (!a || !b) return NaN;
  const clean = function (v) { return String(v).trim().toLowerCase().replace(/^v(?=\d)/, ''); };
  const A = clean(a), B = clean(b);
  if (A === B) return 0;
  // Compare the main number part ("2.21.0" of "2.21.0-dev+12"); suffixes are only tie-breakers
  const core = function (v) { return (v.split(/[-+\s(]/)[0].match(/\d+/g)) || v.match(/\d+/g); };
  const na = core(A), nb = core(B);
  if (!na || !nb) return NaN;
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const x = parseInt(na[i] || '0', 10), y = parseInt(nb[i] || '0', 10);
    if (x !== y) return x > y ? 1 : -1;
  }
  // Same numbers: a pre-release (-beta, -snapshot, -dev) is older than the plain release
  const pre = function (v) { return /(alpha|beta|pre|rc|snapshot|dev)/.test(v); };
  if (pre(A) !== pre(B)) return pre(A) ? -1 : 1;
  return 0;
}

// Runs fn on each item with at most `limit` running at once.
async function eachLimit(list, limit, fn) {
  let i = 0;
  const workers = [];
  for (let w = 0; w < Math.min(limit, list.length); w++) {
    workers.push((async function () { while (i < list.length) { const item = list[i++]; await fn(item); } })());
  }
  await Promise.all(workers);
}

class Plugins {
  constructor(config, software, log) {
    this.config = config;
    this.software = software;
    this.log = log || function () {};
    // Online lookups go through here so tests can answer them without the internet
    this.api = { getJson: function (u) { return net.getJson(u); }, postJson: postJson };
  }

  kind() {
    const cur = this.software.current();
    return cur.type === 'fabric' ? 'mod' : 'plugin';
  }

  folder() {
    return path.join(this.config.serverDir, this.kind() === 'mod' ? 'mods' : 'plugins');
  }

  worldFolder() {
    let level = 'world';
    try {
      const m = /^level-name=(.*)$/m.exec(fs.readFileSync(path.join(this.config.serverDir, 'server.properties'), 'utf8'));
      if (m && m[1].trim()) level = m[1].trim();
    } catch (e) { /* default */ }
    return path.join(this.config.serverDir, level.replace(/[\\/]+/g, '_').replace(/^\.+/, ''));
  }

  datapackFolder() { return path.join(this.worldFolder(), 'datapacks'); }

  installed() {
    const dir = this.folder();
    const kind = this.kind();
    util.mkdirp(dir);
    const list = fs.readdirSync(dir).filter(function (n) { return /\.jar(\.disabled)?$/i.test(n); }).map(function (n) {
      const full = path.join(dir, n);
      const info = { file: n, enabled: !/\.disabled$/i.test(n), size: fs.statSync(full).size, name: n.replace(/\.jar(\.disabled)?$/i, '') };
      try {
        const names = kind === 'mod' ? ['fabric.mod.json'] : ['paper-plugin.yml', 'plugin.yml'];
        const e = zip.readEntry(full, names, 512 * 1024);
        if (e && /\.json$/.test(e.name)) {
          const j = JSON.parse(e.data.toString('utf8'));
          info.name = j.name || j.id || info.name; info.version = j.version; info.description = j.description;
          info.authors = (j.authors || []).map(function (a) { return typeof a === 'string' ? a : a.name; }).join(', ');
        } else if (e) {
          const y = readYamlTop(e.data.toString('utf8'));
          info.name = y.name || info.name; info.version = y.version; info.description = y.description;
          info.authors = y.authors || y.author; info.paper = e.name === 'paper-plugin.yml';
        }
      } catch (err) { info.broken = true; }
      return info;
    });
    list.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }); });
    return { kind: kind, folder: path.relative(this.config.serverDir, dir), items: list };
  }

  datapacks() {
    const dir = this.datapackFolder();
    if (!fs.existsSync(dir)) return { folder: path.relative(this.config.serverDir, dir), items: [] };
    const items = fs.readdirSync(dir).filter(function (n) { return n !== '.DS_Store'; }).map(function (n) {
      const full = path.join(dir, n);
      const st = fs.statSync(full);
      let description = '';
      let note = null;
      try {
        const meta = st.isDirectory() ? fs.readFileSync(path.join(full, 'pack.mcmeta'), 'utf8')
          : (zip.readEntry(full, 'pack.mcmeta', 64 * 1024) || { data: Buffer.from('{}') }).data.toString('utf8');
        const pack = JSON.parse(meta).pack || {};
        const d = pack.description;
        description = typeof d === 'string' ? d : (d && d.text) || JSON.stringify(d || '');
        note = metaNote(pack);
      } catch (e) { note = 'pack.mcmeta is missing or isn\'t valid JSON, so Minecraft won\'t load this pack.'; }
      return { file: n, folder: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, description: description.replace(/\u00a7./g, ''), note: note };
    });
    return { folder: path.relative(this.config.serverDir, dir), items: items };
  }

  // ---- search
  async search(q) {
    const source = q.source === 'spigot' ? 'spigot' : 'modrinth';
    const type = q.type === 'datapack' ? 'datapack' : this.kind();
    if (source === 'spigot') {
      if (type !== 'plugin') throw new util.HttpError(400, 'SpigotMC only has plugins. Use Modrinth for mods and datapacks.');
      return this.searchSpigot(q);
    }
    return this.searchModrinth(q, type);
  }

  async searchModrinth(q, type) {
    const mc = this.software.current().minecraft;
    const facets = [['project_type:' + (type === 'datapack' ? 'datapack' : type === 'mod' ? 'mod' : 'plugin')]];
    if (type === 'plugin') facets.push(PLUGIN_LOADERS.map(function (l) { return 'categories:' + l; }));
    if (type === 'mod') facets.push(['categories:fabric']);
    if (q.category && /^[a-z0-9-]{1,40}$/.test(q.category)) facets.push(['categories:' + q.category]);
    if (mc && q.anyVersion !== '1') facets.push(['versions:' + mc]);
    const index = ['relevance', 'downloads', 'follows', 'newest', 'updated'].indexOf(q.sort) >= 0 ? q.sort : 'relevance';
    const offset = Math.max(0, Math.min(1000, parseInt(q.offset, 10) || 0));
    const url = MODRINTH + '/search?query=' + encodeURIComponent(String(q.q || '').slice(0, 100)) +
      '&facets=' + encodeURIComponent(JSON.stringify(facets)) + '&index=' + index + '&limit=20&offset=' + offset;
    const j = await net.getJson(url);
    return {
      source: 'modrinth', type: type, minecraft: mc, total: j ? j.total_hits : 0,
      hits: ((j && j.hits) || []).map(function (h) {
        return { id: h.project_id, slug: h.slug, title: h.title, description: h.description, author: h.author,
          downloads: h.downloads, icon: h.icon_url, categories: h.categories || [], updated: h.date_modified,
          url: 'https://modrinth.com/' + (h.project_type || type) + '/' + h.slug };
      })
    };
  }

  async searchSpigot(q) {
    const fields = 'id,name,tag,downloads,rating,external,premium,file,testedVersions,icon,updateDate';
    const sort = q.sort === 'newest' || q.sort === 'updated' ? '-updateDate' : '-downloads';
    const page = Math.floor((parseInt(q.offset, 10) || 0) / 20) + 1;
    const query = String(q.q || '').trim().slice(0, 100);
    const url = query
      ? SPIGET + '/search/resources/' + encodeURIComponent(query) + '?field=name&size=20&page=' + page + '&sort=' + sort + '&fields=' + fields
      : SPIGET + '/resources/free?size=20&page=' + page + '&sort=' + sort + '&fields=' + fields;
    const list = await net.getJson(url);
    return {
      source: 'spigot', type: 'plugin', minecraft: this.software.current().minecraft,
      hits: (list || []).map(function (r) {
        return { id: r.id, title: r.name, description: r.tag, downloads: r.downloads,
          rating: r.rating ? Math.round(r.rating.average * 10) / 10 : null,
          icon: r.icon && r.icon.url ? 'https://www.spigotmc.org/' + r.icon.url : null,
          premium: !!r.premium, external: !!r.external, tested: r.testedVersions || [],
          url: 'https://www.spigotmc.org/resources/' + r.id + '/' };
      })
    };
  }

  // ---- install
  async install(body, who) {
    const source = body.source === 'spigot' ? 'spigot' : 'modrinth';
    const type = body.type === 'datapack' ? 'datapack' : this.kind();
    const dir = type === 'datapack' ? this.datapackFolder() : this.folder();
    util.mkdirp(dir);
    let result;
    if (source === 'modrinth') {
      if (!/^[A-Za-z0-9]{4,20}$/.test(String(body.id || ''))) throw new util.HttpError(400, 'Bad project id.');
      const mc = this.software.current().minecraft;
      const loaders = type === 'datapack' ? ['datapack'] : type === 'mod' ? ['fabric'] : PLUGIN_LOADERS;
      let url = MODRINTH + '/project/' + body.id + '/version?loaders=' + encodeURIComponent(JSON.stringify(loaders));
      if (mc && body.anyVersion !== true) url += '&game_versions=' + encodeURIComponent(JSON.stringify([mc]));
      const versions = await net.getJson(url);
      if (!versions || !versions.length) {
        throw new util.HttpError(404, 'No version of this ' + type + ' supports ' + (mc ? 'Minecraft ' + mc : 'your server') + ' yet.');
      }
      const v = versions.find(function (x) { return x.version_type === 'release'; }) || versions[0];
      const file = (v.files || []).find(function (f) { return f.primary; }) || (v.files || [])[0];
      if (!file) throw new util.HttpError(404, 'That version has no file.');
      const name = util.sanitizeFileName(file.filename, type === 'datapack' ? 'datapack.zip' : 'plugin.jar');
      await net.download(file.url, path.join(dir, name), { sha512: (file.hashes || {}).sha512, sha1: (file.hashes || {}).sha1,
        expectZip: true, maxBytes: 200 * 1024 * 1024 });
      result = { file: name, version: v.version_number, name: v.name };
    } else {
      const id = parseInt(body.id, 10);
      if (!(id > 0)) throw new util.HttpError(400, 'Bad resource id.');
      const r = await net.getJson(SPIGET + '/resources/' + id);
      if (!r) throw new util.HttpError(404, 'That SpigotMC resource wasn\'t found.');
      if (r.premium) throw new util.HttpError(400, 'That\'s a paid plugin. Buy and download it on SpigotMC, then upload it in Files.');
      if (r.external || (r.file && r.file.type !== '.jar')) {
        throw new util.HttpError(400, 'This plugin is hosted outside SpigotMC, so it can\'t be downloaded automatically. Get it from: ' +
          ((r.file && r.file.externalUrl) || 'https://www.spigotmc.org/resources/' + id + '/'));
      }
      const name = util.sanitizeFileName(String(r.name || 'plugin').replace(/[^\w .()-]+/g, '').trim() + '.jar', 'plugin.jar');
      await net.download(SPIGET + '/resources/' + id + '/download', path.join(dir, name), { expectZip: true, maxBytes: 200 * 1024 * 1024 });
      let versionName = null;
      try { const lv = await net.getJson(SPIGET + '/resources/' + id + '/versions/latest'); versionName = lv && lv.name ? String(lv.name) : null; } catch (e) { /* fine */ }
      this.remember(name, { source: 'spigot', id: id, version: versionName, installed: Date.now() });
      result = { file: name, version: versionName, name: r.name };
    }
    this.log('installed ' + type, { source: source, file: result.file, by: who });
    return Object.assign({ type: type, needsRestart: type !== 'datapack' }, result);
  }

  // ---- update checks
  // Where things came from, for SpigotMC installs (Modrinth files are recognised by their hash).
  sourcesFile() { return this.config.dataPath('plugin-sources.json'); }
  sources() { return util.readJson(this.sourcesFile(), {}) || {}; }
  remember(file, info) {
    const all = this.sources();
    all[file] = info;
    try { util.writeJson(this.sourcesFile(), all); } catch (e) { /* not fatal */ }
  }

  // Checks every installed plugin/mod (target 'plugins') or datapack (target 'datapacks'):
  //  - on Modrinth (found by file hash): exact, and can update in one click
  //  - installed from SpigotMC by the panel: compares with Spiget's latest version, one click
  //  - anything else with a name and version (plugin.yml): looks it up on SpigotMC by name
  //    and compares version numbers; that's a hint with a link, not an automatic update
  // Returns { items: [{ file, name, current, source, status, latest, url, canUpdate }], updates, unknown }.
  async checkUpdates(target) {
    const self = this;
    const datapacks = target === 'datapacks';
    const kind = this.kind();
    const dir = datapacks ? this.datapackFolder() : this.folder();
    const mc = this.software.current().minecraft;
    const list = datapacks ? this.datapacks().items.map(function (d) { return { file: d.file, name: d.file, folder: d.folder }; })
      : this.installed().items.map(function (p) { return { file: p.file, name: p.name, version: p.version }; });
    const items = list.map(function (x) {
      return { file: x.file, name: x.name, current: x.version || null, source: 'unknown', status: 'unknown', latest: null, url: null, canUpdate: false, folder: !!x.folder };
    });
    if (!items.length) return { items: [], updates: [], unknown: [] };
    const byHash = {};
    for (let i = 0; i < items.length; i++) {
      if (items[i].folder) { items[i].status = 'local'; continue; }
      try { byHash[await sha1File(path.join(dir, items[i].file))] = items[i]; } catch (e) { /* unreadable */ }
    }
    const hashes = Object.keys(byHash);
    // 1. Modrinth, by hash. Asking for the newest version for our loader and Minecraft version.
    if (hashes.length) {
      const loaders = datapacks ? ['datapack'] : kind === 'mod' ? ['fabric'] : PLUGIN_LOADERS;
      const body = { hashes: hashes, algorithm: 'sha1', loaders: loaders };
      if (mc) body.game_versions = [mc];
      let res = {};
      try { res = (await self.api.postJson(MODRINTH + '/version_files/update', body)) || {}; } catch (e) { res = {}; }
      // Files Modrinth knows but with no build for this Minecraft version still count as "from Modrinth"
      let known = {};
      try { known = (await self.api.postJson(MODRINTH + '/version_files', { hashes: hashes, algorithm: 'sha1' })) || {}; } catch (e) { known = {}; }
      hashes.forEach(function (h) {
        const it = byHash[h];
        const latest = res[h];
        if (latest) {
          const file = (latest.files || []).find(function (f) { return f.primary; }) || (latest.files || [])[0];
          it.source = 'modrinth';
          it.url = 'https://modrinth.com/project/' + latest.project_id;
          it.project = latest.project_id;
          if (known[h] && known[h].version_number) it.current = known[h].version_number;
          if (file && (file.hashes || {}).sha1 !== h) {
            it.status = 'update'; it.latest = latest.version_number; it.canUpdate = true;
          } else { it.status = 'current'; it.latest = latest.version_number; }
        } else if (known[h]) {
          it.source = 'modrinth';
          it.url = 'https://modrinth.com/project/' + known[h].project_id;
          it.current = known[h].version_number || it.current;
          it.status = 'current';
          it.note = 'No newer build for Minecraft ' + (mc || 'this version') + ' on Modrinth.';
        }
      });
    }
    // 2. SpigotMC: what the panel installed from there, then a lookup by name for the rest
    if (!datapacks && kind === 'plugin') {
      const tracked = this.sources();
      const rest = items.filter(function (it) { return it.source === 'unknown' && !it.folder; });
      await eachLimit(rest, 4, async function (it) {
        const t = tracked[it.file];
        try {
          if (t && t.source === 'spigot' && t.id) {
            const latest = await self.api.getJson(SPIGET + '/resources/' + t.id + '/versions/latest');
            it.source = 'spigot';
            it.url = 'https://www.spigotmc.org/resources/' + t.id + '/';
            it.spigotId = t.id;
            it.latest = latest && latest.name ? String(latest.name) : null;
            it.current = it.current || t.version || null;
            const cmp = compareVersions(it.latest, t.version || it.current);
            it.status = it.latest && cmp > 0 ? 'update' : it.latest && cmp === 0 ? 'current' : it.latest ? 'maybe' : 'unknown';
            it.canUpdate = it.status === 'update' || it.status === 'maybe';
            return;
          }
          if (!it.name || !it.current) return;
          const found = await self.api.getJson(SPIGET + '/search/resources/' + encodeURIComponent(it.name) +
            '?field=name&size=8&sort=-downloads&fields=id,name,premium,external,version');
          const match = (found || []).find(function (r) { return String(r.name || '').toLowerCase().replace(/[^a-z0-9]/g, '') === it.name.toLowerCase().replace(/[^a-z0-9]/g, ''); });
          if (!match) return;
          const latest = await self.api.getJson(SPIGET + '/resources/' + match.id + '/versions/latest');
          if (!latest || !latest.name) return;
          it.source = 'spigot-name';
          it.url = 'https://www.spigotmc.org/resources/' + match.id + '/';
          it.latest = String(latest.name);
          const cmp = compareVersions(it.latest, it.current);
          it.status = cmp > 0 ? 'maybe' : cmp === 0 ? 'current' : 'unknown';
          it.note = 'Matched by name on SpigotMC. Check the page before updating.';
        } catch (e) { /* leave it unknown */ }
      });
    }
    items.forEach(function (it) { delete it.folder; });
    return {
      items: items,
      updates: items.filter(function (it) { return it.status === 'update'; }).map(function (it) { return { file: it.file, latest: it.latest, project: it.project, name: it.name }; }),
      unknown: items.filter(function (it) { return it.status === 'unknown' || it.status === 'local'; }).map(function (it) { return it.file; })
    };
  }

  async update(fileName, who, target) {
    const datapacks = target === 'datapacks';
    const dir = datapacks ? this.datapackFolder() : this.folder();
    const full = path.join(dir, util.sanitizeFileName(fileName));
    if (!fs.existsSync(full) || path.dirname(full) !== dir) throw new util.HttpError(404, 'Not installed.');
    const check = await this.checkUpdates(target);
    const u = check.items.find(function (x) { return x.file === path.basename(full); });
    if (!u || !u.canUpdate) throw new util.HttpError(409, 'No update found for that file.');
    let res;
    if (u.source === 'modrinth') res = await this.install({ source: 'modrinth', id: u.project, type: datapacks ? 'datapack' : this.kind(), anyVersion: false }, who);
    else if (u.source === 'spigot') res = await this.install({ source: 'spigot', id: u.spigotId, type: 'plugin' }, who);
    else throw new util.HttpError(409, 'Update this one from its page: ' + u.url);
    if (res.file !== path.basename(full)) {
      util.mkdirp(this.config.dataPath('plugin-backups'));
      fs.renameSync(full, this.config.dataPath('plugin-backups', util.stamp() + '-' + path.basename(full)));
      const all = this.sources();
      if (all[path.basename(full)]) { delete all[path.basename(full)]; try { util.writeJson(this.sourcesFile(), all); } catch (e) { /* ignore */ } }
    }
    return res;
  }

  toggle(fileName, enable, type) {
    const dir = type === 'datapack' ? this.datapackFolder() : this.folder();
    const name = path.basename(String(fileName || ''));
    const full = path.join(dir, name);
    if (!name || !fs.existsSync(full)) throw new util.HttpError(404, 'Not found.');
    if (type === 'datapack') throw new util.HttpError(400, 'Use /datapack enable or disable in the console for datapacks.');
    const target = enable ? full.replace(/\.disabled$/i, '') : (/\.disabled$/i.test(full) ? full : full + '.disabled');
    if (target !== full) fs.renameSync(full, target);
    return { file: path.basename(target), needsRestart: true };
  }

  remove(fileName, type) {
    const dir = type === 'datapack' ? this.datapackFolder() : this.folder();
    const name = path.basename(String(fileName || ''));
    const full = path.join(dir, name);
    if (!name || name === '.' || name === '..' || !fs.existsSync(full)) throw new util.HttpError(404, 'Not found.');
    util.mkdirp(this.config.dataPath('plugin-backups'));
    fs.renameSync(full, this.config.dataPath('plugin-backups', util.stamp() + '-' + name));
    return { removed: name, keptCopy: true };
  }

  // Makes data/<namespace>/{function,advancement,recipe,loot_table} plus load/tick tags,
  // using the data pack format read from the server jar (121.0 for Minecraft 26.3).
  createDatapack(body) {
    const ns = String(body.namespace || '').toLowerCase();
    if (!/^[a-z0-9_.-]{1,40}$/.test(ns) || ns === 'minecraft') {
      throw new util.HttpError(400, 'Namespaces use a-z, 0-9, _ . - and can\'t be "minecraft".');
    }
    const folderName = util.sanitizeFileName(body.name || ns, ns);
    const root = path.join(this.datapackFolder(), folderName);
    if (fs.existsSync(root)) throw new util.HttpError(409, 'A datapack with that name already exists.');
    const cur = this.software.current();
    const format = cur.dataFormat && cur.dataFormat[0] ? [cur.dataFormat[0], cur.dataFormat[1] || 0] : [121, 0];
    const description = String(body.description || 'Made with E_DX SCREEN TERMINAL PLUS').slice(0, 200);
    // From 1.21.9 (format 82+) packs use min_format/max_format and must not set pack_format.
    const meta = { pack: { description: description, min_format: format, max_format: format } };
    if (format[0] < 82) { delete meta.pack.min_format; delete meta.pack.max_format; meta.pack.pack_format = format[0]; }
    const files = {
      'pack.mcmeta': JSON.stringify(meta, null, 2) + '\n',
      ['data/' + ns + '/function/load.mcfunction']: '# Runs when the datapack loads (and on /reload).\ntellraw @a {"text":"' + folderName.replace(/["\\]/g, '') + ' loaded","color":"green"}\n',
      ['data/' + ns + '/function/tick.mcfunction']: '# Runs every game tick (20 times a second). Keep it light.\n',
      ['data/' + ns + '/advancement/.keep']: '',
      ['data/' + ns + '/recipe/.keep']: '',
      ['data/' + ns + '/loot_table/.keep']: '',
      'data/minecraft/tags/function/load.json': JSON.stringify({ values: [ns + ':load'] }, null, 2) + '\n',
      'data/minecraft/tags/function/tick.json': JSON.stringify({ values: [ns + ':tick'] }, null, 2) + '\n'
    };
    Object.keys(files).forEach(function (rel) {
      const full = path.join(root, rel);
      util.mkdirp(path.dirname(full));
      fs.writeFileSync(full, files[rel]);
    });
    return { folder: path.relative(this.config.serverDir, root).split(path.sep).join('/'), format: format,
      tip: 'Run /reload in the console (or restart) to load it.' };
  }
}

function postJson(url, body) {
  const https = require('https');
  const data = Buffer.from(JSON.stringify(body));
  return new Promise(function (resolve, reject) {
    const req = https.request(url, { method: 'POST', timeout: 20000, headers: {
      'User-Agent': util.USER_AGENT, 'Content-Type': 'application/json', 'Content-Length': data.length } }, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        if (res.statusCode >= 300) return reject(new Error('Modrinth answered ' + res.statusCode + '.'));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', function () { req.destroy(new Error('Modrinth timed out.')); });
    req.on('error', reject);
    req.end(data);
  });
}

module.exports = { compareVersions: compareVersions, Plugins: Plugins, readYamlTop: readYamlTop };
