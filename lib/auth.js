'use strict';
// Accounts, roles, sessions and brute-force protection.
// Passwords are stored as scrypt hashes; nothing reversible is ever written to disk.

const crypto = require('crypto');
const fs = require('fs');
const util = require('./util');

// What each role may do. Owner can do everything, including managing accounts.
const PERMISSIONS = [
  'status', 'console.view', 'console.send', 'power', 'players', 'files.read', 'files.write',
  'shares', 'plugins', 'paper', 'backups', 'schedules', 'settings', 'users', 'network'
];
const ROLES = {
  owner: PERMISSIONS.slice(),
  admin: PERMISSIONS.filter(function (p) { return p !== 'users'; }),
  moderator: ['status', 'console.view', 'console.send', 'power', 'players', 'files.read', 'backups'],
  viewer: ['status', 'console.view']
};
const ROLE_LABELS = { owner: 'Owner', admin: 'Admin', moderator: 'Moderator', viewer: 'Viewer' };

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const SESSION_IDLE_MS = 12 * 3600 * 1000;
const SESSION_MAX_MS = 7 * 24 * 3600 * 1000;

function hashPassword(password) {
  return new Promise(function (resolve, reject) {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }, function (err, key) {
      if (err) return reject(err);
      resolve(['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$'));
    });
  });
}

function verifyPassword(password, stored) {
  return new Promise(function (resolve) {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return resolve(false);
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    crypto.scrypt(password, salt, expected.length,
      { N: +parts[1], r: +parts[2], p: +parts[3] }, function (err, key) {
        if (err) return resolve(false);
        resolve(crypto.timingSafeEqual(key, expected));
      });
  });
}

function checkUsername(name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_.-]{2,32}$/.test(name)) {
    return 'Usernames are 2-32 letters, numbers, dots, dashes or underscores.';
  }
  return null;
}

function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Passwords need at least 10 characters.';
  if (pw.length > 200) return 'That password is too long.';
  if (/^(.)\1+$/.test(pw) || /^(password|1234567890|qwertyuiop)/i.test(pw)) return 'Pick a less guessable password.';
  return null;
}

class Auth {
  constructor(config) {
    this.config = config;
    this.file = config.dataPath('users.json');
    this.users = util.readJson(this.file, []);
    this.sessions = new Map();
    this.failures = new Map();   // ip -> { count, until }
    this.setupCode = null;
    if (!this.users.length) this.makeSetupCode();
    const self = this;
    this.sweeper = setInterval(function () { self.sweep(); }, 60000);
    if (this.sweeper.unref) this.sweeper.unref();
  }

  // First run: a one-time code printed in the launch window, so nobody on the
  // internet can grab the owner account before you do.
  makeSetupCode() {
    this.setupCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const file = this.config.dataPath('SETUP-CODE.txt');
    util.writeFileAtomic(file, 'One-time setup code for E_DX SCREEN TERMINAL PLUS: ' + this.setupCode + '\n', 0o600);
  }

  needsSetup() { return this.users.length === 0; }

  save() { util.writeJson(this.file, this.users, 0o600); }

  find(name) {
    const lower = String(name || '').toLowerCase();
    return this.users.find(function (u) { return u.name.toLowerCase() === lower; }) || null;
  }

  async setup(code, name, password) {
    if (!this.needsSetup()) throw new util.HttpError(409, 'Setup is already done.');
    if (!this.setupCode || !util.safeEqual(String(code || '').trim().toUpperCase(), this.setupCode)) {
      throw new util.HttpError(403, 'That setup code is wrong. It\'s shown in the window where you started the panel.');
    }
    const user = await this.create({ name: name, password: password, role: 'owner', ftp: true });
    this.setupCode = null;
    try { fs.unlinkSync(this.config.dataPath('SETUP-CODE.txt')); } catch (e) { /* ignore */ }
    return user;
  }

  async create(opts) {
    const err = checkUsername(opts.name) || checkPassword(opts.password);
    if (err) throw new util.HttpError(400, err);
    if (!ROLES[opts.role]) throw new util.HttpError(400, 'Unknown role.');
    if (this.find(opts.name)) throw new util.HttpError(409, 'That username is taken.');
    const user = {
      name: opts.name, role: opts.role, ftp: !!opts.ftp,
      hash: await hashPassword(opts.password), created: new Date().toISOString()
    };
    this.users.push(user);
    this.save();
    return publicUser(user);
  }

