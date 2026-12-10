'use strict';
// The command catalog (every installed plugin's commands, read from its plugin.yml, plus
// the main vanilla ones) for console autocomplete and the Commands page; EssentialsX
// quick actions; and a YAML indentation check for the file editor.

const fs = require('fs');
const path = require('path');
const util = require('./util');
const zip = require('./zip');

const VANILLA = {
  advancement: 'Gives or takes advancements.', attribute: 'Reads or changes an attribute, e.g. minecraft:scale for player size.',
  ban: 'Bans a player.', 'ban-ip': 'Bans an IP address.', banlist: 'Shows the ban list.', clear: 'Clears items from a player.',
  datapack: 'Lists, enables or disables datapacks.', defaultgamemode: 'Sets the default game mode.', deop: 'Removes operator status.',
  difficulty: 'Sets the difficulty.', effect: 'Adds or removes effects.', enchant: 'Enchants a held item.', execute: 'Runs a command in a context.',
  experience: 'Changes experience.', fill: 'Fills a region with a block.', function: 'Runs a datapack function.', gamemode: 'Sets a player\'s game mode.',
  gamerule: 'Reads or changes a game rule.', give: 'Gives an item.', kick: 'Kicks a player.', kill: 'Kills entities.', list: 'Lists online players.',
  locate: 'Finds the nearest structure or biome.', loot: 'Drops or gives loot from a loot table.', me: 'Sends an action message.',
  msg: 'Sends a private message.', op: 'Gives operator status.', pardon: 'Unbans a player.', 'pardon-ip': 'Unbans an IP.',
  particle: 'Shows particles.', playsound: 'Plays a sound.', recipe: 'Gives or takes recipes.', reload: 'Reloads datapacks.',
  'save-all': 'Saves the world.', 'save-off': 'Turns off automatic saving.', 'save-on': 'Turns automatic saving back on.',
  say: 'Broadcasts a message.', scoreboard: 'Manages scoreboards.', seed: 'Shows the world seed.', setblock: 'Places a block.',
  setworldspawn: 'Sets the world spawn.', spawnpoint: 'Sets a player\'s spawn.', spreadplayers: 'Spreads players out.', stop: 'Stops the server.',
  summon: 'Summons an entity.', tag: 'Manages entity tags.', team: 'Manages teams.', tellraw: 'Sends a JSON message.', tick: 'Controls the game tick rate.',
  time: 'Changes the time.', title: 'Shows titles.', tp: 'Teleports entities.', weather: 'Sets the weather.', whitelist: 'Manages the whitelist.',
  worldborder: 'Manages the world border.', xp: 'Changes experience.'
};
const PAPER_EXTRA = { tps: 'Shows ticks per second (20 is perfect).', mspt: 'Shows milliseconds per tick.', plugins: 'Lists plugins.', version: 'Shows the server version.', paper: 'Paper\'s own commands.', timings: 'Old profiler (use spark instead).' };

function readPluginYml(jar) {
  try {
    const e = zip.readEntry(jar, ['plugin.yml', 'paper-plugin.yml'], 2 * 1024 * 1024);
    return e ? e.data.toString('utf8') : null;
  } catch (err) { return null; }
}

