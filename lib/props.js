'use strict';
// server.properties: read and write while keeping comments and order, with secrets hidden.

const fs = require('fs');
const path = require('path');
const util = require('./util');

const SECRET_KEYS = ['rcon.password', 'management-server-secret', 'management-server-tls-keystore-password'];
const HIDDEN = '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022';

// Friendly labels and input types for the common keys; anything else still shows as text.
const KNOWN = {
  'motd': { label: 'Message of the day', type: 'text', group: 'General' },
  'max-players': { label: 'Max players', type: 'number', group: 'General' },
  'difficulty': { label: 'Difficulty', type: 'select', options: ['peaceful', 'easy', 'normal', 'hard'], group: 'Gameplay' },
  'gamemode': { label: 'Default game mode', type: 'select', options: ['survival', 'creative', 'adventure', 'spectator'], group: 'Gameplay' },
  'hardcore': { label: 'Hardcore', type: 'bool', group: 'Gameplay' },
  'pvp': { label: 'PvP', type: 'bool', group: 'Gameplay' },
  'allow-flight': { label: 'Allow flight', type: 'bool', group: 'Gameplay' },
  'spawn-protection': { label: 'Spawn protection radius', type: 'number', group: 'Gameplay' },
  'white-list': { label: 'Whitelist on', type: 'bool', group: 'Access' },
  'enforce-whitelist': { label: 'Kick players not on the whitelist', type: 'bool', group: 'Access' },
  'online-mode': { label: 'Online mode (check Mojang accounts)', type: 'bool', group: 'Access' },
  'server-port': { label: 'Server port', type: 'number', group: 'Network' },
  'server-ip': { label: 'Server IP (blank = all)', type: 'text', group: 'Network' },
  'view-distance': { label: 'View distance', type: 'number', group: 'Performance' },
  'simulation-distance': { label: 'Simulation distance', type: 'number', group: 'Performance' },
  'level-name': { label: 'World folder', type: 'text', group: 'World' },
  'level-seed': { label: 'World seed', type: 'text', group: 'World' },
  'enable-rcon': { label: 'Enable RCON', type: 'bool', group: 'Network' },
  'rcon.password': { label: 'RCON password', type: 'secret', group: 'Network' },
  'management-server-secret': { label: 'Management server secret', type: 'secret', group: 'Network' },
  'management-server-tls-keystore-password': { label: 'Management keystore password', type: 'secret', group: 'Network' }
};

function unescape(v) {
  return v.replace(/\\(u[0-9a-fA-F]{4}|.)/g, function (m, c) {
    if (c[0] === 'u' && c.length === 5) return String.fromCharCode(parseInt(c.slice(1), 16));
    return { n: '\n', t: '\t', r: '\r', f: '\f' }[c] || c;
  });
}

function escape(v, isKey) {
  let out = String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
  if (isKey) out = out.replace(/([:= #!])/g, '\\$1');
  else out = out.replace(/:/g, '\\:').replace(/^([ #!])/, '\\$1');
  return out;
}

function parse(text) {
  const entries = [];
  text.split(/\r?\n/).forEach(function (raw) {
    const line = raw.replace(/^\s+/, '');
    if (!line || line[0] === '#' || line[0] === '!') { entries.push({ raw: raw }); return; }
    const m = /^((?:\\.|[^:=\s\\])+)\s*[:=]?\s*(.*)$/.exec(line);
    if (!m) { entries.push({ raw: raw }); return; }
    entries.push({ key: unescape(m[1]), value: unescape(m[2]) });
  });
  return entries;
}

function serialize(entries) {
  return entries.map(function (e) {
    return e.key === undefined ? e.raw : escape(e.key, true) + '=' + escape(e.value, false);
  }).join('\n').replace(/\n*$/, '\n');
}

class Properties {
  constructor(config) { this.file = path.join(config.serverDir, 'server.properties'); }

  read() {
    if (!fs.existsSync(this.file)) return [];
    return parse(fs.readFileSync(this.file, 'utf8'));
  }

  get(key) {
    const e = this.read().find(function (x) { return x.key === key; });
    return e ? e.value : undefined;
  }

  list() {
    return this.read().filter(function (e) { return e.key !== undefined; }).map(function (e) {
      const meta = KNOWN[e.key] || { label: e.key, type: /^(true|false)$/.test(e.value) ? 'bool' : 'text', group: 'Other' };
      const secret = SECRET_KEYS.indexOf(e.key) >= 0;
      return { key: e.key, value: secret ? (e.value ? HIDDEN : '') : e.value, secret: secret,
        label: meta.label, type: meta.type, options: meta.options, group: meta.group };
    });
  }

  update(changes) {
    const entries = this.read();
    Object.keys(changes || {}).forEach(function (key) {
      let value = changes[key];
      if (typeof value === 'boolean' || typeof value === 'number') value = String(value);
      if (typeof value !== 'string') throw new util.HttpError(400, 'Bad value for ' + key + '.');
      if (/[\u0000]/.test(key + value) || !key || /[\r\n]/.test(key)) throw new util.HttpError(400, 'Bad setting name.');
      if (SECRET_KEYS.indexOf(key) >= 0 && value === HIDDEN) return; // unchanged secret
      const e = entries.find(function (x) { return x.key === key; });
      if (e) e.value = value;
      else entries.push({ key: key, value: value });
    });
    util.writeFileAtomic(this.file, serialize(entries));
  }
}

module.exports = { Properties: Properties, parse: parse, serialize: serialize, HIDDEN: HIDDEN, SECRET_KEYS: SECRET_KEYS };
