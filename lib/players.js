'use strict';
// Players: who's online, whitelist, ops, bans, kicks and player size.
// While the server runs, changes go through console commands (so Minecraft stays the
// boss of its own files). While it's stopped, the JSON files are edited directly.
// Names can be odd: Bedrock players via Geyser/Floodgate get a prefix like ".Steve",
// and names like "null" or unusual lengths are fine. See util.checkPlayerName.

const fs = require('fs');
const path = require('path');
const util = require('./util');
const net = require('./net');

const SCALE_MIN = 0.0625;
const SCALE_MAX = 16;

class Players {
  constructor(config, proc, props) {
    this.config = config;
    this.proc = proc;
    this.props = props;
  }

  file(name) { return path.join(this.config.serverDir, name); }
  readList(name) { const v = util.readJson(this.file(name), []); return Array.isArray(v) ? v : []; }

  overview() {
    const cache = this.readList('usercache.json');
    const online = this.proc.status().players;
    return {
      running: !!this.proc.child,
      online: online,
      whitelistOn: this.props.get('white-list') === 'true',
      whitelist: this.readList('whitelist.json'),
      ops: this.readList('ops.json'),
      banned: this.readList('banned-players.json'),
      bannedIps: this.readList('banned-ips.json'),
      known: cache.map(function (c) { return { name: c.name, uuid: c.uuid }; }),
      scaleRange: [SCALE_MIN, SCALE_MAX]
    };
  }

  async lookupUuid(name) {
    const cached = this.readList('usercache.json').find(function (c) { return c.name.toLowerCase() === name.toLowerCase(); });
    if (cached) return { uuid: cached.uuid, name: cached.name };
    if (/^[A-Za-z0-9_]{3,16}$/.test(name)) {
      try {
        const r = await net.getJson('https://api.mojang.com/users/profiles/minecraft/' + encodeURIComponent(name));
        if (r && r.id) {
          const id = r.id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
          return { uuid: id, name: r.name };
        }
      } catch (e) { /* not found or offline */ }
    }
    return null;
  }

  async act(body, who) {
    const action = body.action;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const running = !!this.proc.child && this.proc.state === 'running';
    const nameErr = ['whitelist-on', 'whitelist-off', 'list', 'ban-ip', 'pardon-ip'].indexOf(action) >= 0 ? null : util.checkPlayerName(name);
    if (nameErr) throw new util.HttpError(400, nameErr);
    const reason = typeof body.reason === 'string' ? body.reason.replace(/[\r\n]/g, ' ').slice(0, 200) : '';

    if (running) {
      let cmd;
      switch (action) {
        case 'whitelist-add': cmd = 'whitelist add ' + name; break;
        case 'whitelist-remove': cmd = 'whitelist remove ' + name; break;
        case 'whitelist-on': cmd = 'whitelist on'; break;
        case 'whitelist-off': cmd = 'whitelist off'; break;
        case 'op': cmd = 'op ' + name; break;
        case 'deop': cmd = 'deop ' + name; break;
        case 'kick': cmd = 'kick ' + name + (reason ? ' ' + reason : ''); break;
        case 'ban': cmd = 'ban ' + name + (reason ? ' ' + reason : ''); break;
        case 'pardon': cmd = 'pardon ' + name; break;
        case 'ban-ip': cmd = 'ban-ip ' + checkIp(body.ip) + (reason ? ' ' + reason : ''); break;
        case 'pardon-ip': cmd = 'pardon-ip ' + checkIp(body.ip); break;
        case 'scale': cmd = 'attribute ' + name + ' minecraft:scale base set ' + checkScale(body.value); break;
        case 'gamemode': cmd = 'gamemode ' + checkGamemode(body.value) + ' ' + name; break;
        case 'list': cmd = 'list'; break;
        default: throw new util.HttpError(400, 'Unknown player action.');
      }
      this.proc.send(cmd, who);
      return { via: 'console', command: cmd };
    }
    return this.offline(action, name, body, reason, who);
  }

  async offline(action, name, body, reason, who) {
    const lower = name.toLowerCase();
    const without = function (list) { return list.filter(function (e) { return String(e.name).toLowerCase() !== lower; }); };
    const needProfile = async function (self) {
      const p = await self.lookupUuid(name);
      if (!p) {
        throw new util.HttpError(409, 'The server is stopped and "' + name + '" isn\'t a known Java account. ' +
          'Start the server and try again (Bedrock players need the server running).');
      }
      return p;
    };
    switch (action) {
      case 'whitelist-add': {
        const p = await needProfile(this);
        const list = without(this.readList('whitelist.json'));
        list.push({ uuid: p.uuid, name: p.name });
        util.writeJson(this.file('whitelist.json'), list);
        return { via: 'file' };
      }
      case 'whitelist-remove':
        util.writeJson(this.file('whitelist.json'), without(this.readList('whitelist.json')));
        return { via: 'file' };
      case 'whitelist-on':
      case 'whitelist-off':
        this.props.update({ 'white-list': action === 'whitelist-on' ? 'true' : 'false' });
        return { via: 'file' };
      case 'op': {
        const p = await needProfile(this);
        const list = without(this.readList('ops.json'));
        list.push({ uuid: p.uuid, name: p.name, level: 4, bypassesPlayerLimit: false });
        util.writeJson(this.file('ops.json'), list);
        return { via: 'file' };
      }
      case 'deop':
        util.writeJson(this.file('ops.json'), without(this.readList('ops.json')));
        return { via: 'file' };
      case 'ban': {
        const p = await needProfile(this);
        const list = without(this.readList('banned-players.json'));
        list.push({ uuid: p.uuid, name: p.name, created: mcDate(new Date()), source: who || 'EDX Screen Terminal',
          expires: 'forever', reason: reason || 'Banned by an operator.' });
        util.writeJson(this.file('banned-players.json'), list);
        return { via: 'file' };
      }
      case 'pardon':
        util.writeJson(this.file('banned-players.json'), without(this.readList('banned-players.json')));
        return { via: 'file' };
      case 'pardon-ip': {
        const ip = checkIp(body.ip);
        util.writeJson(this.file('banned-ips.json'), this.readList('banned-ips.json').filter(function (e) { return e.ip !== ip; }));
        return { via: 'file' };
      }
      default:
        throw new util.HttpError(409, 'Start the server first: that needs a running server.');
    }
  }
}

function checkScale(v) {
  const n = Number(v);
  if (!isFinite(n) || n < SCALE_MIN || n > SCALE_MAX) {
    throw new util.HttpError(400, 'Player size must be between ' + SCALE_MIN + ' and ' + SCALE_MAX + ' (1 is normal).');
  }
  return String(Math.round(n * 10000) / 10000);
}

function checkGamemode(v) {
  if (['survival', 'creative', 'adventure', 'spectator'].indexOf(v) < 0) throw new util.HttpError(400, 'Unknown game mode.');
  return v;
}

function checkIp(ip) {
  if (typeof ip !== 'string' || !/^[0-9a-fA-F:.]{2,45}$/.test(ip)) throw new util.HttpError(400, 'Enter a valid IP address.');
  return ip;
}

function mcDate(d) {
  const p = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' +
    p(d.getMinutes()) + ':' + p(d.getSeconds()) + ' +0000';
}

module.exports = { Players: Players, checkScale: checkScale, SCALE_MIN: SCALE_MIN, SCALE_MAX: SCALE_MAX };
