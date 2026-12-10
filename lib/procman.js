'use strict';
// Runs the Minecraft server: start, stop, restart, kill, auto-restart after a crash,
// the live console, and working out who's online from the console output.

const childProcess = require('child_process');
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const util = require('./util');
const sysinfo = require('./sysinfo');

const MAX_LINES = 3000;
const STRIP_ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;

class ServerProcess extends EventEmitter {
  constructor(config, log) {
    super();
    this.setMaxListeners(200);
    this.config = config;
    this.log = log || function () {};
    this.child = null;
    this.state = 'stopped';         // stopped | starting | running | stopping | crashed
    this.lines = [];
    this.lineNo = 0;
    this.players = new Map();       // name -> { name, since }
    this.startedAt = null;
    this.stopRequested = false;
    this.crashTimes = [];
    this.stopTimer = null;
    this.version = null;
    this.stats = null;
    this.waiters = [];
    const self = this;
    this.statsTimer = setInterval(function () { self.pollStats(); }, 5000);
    if (this.statsTimer.unref) this.statsTimer.unref();
  }

  command() {
    const s = this.config.get('server');
    if (Array.isArray(s.command) && s.command.length) return { file: s.command[0], args: s.command.slice(1) };
    if (!s.jar) throw new util.HttpError(400, 'No server jar is set. Pick one in Settings, or download Paper.');
    const jarPath = path.join(this.config.serverDir, s.jar);
    if (!fs.existsSync(jarPath)) throw new util.HttpError(400, 'The server jar "' + s.jar + '" is missing. Download Paper or pick another jar in Settings.');
    const args = [];
    if (s.memoryMin) args.push('-Xms' + s.memoryMin);
    if (s.memoryMax) args.push('-Xmx' + s.memoryMax);
    (s.jvmArgs || []).forEach(function (a) { args.push(a); });
    args.push('-jar', s.jar);
    (s.serverArgs || []).forEach(function (a) { args.push(a); });
    return { file: s.java || 'java', args: args };
  }