  async update(name, changes, actor) {
    const user = this.find(name);
    if (!user) throw new util.HttpError(404, 'No such user.');
    if (changes.role !== undefined && changes.role !== user.role) {
      if (!ROLES[changes.role]) throw new util.HttpError(400, 'Unknown role.');
      if (user.role === 'owner' && this.users.filter(function (u) { return u.role === 'owner'; }).length === 1) {
        throw new util.HttpError(400, 'There must always be at least one owner.');
      }
      user.role = changes.role;
    }
    if (changes.ftp !== undefined) user.ftp = !!changes.ftp;
    if (changes.password) {
      const err = checkPassword(changes.password);
      if (err) throw new util.HttpError(400, err);
      user.hash = await hashPassword(changes.password);
      this.endSessionsFor(user.name, actor && actor.sessionToken);
    }
    this.save();
    return publicUser(user);
  }

  remove(name) {
    const user = this.find(name);
    if (!user) throw new util.HttpError(404, 'No such user.');
    if (user.role === 'owner' && this.users.filter(function (u) { return u.role === 'owner'; }).length === 1) {
      throw new util.HttpError(400, 'You can\'t delete the last owner.');
    }
    this.users = this.users.filter(function (u) { return u !== user; });
    this.save();
    this.endSessionsFor(user.name);
  }

  list() { return this.users.map(publicUser); }

  // ---- brute-force protection: 8 wrong tries per address, then a growing wait
  blocked(ip) {
    const f = this.failures.get(ip);
    return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0;
  }

  noteFailure(ip) {
    const f = this.failures.get(ip) || { count: 0, until: 0 };
    f.count++;
    if (f.count >= 8) f.until = Date.now() + Math.min(60 * 60, 30 * Math.pow(2, f.count - 8)) * 1000;
    f.last = Date.now();
    this.failures.set(ip, f);
  }

  // Shared by the web login and FTP.
  async checkLogin(name, password, ip) {
    const wait = this.blocked(ip);
    if (wait) throw new util.HttpError(429, 'Too many wrong logins. Try again in ' + wait + ' seconds.');
    const user = this.find(name);
    // Always run scrypt so a wrong username takes as long as a wrong password.
    const ok = await verifyPassword(String(password || ''), user ? user.hash : 'scrypt$16384$8$1$AAAA$AAAA');
    if (!user || !ok) {
      this.noteFailure(ip);
      throw new util.HttpError(401, 'Wrong username or password.');
    }
    this.failures.delete(ip);
    return user;
  }

  startSession(user, ip) {
    const tokenValue = util.token(32);
    const now = Date.now();
    const session = { token: tokenValue, user: user.name, csrf: util.token(24), created: now, seen: now, ip: ip };
    this.sessions.set(tokenValue, session);
    return session;
  }

  getSession(tokenValue) {
    if (!tokenValue) return null;
    const s = this.sessions.get(tokenValue);
    if (!s) return null;
    const now = Date.now();
    const user = this.find(s.user);
    if (!user || now - s.seen > SESSION_IDLE_MS || now - s.created > SESSION_MAX_MS) {
      this.sessions.delete(tokenValue);
      return null;
    }
    s.seen = now;
    return { session: s, user: user };
  }

  endSession(tokenValue) { this.sessions.delete(tokenValue); }

  endSessionsFor(name, except) {
    const self = this;
    this.sessions.forEach(function (s, t) {
      if (s.user.toLowerCase() === String(name).toLowerCase() && t !== except) self.sessions.delete(t);
    });
  }

  sweep() {
    const now = Date.now();
    const self = this;
    this.sessions.forEach(function (s, t) {
      if (now - s.seen > SESSION_IDLE_MS || now - s.created > SESSION_MAX_MS) self.sessions.delete(t);
    });
    this.failures.forEach(function (f, ip) {
      if (f.until < now && now - (f.last || 0) > 3600 * 1000) self.failures.delete(ip);
    });
  }

  can(user, permission) {
    return !!user && (ROLES[user.role] || []).indexOf(permission) >= 0;
  }

  // Resets (or creates) an owner from the command line, for when you're locked out.
  async resetPassword(name) {
    const password = util.token(12);
    const user = this.find(name);
    if (user) {
      user.hash = await hashPassword(password);
      this.save();
    } else {
      await this.create({ name: name, password: password, role: 'owner', ftp: true });
    }
    return password;
  }

  close() { clearInterval(this.sweeper); }
}

function publicUser(u) {
  return { name: u.name, role: u.role, roleLabel: ROLE_LABELS[u.role] || u.role, ftp: !!u.ftp, created: u.created,
    permissions: ROLES[u.role] || [] };
}

module.exports = { Auth: Auth, ROLES: ROLES, ROLE_LABELS: ROLE_LABELS, PERMISSIONS: PERMISSIONS,
  hashPassword: hashPassword, verifyPassword: verifyPassword, checkPassword: checkPassword,
  checkUsername: checkUsername, publicUser: publicUser };