// Pulls the commands: block out of plugin.yml without a YAML library.
function parseCommands(text) {
  const out = {};
  const lines = text.split(/\r?\n/);
  let i = lines.findIndex(function (l) { return /^commands:\s*$/.test(l); });
  if (i < 0) return out;
  let cmdIndent = -1;
  let current = null;
  for (i = i + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const indent = line.match(/^ */)[0].length;
    if (indent === 0) break;
    const m = /^(\s*)([^\s:#][^:]*):\s*(.*)$/.exec(line);
    if (!m) continue;
    if (cmdIndent < 0) cmdIndent = indent;
    if (indent === cmdIndent) {
      current = m[2].replace(/^['"]|['"]$/g, '').trim().toLowerCase();
      out[current] = { description: '', usage: '', aliases: [] };
    } else if (current && indent > cmdIndent) {
      const key = m[2].trim();
      let v = m[3].trim().replace(/^['"]|['"]$/g, '');
      if (key === 'description') out[current].description = v;
      else if (key === 'usage') out[current].usage = v.replace(/<command>/g, current);
      else if (key === 'aliases') {
        if (/^\[.*\]$/.test(v)) out[current].aliases = v.slice(1, -1).split(',').map(function (s) { return s.trim().replace(/^['"]|['"]$/g, ''); }).filter(Boolean);
        else if (v) out[current].aliases = [v];
        else {
          const list = [];
          while (i + 1 < lines.length && /^\s+-\s+/.test(lines[i + 1])) { i++; list.push(lines[i].replace(/^\s+-\s+/, '').replace(/^['"]|['"]$/g, '').trim()); }
          out[current].aliases = list;
        }
      }
    }
  }
  return out;
}

class Commands {
  constructor(config, plugins) {
    this.config = config;
    this.plugins = plugins;
    this.cache = null;
  }

  catalog() {
    const dir = path.join(this.config.serverDir, 'plugins');
    let sig = '';
    let jars = [];
    try {
      jars = fs.readdirSync(dir).filter(function (n) { return /\.jar$/i.test(n); });
      sig = jars.map(function (n) { return n + fs.statSync(path.join(dir, n)).mtimeMs; }).join('|');
    } catch (e) { /* no plugins folder */ }
    if (this.cache && this.cache.sig === sig) return this.cache.value;
    const list = [];
    Object.keys(VANILLA).forEach(function (c) { list.push({ name: c, source: 'Minecraft', description: VANILLA[c], usage: '/' + c, aliases: [] }); });
    Object.keys(PAPER_EXTRA).forEach(function (c) { list.push({ name: c, source: 'Paper', description: PAPER_EXTRA[c], usage: '/' + c, aliases: [] }); });
    jars.forEach(function (n) {
      const text = readPluginYml(path.join(dir, n));
      if (!text) return;
      const pname = (/^name:\s*['"]?([^'"\r\n]+)/m.exec(text) || [])[1] || n;
      const cmds = parseCommands(text);
      Object.keys(cmds).forEach(function (c) {
        list.push({ name: c, source: pname.trim(), description: cmds[c].description, usage: cmds[c].usage || '/' + c, aliases: cmds[c].aliases });
      });
    });
    // Everything the server itself listed with /help (plugins that register commands in code,
    // Brigadier commands, datapack functions...). Fills in what plugin.yml files don't say.
    const scanned = this.scanned();
    if (scanned) {
      const have = {};
      list.forEach(function (c) { have[c.name.toLowerCase()] = c; c.aliases.forEach(function (a) { have[String(a).toLowerCase()] = c; }); });
      scanned.commands.forEach(function (c) {
        const known = have[c.name];
        if (known) { if (!known.description && c.description) known.description = c.description; return; }
        list.push({ name: c.name, source: c.plugin || 'Server', description: c.description, usage: '/' + c.name, aliases: [], fromServer: true });
      });
    }
    list.sort(function (a, b) { return a.name.localeCompare(b.name); });
    const value = { commands: list, essentials: this.essentials(jars), scannedAt: scanned ? scanned.at : null, scannedCount: scanned ? scanned.commands.length : 0 };
    this.cache = { sig: sig + '|' + (scanned ? scanned.at : ''), value: value };
    return value;
  }

  scannedFile() { return this.config.dataPath('server-commands.json'); }

  // True if the server's command list was never read, or plugins/datapacks changed since.
  needsScan() {
    const s = this.scanned();
    if (!s) return true;
    let newest = 0;
    const dirs = [path.join(this.config.serverDir, 'plugins'), path.join(this.config.serverDir, 'mods')];
    dirs.forEach(function (d) {
      try { fs.readdirSync(d).forEach(function (n) { if (/\.jar$/i.test(n)) newest = Math.max(newest, fs.statSync(path.join(d, n)).mtimeMs); }); } catch (e) { /* none */ }
      try { newest = Math.max(newest, fs.statSync(d).mtimeMs); } catch (e) { /* none */ }
    });
    return newest > s.at;
  }

  scanned() {
    const s = util.readJson(this.scannedFile(), null);
    return s && Array.isArray(s.commands) ? s : null;
  }

  // Asks the running server for every command it knows (/help lists them all to the console in
  // one page) and remembers the answer. Resolves with { at, commands }.
  scanServer(proc) {
    const self = this;
    if (!proc.child || proc.state !== 'running') return Promise.reject(new util.HttpError(409, 'Start the server first: the list comes from the running server.'));
    return new Promise(function (resolve) {
      const found = {};
      let topics = {};
      let last = Date.now();
      let header = false;
      const onLine = function (l) {
        if (l.kind === 'cmd' || l.kind === 'panel') return;
        const b = proc.constructor.body(l.text);
        let m;
        if (/Help: Index/i.test(b)) { header = true; last = Date.now(); return; }
        if ((m = /^\/([^\s:]+):\s*(.*)$/.exec(b))) {
          const name = m[1].toLowerCase();
          if (name.indexOf(':') < 0) found[name] = m[2].replace(/\u00a7./g, '').trim();
          last = Date.now();
        } else if ((m = /^([A-Za-z0-9_.-]+):\s*All commands for (.+)$/.exec(b))) {
          topics[m[1].toLowerCase()] = m[2].trim();
          last = Date.now();
        }
      };
      proc.on('line', onLine);
      const started = Date.now();
      try { proc.send('help', 'panel: reading the command list'); } catch (e) { /* handled by the timeout */ }
      const timer = setInterval(function () {
        const quiet = Date.now() - last > 1500;
        if ((quiet && (header || Object.keys(found).length)) || Date.now() - started > 15000) {
          clearInterval(timer);
          proc.removeListener('line', onLine);
          const commands = Object.keys(found).sort().map(function (n) {
            // Bukkit describes plugin commands as "A command from <plugin>" style text sometimes
            return { name: n, description: found[n] === 'A Mojang provided command.' ? '' : found[n] };
          });
          const value = { at: Date.now(), commands: commands, plugins: Object.keys(topics).map(function (k) { return topics[k]; }) };
          if (commands.length) {
            try { util.writeJson(self.scannedFile(), value); } catch (e) { /* not fatal */ }
            self.cache = null;
          }
          resolve(value);
        }
      }, 250);
      if (timer.unref) timer.unref();
    });
  }

  // EssentialsX: kits and warps for the quick-action dropdowns.
  essentials(jars) {
    if (!jars.some(function (n) { return /^EssentialsX?[-_ ]?\d|^EssentialsX\.jar$|^EssentialsX-/i.test(n); })) return null;
    const base = path.join(this.config.serverDir, 'plugins', 'Essentials');
    const kits = [];
    try {
      const text = fs.readFileSync(path.join(base, 'kits.yml'), 'utf8');
      let inKits = false;
      let indent = -1;
      text.split(/\r?\n/).forEach(function (l) {
        if (/^kits:\s*$/.test(l)) { inKits = true; return; }
        if (!inKits || !l.trim() || /^\s*#/.test(l)) return;
        const ind = l.match(/^ */)[0].length;
        if (ind === 0) { inKits = false; return; }
        const m = /^\s*([^\s:#]+):\s*$/.exec(l);
        if (indent < 0 && m) indent = ind;
        if (m && ind === indent) kits.push(m[1]);
      });
    } catch (e) { /* no kits.yml */ }
    let warps = [];
    try {
      warps = fs.readdirSync(path.join(base, 'warps')).filter(function (n) { return /\.yml$/i.test(n); }).map(function (n) {
        const t = fs.readFileSync(path.join(base, 'warps', n), 'utf8');
        return ((/^name:\s*['"]?([^'"\r\n]+)/m.exec(t) || [])[1] || n.replace(/\.yml$/i, '')).trim();
      });
    } catch (e) { /* no warps */ }
    return { kits: kits, warps: warps };
  }
}

// EssentialsX quick actions. Each builds one command from checked arguments only.
const NAME_RE = /^[A-Za-z0-9_.-]{1,40}$/;
function essentialsCommand(action, name, a) {
  a = a || {};
  const amount = function () {
    const n = Number(a.amount);
    if (!isFinite(n) || n < 0 || n > 1e12) throw new util.HttpError(400, 'Enter an amount.');
    return String(Math.round(n * 100) / 100);
  };
  const duration = function () {
    const d = String(a.duration || '').replace(/\s+/g, '');
    if (!/^(\d+(y|mo|w|d|h|m|s))+$/i.test(d)) throw new util.HttpError(400, 'Durations look like 30m, 2h, 7d or 1w2d.');
    return d;
  };
  const text = function (max) {
    return String(a.reason || a.message || '').replace(/[\r\n]/g, ' ').slice(0, max || 200).trim();
  };
  const onOff = a.state === 'on' || a.state === 'off' ? ' ' + a.state : '';
  switch (action) {
    case 'heal': return 'heal ' + name;
    case 'feed': return 'feed ' + name;
    case 'fly': return 'fly ' + name + onOff;
    case 'god': return 'god ' + name + onOff;
    case 'vanish': return 'vanish ' + name + onOff;
    case 'mute': return 'mute ' + name + (a.duration ? ' ' + duration() : '') + (text() ? ' ' + text() : '');
    case 'tempban': return 'tempban ' + name + ' ' + duration() + (text() ? ' ' + text() : '');
    case 'eco-give': return 'eco give ' + name + ' ' + amount();
    case 'eco-take': return 'eco take ' + name + ' ' + amount();
    case 'eco-set': return 'eco set ' + name + ' ' + amount();
    case 'balance': return 'balance ' + name;
    case 'seen': return 'seen ' + name;
    case 'whois': return 'whois ' + name;
    case 'kit':
      if (!NAME_RE.test(a.kit || '')) throw new util.HttpError(400, 'Pick a kit.');
      return 'kit ' + a.kit + ' ' + name;
    case 'warp':
      if (!NAME_RE.test(a.warp || '')) throw new util.HttpError(400, 'Pick a warp.');
      return 'warp ' + a.warp + ' ' + name;
    case 'nick': {
      const nick = String(a.nick || '').trim();
      if (nick !== 'off' && (!nick || nick.length > 32 || /[\s\r\n]/.test(nick))) throw new util.HttpError(400, 'Nicknames are one word, up to 32 characters (or "off").');
      return 'nick ' + name + ' ' + nick;
    }
    case 'broadcast': {
      const msg = text(256);
      if (!msg) throw new util.HttpError(400, 'Type a message.');
      return 'broadcast ' + msg;
    }
    default: throw new util.HttpError(400, 'Unknown Essentials action.');
  }
}

// Finds YAML indentation mistakes like the one that breaks a config: a line that
// steps back to an indent no parent used, or a tab character.
function lintYaml(text) {
  const problems = [];
  const stack = [0];
  let blockScalar = -1;
  text.split(/\r?\n/).forEach(function (line, i) {
    const n = i + 1;
    if (/^\s*$/.test(line) || /^\s*#/.test(line)) return;
    const lead = line.match(/^[ \t]*/)[0];
    if (lead.indexOf('\t') >= 0) { problems.push({ line: n, message: 'Uses a tab. YAML only allows spaces for indentation.' }); return; }
    const indent = lead.length;
    if (blockScalar >= 0) { if (indent > blockScalar) return; blockScalar = -1; }
    const content = line.slice(indent);
    if (indent > stack[stack.length - 1]) stack.push(indent);
    else {
      while (stack.length && indent < stack[stack.length - 1]) stack.pop();
      if (!stack.length || stack[stack.length - 1] !== indent) {
        problems.push({ line: n, message: 'The indentation (' + indent + ' spaces) doesn\'t line up with the lines above it.' });
        stack.push(indent);
      }
    }
    if (/[:-]\s*[|>][+-]?\d*\s*$/.test(content)) blockScalar = indent;
    const q = content.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '');
    if ((q.match(/"/g) || []).length % 2 || (q.match(/'/g) || []).length % 2) {
      if (!/\w'\w/.test(q)) problems.push({ line: n, message: 'A quote isn\'t closed.' });
    }
  });
  return problems;
}

module.exports = { Commands: Commands, parseCommands: parseCommands, essentialsCommand: essentialsCommand, lintYaml: lintYaml };