  addLine(text, kind) {
    text = String(text).replace(/\r+$/, '');
    // A carriage return redraws the line: only what comes after the last one is visible
    if (text.indexOf('\r') >= 0) text = text.slice(text.lastIndexOf('\r') + 1);
    text = text.replace(STRIP_ANSI, '');
    // Paper's console prompt ("> ") gets glued to the front of the next line when its output
    // goes to a pipe instead of a terminal. Drop it from server output.
    if (kind !== 'cmd') text = text.replace(/^(?:>[ \t]*)+/, '');
    const entry = { n: ++this.lineNo, t: Date.now(), kind: kind || 'out', text: text };
    this.lines.push(entry);
    if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
    this.parse(text);
    this.emit('line', entry);
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      if (this.waiters[i].re.test(text)) { this.waiters[i].resolve(text); this.waiters.splice(i, 1); }
    }
  }

  note(text) { this.addLine('[PANEL] ' + text, 'panel'); }

  // Waits for a console line matching re (used for backups and "Done").
  waitFor(re, timeoutMs) {
    const self = this;
    return new Promise(function (resolve, reject) {
      const w = { re: re, resolve: resolve };
      self.waiters.push(w);
      setTimeout(function () {
        const i = self.waiters.indexOf(w);
        if (i >= 0) { self.waiters.splice(i, 1); reject(new Error('timeout')); }
      }, timeoutMs);
    });
  }

  // The message part of a log line: "[12:34:56 INFO]: hi" and "[12:34:56] [Server thread/INFO]: hi" -> "hi"
  static body(text) {
    return String(text).replace(/^\[[^\]]*\]\s*(\[[^\]]*\]\s*)?:?\s*/, '');
  }

  parse(text) {
    // Paper log lines look like "[12:34:56 INFO]: Steve joined the game".
    const body = ServerProcess.body(text);
    let m;
    if (/^Done \(/.test(body) && this.state === 'starting') { this.setState('running'); return; }
    // Joins and leaves. Plugins often reword the chat messages ("System chat: Overworld | Steve
    // joined the game", custom Essentials messages), so the vanilla lines that are always printed
    // come first: "Steve[/1.2.3.4:5678] logged in with entity id ..." and "Steve lost connection: ...".
    // Player chat ("<Steve> ...") is never treated as a join or leave.
    if ((m = /^([^\s\[\]<>]+)\[\/[^\]]*\] logged in with entity id/.exec(body))) { this.addPlayer(m[1]); return; }
    if ((m = /^([^\s\[\]<>:]+) lost connection: /.exec(body))) { this.removePlayer(m[1]); return; }
    if (body.charAt(0) !== '<' && !/^\[Not Secure\]/.test(body)) {
      if ((m = /(?:^|\|\s*)([^\s|<>]+) joined the game$/.exec(body))) { this.addPlayer(m[1]); return; }
      if ((m = /(?:^|\|\s*)([^\s|<>]+) left the game$/.exec(body))) { this.removePlayer(m[1]); return; }
    }
    if ((m = /^There are (\d+) of a max of (\d+) players online:\s*(.*)$/.exec(body))) {
      this.maxPlayers = parseInt(m[2], 10);
      const names = m[3].split(/,\s*/).map(function (s) { return s.trim(); }).filter(Boolean);
      const keep = new Map();
      const self = this;
      names.forEach(function (n) { keep.set(n, self.players.get(n) || { name: n, since: Date.now() }); });
      this.players = keep;
      this.emit('players');
      return;
    }
    // Paper's /tps and /mspt output, for the performance strip.
    if ((m = /TPS from last 1m, 5m, 15m:\s*\*?([\d.]+),\s*\*?([\d.]+),\s*\*?([\d.]+)/.exec(body))) {
      this.perf = Object.assign({}, this.perf, { tps: [+m[1], +m[2], +m[3]], at: Date.now() });
      this.emit('perf');
      return;
    }
    if (/Server tick times \(avg\/min\/max\)/.test(body)) { this.expectMspt = true; return; }
    if (this.expectMspt && (m = /([\d.]+)\/([\d.]+)\/([\d.]+)/.exec(body))) {
      this.expectMspt = false;
      this.perf = Object.assign({}, this.perf, { mspt: [+m[1], +m[2], +m[3]], at: Date.now() });
      this.emit('perf');
      return;
    }
    if ((m = /This server is running (\S+) version (\S+)/.exec(body))) this.version = m[1] + ' ' + m[2];
    else if ((m = /Starting minecraft server version (\S+)/.exec(body))) this.version = this.version || ('Minecraft ' + m[1]);
  }

  addPlayer(name) {
    if (!this.players.has(name)) { this.players.set(name, { name: name, since: Date.now() }); this.emit('players'); }
  }

  removePlayer(name) {
    if (this.players.delete(name)) this.emit('players');
  }

  setState(s) {
    if (this.state === s) return;
    this.state = s;
    this.emit('state', s);
  }

  start(reason) {
    if (this.child) throw new util.HttpError(409, 'The server is already ' + this.state + '.');
    const eula = path.join(this.config.serverDir, 'eula.txt');
    if (!this.config.get('server').command && (!fs.existsSync(eula) || !/^\s*eula\s*=\s*true\s*$/im.test(fs.readFileSync(eula, 'utf8')))) {
      throw new util.HttpError(400, 'Accept the Minecraft EULA in your server directory to start the server (the panel asks on the Dashboard, or set eula=true in eula.txt).');
    }
    const cmd = this.command();
    this.stopRequested = false;
    this.players.clear();
    this.setState('starting');
    this.note('Starting the server' + (reason ? ' (' + reason + ')' : '') + ': ' + cmd.file + ' ' + cmd.args.join(' '));
    let child;
    try {
      child = childProcess.spawn(cmd.file, cmd.args, {
        cwd: this.config.serverDir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        env: Object.assign({}, process.env, { TERM: 'dumb' })
      });
    } catch (e) {
      this.setState('stopped');
      throw new util.HttpError(500, 'Couldn\'t start: ' + e.message);
    }
    this.child = child;
    this.startedAt = Date.now();
    this.version = null;
    const self = this;
    function lineReader(kind) {
      let rest = '';
      return function (chunk) {
        rest += chunk.toString('utf8');
        // Paper prints the console prompt "> " without a newline; drop it.
        const parts = rest.split('\n');
        rest = parts.pop();
        parts.forEach(function (l) { if (l !== '' && l !== '>') self.addLine(l, kind); });
        if (rest.length > 16384) { self.addLine(rest, kind); rest = ''; }
      };
    }
    child.stdout.on('data', lineReader('out'));
    child.stderr.on('data', lineReader('err'));
    child.stdin.on('error', function () { /* the process went away */ });
    child.on('error', function (err) {
      self.note(err.code === 'ENOENT'
        ? 'Couldn\'t find "' + cmd.file + '". Install Java (Paper ' + '26.x needs Java 25) or set the Java path in Settings.'
        : 'Couldn\'t start: ' + err.message);
      self.child = null;
      self.setState('stopped');
    });
    child.on('exit', function (code, signal) { self.onExit(child, code, signal); });
    this.log('server start', { reason: reason || 'manual' });
  }

  onExit(child, code, signal) {
    if (this.child !== child) return;
    this.child = null;
    clearTimeout(this.stopTimer);
    this.players.clear();
    this.emit('players');
    const expected = this.stopRequested;
    this.note('The server stopped' + (code !== null ? ' (exit code ' + code + ')' : signal ? ' (' + signal + ')' : '') + '.');
    if (expected || code === 0) {
      this.setState('stopped');
      if (this.restartAfterStop) { this.restartAfterStop = false; this.safeStart('restart'); }
      return;
    }
    this.setState('crashed');
    const s = this.config.get('server');
    const now = Date.now();
    this.crashTimes = this.crashTimes.filter(function (t) { return now - t < 10 * 60 * 1000; });
    this.crashTimes.push(now);
    if (s.autoRestart && this.crashTimes.length <= 3) {
      const self = this;
      const wait = 5 * this.crashTimes.length;
      this.note('It looks like the server crashed. Restarting in ' + wait + ' seconds (' + this.crashTimes.length + '/3).');
      setTimeout(function () { if (!self.child && self.state === 'crashed') self.safeStart('auto-restart after a crash'); }, wait * 1000);
    } else if (s.autoRestart) {
      this.note('The server crashed 3 times in 10 minutes, so auto-restart is paused. Check the console above, then start it again.');
    }
  }

  safeStart(reason) {
    try { this.start(reason); } catch (e) { this.note(e.message); }
  }

  send(cmd, who) {
    const err = util.checkCommand(cmd);
    if (err) throw new util.HttpError(400, err);
    if (!this.child || this.state === 'stopping') throw new util.HttpError(409, 'The server isn\'t running.');
    const line = cmd.replace(/^\//, '');
    this.addLine('> ' + line + (who ? '   (' + who + ')' : ''), 'cmd');
    this.child.stdin.write(line + '\n');
  }

  stop(who) {
    if (!this.child) { this.setState('stopped'); return; }
    if (this.state === 'stopping') return;
    this.stopRequested = true;
    this.setState('stopping');
    this.note('Stopping the server' + (who ? ' (' + who + ')' : '') + '...');
    try { this.child.stdin.write('stop\n'); } catch (e) { /* ignore */ }
    const timeout = Math.max(5, this.config.get('server').stopTimeoutSeconds || 60);
    const self = this;
    const child = this.child;
    this.stopTimer = setTimeout(function () {
      if (self.child === child) {
        self.note('The server didn\'t stop within ' + timeout + ' seconds, so it was forced to close.');
        self.kill();
      }
    }, timeout * 1000);
  }

  restart(who) {
    if (!this.child) return this.start('restart');
    this.restartAfterStop = true;
    this.stop(who);
  }

  kill() {
    if (!this.child) return;
    this.stopRequested = true;
    const pid = this.child.pid;
    if (process.platform === 'win32') {
      // Kills Java and anything it started.
      childProcess.execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, function () {});
    } else {
      try { this.child.kill('SIGKILL'); } catch (e) { /* ignore */ }
    }
  }

  history(after) {
    const n = after || 0;
    return this.lines.filter(function (l) { return l.n > n; });
  }

  async pollStats() {
    if (!this.child) { this.stats = null; return; }
    try { this.stats = await sysinfo.processStats(this.child.pid); } catch (e) { this.stats = null; }
  }

  status() {
    return {
      state: this.state, pid: this.child ? this.child.pid : null,
      uptime: this.child && this.startedAt ? Math.floor((Date.now() - this.startedAt) / 1000) : 0,
      version: this.version, players: Array.from(this.players.values()), maxPlayers: this.maxPlayers || null,
      stats: this.stats, perf: this.perf || null
    };
  }

  close() {
    clearInterval(this.statsTimer);
  }
}

module.exports = { ServerProcess: ServerProcess };
