/* E_DX SCREEN TERMINAL PLUS: click-through demo for GitHub Pages.
   This replaces the panel's server with a pretend one that lives in your browser tab:
   a fake Paper server, fake files, fake players. Nothing is sent anywhere and nothing is
   saved; reload the page to start again. The panel page itself (app.js, style.css) is the
   real one from the repository. */
(function () {
  'use strict';

  var LINT_YAML = /*LINT_YAML*/null;
  var VERSION = /*VERSION*/'2.0.0';

  // ------------------------------------------------------------------ helpers
  var now = function () { return Date.now(); };
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function HttpErr(status, msg) { this.status = status; this.message = msg; }
  function fail(status, msg) { throw new HttpErr(status, msg); }
  function clock() { return new Date().toTimeString().slice(0, 8); }
  function stamp() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + '-' + p(d.getMinutes()) + '-' + p(d.getSeconds());
  }
  function token(n) { var s = '', c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'; for (var i = 0; i < (n || 16); i++) s += c[Math.floor(Math.random() * c.length)]; return s; }
  function checkName(n) {
    n = String(n || '');
    if (!n || n.length > 48 || /[\s\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(n)) fail(400, 'That isn\'t a player name.');
    if (n.charAt(0) === '@') fail(400, 'Selectors like @a aren\'t allowed here. Type one player\'s name.');
    return n;
  }

  // ------------------------------------------------------------------ the pretend world
  var PERMS = ['status', 'console.view', 'console.send', 'power', 'players', 'files.read', 'files.write', 'shares', 'plugins', 'paper', 'backups', 'schedules', 'settings', 'users', 'network'];
  var ROLES = { owner: PERMS, admin: PERMS.filter(function (p) { return p !== 'users'; }),
    moderator: ['status', 'console.view', 'console.send', 'power', 'players', 'files.read', 'backups'], viewer: ['status', 'console.view'] };
  var ROLE_LABELS = { owner: 'Owner', admin: 'Admin', moderator: 'Moderator', viewer: 'Viewer' };
  function user(name, role) { return { name: name, role: role, roleLabel: ROLE_LABELS[role], ftp: role !== 'viewer', created: new Date(now() - 86400000 * 12).toISOString(), permissions: ROLES[role] }; }

  var W = {
    title: 'My Minecraft Server (demo)',
    me: null, csrf: token(24),
    eulaAccepted: false,
    users: [user('EDX', 'owner'), user('Mod_Kay', 'moderator'), user('Viewer_Sam', 'viewer')],
    state: 'stopped', startedAt: 0, lines: [], lineNo: 0, players: [], perf: null,
    whitelistOn: true,
    whitelist: ['Alex_Builds', '.Bedrock_Steve', 'null', 'PixelFox'],
    ops: ['Alex_Builds'], banned: [], bannedIps: [],
    known: ['Alex_Builds', '.Bedrock_Steve', 'null', 'PixelFox', 'x_Redstone_x', 'LunaMoth', 'A_Very_Long_Player_Name_From_Geyser'],
    audit: [], shares: [], schedules: [
      { id: 'daily-restart', name: 'Daily restart', enabled: true, action: 'restart', command: '', mode: 'daily', every: 60, time: '04:00', days: [0, 1, 2, 3, 4, 5, 6], warnMinutes: 5, backupWhat: 'world', lastRun: null }
    ],
    backups: [], auto: { enabled: true, hours: 10, what: 'world', keep: 10, onlyWhenUsed: true }, autoSince: now(),
    plugins: [
      { file: 'EssentialsX-2.22.1.jar', enabled: true, size: 3254120, name: 'Essentials', version: '2.22.1', description: 'Provides an essential, core set of commands for Bukkit.', authors: 'Zenexer, ementalo, Aelux, Brettflan, KimKandor, snowleo, ...', paper: false },
      { file: 'LuckPerms-Bukkit-5.5.17.jar', enabled: true, size: 2120554, name: 'LuckPerms', version: '5.5.17', description: 'A permissions plugin', authors: 'Luck', paper: false },
      { file: 'spark-1.10.142-paper.jar', enabled: true, size: 1890221, name: 'spark', version: '1.10.142', description: 'spark is a performance profiling plugin/mod for Minecraft clients, servers and proxies.', authors: 'Luck', paper: true },
      { file: 'Chunky-Bukkit-1.4.40.jar', enabled: false, size: 401233, name: 'Chunky', version: '1.4.40', description: 'Pre-generates chunks, quickly and efficiently', authors: 'pop4959', paper: false }
    ],
    datapacks: [{ file: 'random_loot', folder: true, size: 0, description: 'Random loot tables', note: null },
      { file: 'old_pack.zip', folder: false, size: 5120, description: 'An old datapack', note: 'Made for an older Minecraft (pack_format 48). It may not load on 26.3.' }],
    network: { upnp: false, upnpGamePort: true, upnpPanel: false, upnpFtp: false }, mappings: [], tunnel: { running: false, url: null, available: true, recent: [] },
    settings: null, props: null, files: null, software: { jar: 'paper-26.3-12.jar', exists: true, type: 'paper', minecraft: '26.3', dataFormat: [121, 0], javaVersion: 25, size: 52428800 }
  };

  W.props = [
    ['motd', 'My Minecraft Server', 'Message of the day', 'text', 'General'], ['max-players', '20', 'Max players', 'number', 'General'],
    ['difficulty', 'normal', 'Difficulty', 'text', 'Gameplay'], ['gamemode', 'survival', 'Default game mode', 'text', 'Gameplay'],
    ['pvp', 'true', 'PvP', 'bool', 'Gameplay'], ['level-name', 'world', 'World folder', 'text', 'World'], ['level-seed', '', 'World seed', 'text', 'World'],
    ['view-distance', '10', 'View distance', 'number', 'Performance'], ['simulation-distance', '10', 'Simulation distance', 'number', 'Performance'],
    ['server-port', '25565', 'Server port', 'number', 'Network'], ['online-mode', 'true', 'Online mode (check accounts)', 'bool', 'Access'],
    ['white-list', 'true', 'Whitelist on', 'bool', 'Access'], ['rcon.password', 'secret-demo', 'RCON password', 'text', 'Network']
  ].map(function (p) { return { key: p[0], value: p[0] === 'rcon.password' ? '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022' : p[1], secret: p[0] === 'rcon.password', label: p[2], type: p[3], group: p[4] }; });

  W.settings = {
    panel: { host: '0.0.0.0', port: 25580, https: true, tlsCert: '', tlsKey: '', publicHost: '', openBrowser: true, theme: 'auto', title: W.title },
    server: { jar: 'paper-26.3-12.jar', java: 'java', memoryMin: '2G', memoryMax: '6G', jvmArgs: ['-XX:+UseG1GC', '-XX:+ParallelRefProcEnabled', '-XX:MaxGCPauseMillis=200'], serverArgs: ['--nogui'], command: null, autoStart: false, autoRestart: true, stopTimeoutSeconds: 60 },
    ftp: { enabled: true, host: '0.0.0.0', port: 2121, passivePortMin: 50000, passivePortMax: 50010, passiveAddress: '', requireTls: true },
    share: { enabled: true, defaultHours: 24 },
    backups: { folder: 'backups', keep: 10, include: [], auto: W.auto },
    network: W.network, plugins: { defaultSource: 'modrinth' }
  };

  // Files: path -> { text } or { dir: true }
  var T = now() - 3600000 * 5;
  var F = {};
  function addFile(p, text, size) { F[p] = { text: text, size: size || (text ? text.length : 0), mtime: T + Math.random() * 3600000 }; }
  function addDir(p) { F[p] = { dir: true, mtime: T }; }
  ['/plugins', '/plugins/Essentials', '/plugins/LuckPerms', '/world', '/world/datapacks', '/world/datapacks/random_loot', '/world/region', '/world_nether', '/world_the_end', '/logs', '/config', '/backups'].forEach(addDir);
  addFile('/server.properties', '#Minecraft server properties\nmotd=My Minecraft Server\nmax-players=20\ndifficulty=normal\ngamemode=survival\npvp=true\nlevel-name=world\nview-distance=10\nsimulation-distance=10\nserver-port=25565\nonline-mode=true\nwhite-list=true\n');
  addFile('/eula.txt', '#By changing the setting below to TRUE you are indicating your agreement to the EULA (https://aka.ms/MinecraftEULA).\neula=false\n');
  addFile('/start.bat', 'java -Xms2G -Xmx6G -XX:+UseG1GC -jar paper-26.3-12.jar --nogui\npause\n');
  addFile('/paper-26.3-12.jar', null, 52428800);
  addFile('/whitelist.json', '[]\n');
  addFile('/ops.json', '[]\n');
  addFile('/bukkit.yml', 'settings:\n  allow-end: true\n  warn-on-overload: true\nspawn-limits:\n  monsters: 70\n  animals: 10\n');
  addFile('/spigot.yml', 'settings:\n  debug: false\n  timeout-time: 60\nworld-settings:\n  default:\n    view-distance: default\n');
  addFile('/config/paper-global.yml', '_version: 31\nchunk-loading-basic:\n  player-max-chunk-send-rate: 75.0\n');
  addFile('/plugins/EssentialsX-2.22.1.jar', null, 3254120);
  addFile('/plugins/LuckPerms-Bukkit-5.5.17.jar', null, 2120554);
  addFile('/plugins/spark-1.10.142-paper.jar', null, 1890221);
  addFile('/plugins/Chunky-Bukkit-1.4.40.jar.disabled', null, 401233);
  addFile('/plugins/Essentials/config.yml', '# EssentialsX config (demo)\nops-name-color: \'4\'\nnickname-prefix: \'~\'\nmax-nick-length: 15\nteleport-cooldown: 0\nteleport-delay: 0\nsocialspy-commands:\n  - msg\n  - w\n  - r\n');
  addFile('/plugins/Essentials/kits.yml', 'kits:\n  starter:\n    delay: 86400\n    items:\n      - stone_sword 1\n      - bread 16\n  tools:\n    delay: 3600\n    items:\n      - iron_pickaxe 1\n');
  addFile('/plugins/LuckPerms/config.yml', 'server: global\nstorage-method: h2\n');
  addFile('/world/level.dat', null, 2048);
  addFile('/world/region/r.0.0.mca', null, 4194304);
  addFile('/world/region/r.-1.0.mca', null, 3670016);
  addFile('/world/datapacks/random_loot/pack.mcmeta', '{\n  "pack": {\n    "description": "Random loot tables",\n    "min_format": [121, 0],\n    "max_format": [121, 0]\n  }\n}\n');
  addFile('/logs/latest.log', '[09:00:01 INFO]: Starting minecraft server version 26.3\n[09:00:04 INFO]: Done (3.102s)! For help, type "help"\n');
  addFile('/README-DEMO.txt', 'This is the click-through demo of E_DX SCREEN TERMINAL PLUS.\nEverything here is pretend and lives only in this browser tab.\nTry editing this file, uploading a file, or making a share link.\n');

  W.backups.push({ file: 'backup-world-2026-12-09_23-00-00.zip', size: 18874368, created: now() - 86400000, auto: false });
  W.backups.push({ file: 'backup-auto-world-2026-12-10_05-00-00.zip', size: 19136512, created: now() - 3600000 * 6, auto: true });

  function log(action, details) { W.audit.unshift({ t: new Date().toISOString(), action: action, details: details || {} }); W.audit = W.audit.slice(0, 200); }
  log('panel started', { port: 25580, https: true });

  // ------------------------------------------------------------------ the pretend Minecraft server
  var listeners = [];
  function emit(event, data) { listeners.forEach(function (l) { l(event, data); }); }
  function addLine(text, kind) {
    var e = { n: ++W.lineNo, t: now(), kind: kind || 'out', text: text };
    W.lines.push(e);
    if (W.lines.length > 2000) W.lines.shift();
    emit('line', e);
  }
  function info(m) { addLine('[' + clock() + ' INFO]: ' + m, 'out'); }
  function warn(m) { addLine('[' + clock() + ' WARN]: ' + m, 'out'); }
  function note(m) { addLine('[PANEL] ' + m, 'panel'); }
  function setState(s) { W.state = s; emit('state', { state: s }); }
  function setPlayers() { emit('players', { players: W.players.map(function (p) { return { name: p.name, since: p.since }; }) }); }
  function later(ms, fn) { setTimeout(fn, ms); }

  var bots = null;
  function start(who) {
    if (W.state === 'running' || W.state === 'starting') fail(409, 'The server is already running.');
    if (!W.eulaAccepted) fail(400, 'Accept the Minecraft EULA in your server directory to start the server (the panel asks on the Dashboard, or set eula=true in eula.txt).');
    setState('starting');
    W.startedAt = now();
    note('Starting the server (started by ' + who + '): java -Xms2G -Xmx6G -XX:+UseG1GC -jar paper-26.3-12.jar --nogui');
    later(300, function () { info('Starting minecraft server version 26.3'); });
    later(500, function () { info('This server is running Paper version 26.3-12-main@abc1234 (2026-12-01T09:44:00Z) (Implementing API version 26.3-R0.1-SNAPSHOT)'); });
    later(800, function () { info('Loading 4 plugins'); });
    later(1100, function () { info('[Essentials] Enabling Essentials v2.22.1'); });
    later(1300, function () { info('[LuckPerms] Enabling LuckPerms v5.5.17'); });
    later(1500, function () { info('[spark] Enabling spark v1.10.142'); });
    later(1800, function () { info('Preparing level "world"'); });
    later(2300, function () { info('Preparing spawn area: 100%'); });
    later(2600, function () {
      info('Done (2.481s)! For help, type "help"');
      setState('running');
      W.perf = { tps: [20, 20, 20], mspt: [3.2, 1.1, 8.4], at: now() };
      emit('perf', W.perf);
      // a couple of players drop in so there's something to see
      later(2500, function () { joinPlayer('Alex_Builds'); });
      later(5000, function () { joinPlayer('.Bedrock_Steve'); });
      later(9000, function () { if (W.state === 'running') info('<Alex_Builds> hey! anyone want to help with the castle?'); });
      later(13000, function () { joinPlayer('PixelFox'); });
      later(17000, function () { if (W.state === 'running') info('<.Bedrock_Steve> on my way'); });
    });
  }
  function joinPlayer(name) {
    if (W.state !== 'running' || W.players.some(function (p) { return p.name === name; })) return;
    W.players.push({ name: name, since: now() });
    info(name + '[/192.168.1.' + (20 + W.players.length) + ':5' + (1000 + W.players.length) + '] logged in with entity id ' + (100 + W.players.length) + ' at ([world]12.5, 70.0, -3.5)');
    info(name + ' joined the game');
    setPlayers();
  }
  function leavePlayer(name, why) {
    var had = W.players.length;
    W.players = W.players.filter(function (p) { return p.name !== name; });
    if (W.players.length !== had) { info(name + ' ' + (why || 'left the game')); setPlayers(); }
  }
  function stop(who, then) {
    if (W.state !== 'running' && W.state !== 'starting') fail(409, 'The server isn\'t running.');
    setState('stopping');
    note('Stopping the server (' + who + ')...');
    sendRaw('stop');
    later(1200, function () {
      W.players = []; setPlayers();
      note('The server stopped (exit code 0).');
      setState('stopped');
      if (then) then();
    });
  }
  function sendRaw(line) {
    var parts = line.trim().split(/\s+/), cmd = (parts[0] || '').toLowerCase(), rest = parts.slice(1);
    var name = rest[0];
    switch (cmd) {
      case 'stop': info('Stopping the server'); info('Stopping server'); info('Saving players'); info('Saving worlds'); info('Saving chunks for level \'ServerLevel[world]\'/minecraft:overworld'); break;
      case 'list': info('There are ' + W.players.length + ' of a max of 20 players online: ' + W.players.map(function (p) { return p.name; }).join(', ')); break;
      case 'tps': W.perf = Object.assign({}, W.perf, { tps: [20, 20, 19.98], at: now() }); info('TPS from last 1m, 5m, 15m: 20.0, 20.0, 19.98'); emit('perf', W.perf); break;
      case 'mspt': W.perf = Object.assign({}, W.perf, { mspt: [4.1, 2.0, 9.5], at: now() }); info('Server tick times (avg/min/max) from last 5s, 10s, 1m:'); info('\u25f4 4.1/2.0/9.5, 4.0/2.0/9.9, 4.2/1.9/12.0'); emit('perf', W.perf); break;
      case 'say': info('[Server] ' + rest.join(' ')); break;
      case 'help': info('--------- Help: Index (1/31) ---------'); info('Use /help [n] to get page n of help.'); break;
      case 'version': info('This server is running Paper version 26.3-12-main@abc1234'); break;
      case 'plugins': case 'pl': info('Server Plugins (4):'); info('Bukkit Plugins:'); info(' - Chunky, Essentials, LuckPerms, spark'); break;
      case 'save-all': info('Saving the game (this may take a moment!)'); info('Saved the game'); break;
      case 'save-off': info('Automatic saving is now disabled'); break;
      case 'save-on': info('Automatic saving is now enabled'); break;
      case 'time': info('Set the time to ' + (rest[1] || '1000')); break;
      case 'weather': info('Set the weather to ' + (rest[0] || 'clear')); break;
      case 'kick': leavePlayer(name, 'lost connection: ' + (rest.slice(1).join(' ') || 'Kicked by an operator')); info('Kicked ' + name + ': ' + (rest.slice(1).join(' ') || 'Kicked by an operator')); break;
      case 'ban': if (W.banned.indexOf(name) < 0) W.banned.push(name); leavePlayer(name, 'lost connection: You are banned from this server.'); info('Banned ' + name); break;
      case 'pardon': W.banned = W.banned.filter(function (n) { return n !== name; }); info('Unbanned ' + name); break;
      case 'op': if (W.ops.indexOf(name) < 0) W.ops.push(name); info('Made ' + name + ' a server operator'); break;
      case 'deop': W.ops = W.ops.filter(function (n) { return n !== name; }); info('Made ' + name + ' no longer a server operator'); break;
      case 'whitelist':
        if (rest[0] === 'add') { if (W.whitelist.indexOf(rest[1]) < 0) W.whitelist.push(rest[1]); info('Added ' + rest[1] + ' to the whitelist'); }
        else if (rest[0] === 'remove') { W.whitelist = W.whitelist.filter(function (n) { return n !== rest[1]; }); info('Removed ' + rest[1] + ' from the whitelist'); }
        else if (rest[0] === 'on' || rest[0] === 'off') { W.whitelistOn = rest[0] === 'on'; info('Whitelist is now turned ' + rest[0]); }
        else info('There are ' + W.whitelist.length + ' whitelisted player(s): ' + W.whitelist.join(', '));
        break;
      case 'attribute': info('Set base value of attribute Scale for entity ' + name + ' to ' + (rest[4] || '1.0')); break;
      case 'gamemode': info('Set ' + rest[1] + '\'s game mode to ' + rest[0].charAt(0).toUpperCase() + rest[0].slice(1) + ' Mode'); break;
      case 'heal': info('You have been healed. (' + name + ')'); break;
      case 'feed': info('Your appetite was sated. (' + name + ')'); break;
      case 'fly': info('Set fly mode enabled for ' + name + '.'); break;
      case 'god': info('God mode enabled for ' + name + '.'); break;
      case 'vanish': info('Vanish for ' + name + ': enabled'); break;
      case 'eco': info('$' + (rest[2] || '0') + ' ' + (rest[0] === 'take' ? 'taken from' : rest[0] === 'set' ? 'set as balance of' : 'added to') + ' ' + rest[1] + ' account.'); break;
      case 'balance': info('Balance of ' + name + ': $1,250'); break;
      case 'seen': info('Player ' + name + (W.players.some(function (p) { return p.name === name; }) ? ' has been online since ' : ' has been offline since ') + '5 minutes'); break;
      case 'kit': info('Gave kit ' + rest[0] + ' to ' + rest[1] + '.'); break;
      case 'warp': info('Warping ' + rest[1] + ' to ' + rest[0] + '.'); break;
      case 'join': joinPlayer(name || ('Player' + Math.floor(Math.random() * 999))); break;
      case 'leave': leavePlayer(name); break;
      case 'spark': info('[\u26a1] Profiler started. Stop it with /spark profiler stop.'); break;
      case 'chunky': info('[Chunky] Task started for world.'); break;
      case 'lp': case 'luckperms': info('[LP] Running LuckPerms v5.5.17.'); break;
      case 'crash': warn('Can\'t keep up! Is the server overloaded? Running 5012ms or 100 ticks behind'); break;
      default: info('Unknown or incomplete command, see below for error'); info(line + '<--[HERE]');
    }
  }
  function send(line, who) {
    if (W.state !== 'running' && W.state !== 'starting') fail(409, 'The server isn\'t running.');
    addLine('> ' + line + (who ? '   (' + who + ')' : ''), 'cmd');
    later(60, function () { sendRaw(line); });
  }
  // A little life while running: someone wanders in and out now and then
  setInterval(function () {
    if (W.state !== 'running') return;
    var r = Math.random();
    if (r < 0.25 && W.players.length < 5) joinPlayer(['LunaMoth', 'x_Redstone_x', 'null', 'A_Very_Long_Player_Name_From_Geyser'][Math.floor(Math.random() * 4)]);
    else if (r < 0.35 && W.players.length > 2) leavePlayer(W.players[W.players.length - 1].name);
  }, 15000);

  // ------------------------------------------------------------------ files
  function norm(p) {
    p = String(p || '/').replace(/\\/g, '/');
    if (p.charAt(0) !== '/') p = '/' + p;
    var out = [];
    p.split('/').forEach(function (s) { if (!s || s === '.') return; if (s === '..') fail(400, 'That path leaves the server folder.'); out.push(s); });
    if (out[0] && out[0].toLowerCase() === '.edx-terminal') fail(403, 'That\'s the panel\'s private folder.');
    return '/' + out.join('/');
  }
  function parentOf(p) { return p.replace(/\/[^/]+$/, '') || '/'; }
  function list(dir) {
    dir = norm(dir);
    if (dir !== '/' && !(F[dir] && F[dir].dir)) fail(404, 'No such folder.');
    var entries = [];
    Object.keys(F).forEach(function (k) {
      if (k !== dir && parentOf(k) === dir) entries.push({ name: k.slice(dir === '/' ? 1 : dir.length + 1), type: F[k].dir ? 'dir' : 'file', size: F[k].dir ? 0 : F[k].size, mtime: F[k].mtime });
    });
    if (dir === '/backups') W.backups.forEach(function (b) { entries.push({ name: b.file, type: 'file', size: b.size, mtime: b.created }); });
    entries.sort(function (a, b) { return a.type === b.type ? a.name.localeCompare(b.name) : (a.type === 'dir' ? -1 : 1); });
    return { path: dir, entries: entries };
  }

  // ------------------------------------------------------------------ API routes
  function q(url, k) { var m = new RegExp('[?&]' + k + '=([^&]*)').exec(url); return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : null; }
  function me() { return { user: W.me, csrf: W.csrf }; }
  function status() {
    var up = W.state === 'running' ? Math.floor((now() - W.startedAt) / 1000) : 0;
    return {
      server: { state: W.state, pid: W.state === 'stopped' ? null : 4242, uptime: up, version: W.state === 'running' ? 'Paper 26.3-12-main@abc1234' : null,
        players: W.players.map(function (p) { return { name: p.name, since: p.since }; }), maxPlayers: 20,
        stats: W.state === 'running' ? { memoryBytes: 2.1e9 + Math.random() * 2e8, cpuPercent: 8 + Math.random() * 10 } : null, perf: W.perf },
      system: { platform: 'win32', release: '10.0.26100', hostname: 'MY-SERVER-PC', cpus: 12, cpuModel: 'Demo CPU', load: [0, 0, 0], totalMemory: 34359738368,
        freeMemory: 34359738368 - (W.state === 'running' ? 14e9 : 8e9), uptime: 86400, node: 'v22.12.0' },
      software: W.software, lan: ['192.168.1.20'], port: 25565, ftp: { port: 2121 }, panelPort: 25580, https: true,
      eula: { accepted: W.eulaAccepted, needed: !W.eulaAccepted, folder: 'C:\\Minecraft\\My Server' }
    };
  }
  var COMMANDS = null;
  function commands() {
    if (COMMANDS) return COMMANDS;
    var list = [];
    var add = function (src, defs) { defs.forEach(function (d) { list.push({ name: d[0], source: src, description: d[1], usage: '/' + d[0] + (d[2] ? ' ' + d[2] : ''), aliases: d[3] || [] }); }); };
    add('Minecraft', [['advancement', 'Gives or takes advancements.'], ['attribute', 'Reads or changes an attribute, e.g. minecraft:scale for player size.'], ['ban', 'Bans a player.', '<player> [reason]'],
      ['ban-ip', 'Bans an IP address.'], ['clear', 'Clears items from a player.'], ['deop', 'Removes operator status.', '<player>'], ['difficulty', 'Sets the difficulty.'], ['effect', 'Adds or removes effects.'],
      ['gamemode', 'Sets a player\'s game mode.', '<mode> [player]'], ['gamerule', 'Sets or reads a game rule.'], ['give', 'Gives an item.', '<player> <item> [count]'], ['help', 'Lists commands.'],
      ['kick', 'Kicks a player.', '<player> [reason]'], ['kill', 'Kills entities.'], ['list', 'Lists players.'], ['op', 'Makes a player an operator.', '<player>'], ['pardon', 'Unbans a player.', '<player>'],
      ['save-all', 'Saves the world.'], ['save-off', 'Turns off automatic saving.'], ['save-on', 'Turns on automatic saving.'], ['say', 'Sends a message to everyone.', '<message>'],
      ['seed', 'Shows the world seed.'], ['stop', 'Stops the server.'], ['time', 'Changes the time.', 'set <value>'], ['tp', 'Teleports entities.'], ['weather', 'Sets the weather.', '<clear|rain|thunder>'],
      ['whitelist', 'Manages the whitelist.', '<add|remove|on|off|list>'], ['worldborder', 'Manages the world border.']]);
    add('Paper', [['mspt', 'Shows tick times.'], ['tps', 'Shows ticks per second.'], ['version', 'Shows the server version.', '', ['ver']], ['plugins', 'Lists plugins.', '', ['pl']], ['paper', 'Paper commands.']]);
    add('Essentials', [['heal', 'Heals a player.', '[player]'], ['feed', 'Feeds a player.', '[player]'], ['fly', 'Toggles flying.', '[player] [on|off]'], ['god', 'Toggles god mode.', '[player]'],
      ['vanish', 'Hides you from other players.', '[player]', ['v']], ['mute', 'Mutes a player.', '<player> [time] [reason]'], ['tempban', 'Bans a player for a while.', '<player> <time> [reason]'],
      ['eco', 'Manages money.', '<give|take|set|reset> <player> <amount>'], ['balance', 'Shows money.', '[player]', ['bal', 'money']], ['seen', 'Shows when a player was last online.', '<player>'],
      ['whois', 'Shows player details.', '<player>'], ['kit', 'Gives a kit.', '<kit> [player]'], ['warp', 'Warps a player.', '<warp> [player]'], ['nick', 'Sets a nickname.', '<player> <nick|off>'],
      ['broadcast', 'Broadcasts a message.', '<message>', ['bc']], ['home', 'Teleports home.'], ['sethome', 'Sets a home.'], ['spawn', 'Teleports to spawn.'], ['tpa', 'Asks to teleport.', '<player>']]);
    add('LuckPerms', [['lp', 'Manages permissions.', '<user|group> ...', ['luckperms', 'perms']]]);
    add('spark', [['spark', 'Profiles the server.', '<profiler|tps|health|heapsummary>']]);
    add('Chunky', [['chunky', 'Pre-generates chunks.', '<start|pause|continue|cancel|radius>']]);
    COMMANDS = { commands: list, essentials: { kits: ['starter', 'tools'], warps: ['spawn', 'shops', 'castle'] } };
    return COMMANDS;
  }
  var HITS = {
    plugin: [['luckperms', 'LuckPerms', 'A permissions plugin for Minecraft servers.', 'Luck', 2300000, ['management', 'utility']],
      ['essentialsx', 'EssentialsX', 'The essential plugin suite for Minecraft servers.', 'EssentialsX', 1900000, ['utility', 'social']],
      ['spark', 'spark', 'A performance profiler for Minecraft clients, servers and proxies.', 'lucko', 1500000, ['optimization', 'utility']],
      ['chunky', 'Chunky', 'Pre-generates chunks, quickly and efficiently.', 'pop4959', 1200000, ['world-generation', 'utility']],
      ['geyser', 'Geyser', 'Lets Bedrock players join your Java server.', 'GeyserMC', 1100000, ['utility', 'social']],
      ['coreprotect', 'CoreProtect', 'Fast, efficient block logging, rollbacks and restores.', 'Intelli', 900000, ['management']],
      ['worldedit', 'WorldEdit', 'An in-game map editor.', 'EngineHub', 3000000, ['utility']],
      ['simple-voice-chat', 'Simple Voice Chat', 'A working voice chat in Minecraft.', 'henkelmax', 2000000, ['social']]],
    mod: [['fabric-api', 'Fabric API', 'Core library for Fabric mods.', 'modmuss50', 90000000, ['library']],
      ['lithium', 'Lithium', 'A general-purpose optimization mod.', 'jellysquid3', 30000000, ['optimization']],
      ['ferrite-core', 'FerriteCore', 'Memory usage optimizations.', 'malte0811', 25000000, ['optimization']],
      ['spark', 'spark', 'A performance profiler.', 'lucko', 15000000, ['optimization', 'utility']],
      ['memoryleakfix', 'Memory Leak Fix', 'Fixes memory leaks in Minecraft.', 'FX - PR0CESS', 8000000, ['optimization']],
      ['chunky', 'Chunky', 'Pre-generates chunks.', 'pop4959', 5000000, ['world-generation']]],
    datapack: [['terralith', 'Terralith', 'Over 95 new biomes, using only vanilla blocks.', 'Stardust Labs', 9000000, ['worldgen']],
      ['incendium', 'Incendium', 'A complete overhaul of the Nether.', 'Stardust Labs', 4000000, ['worldgen']],
      ['vanilla-tweaks', 'Small datapack tweaks', 'Little quality-of-life changes.', 'demo', 300000, ['utility']]]
  };
  function search(url) {
    var type = q(url, 'type') || 'plugin', source = q(url, 'source') || 'modrinth', text = (q(url, 'q') || '').toLowerCase();
    var hits = (HITS[type] || HITS.plugin).filter(function (h) { return !text || (h[1] + ' ' + h[2]).toLowerCase().indexOf(text) >= 0; }).map(function (h, i) {
      var spigot = source === 'spigot';
      return { id: spigot ? String(1000 + i) : h[0], title: h[1], description: h[2], author: h[3], downloads: spigot ? Math.round(h[4] / 7) : h[4], icon: null,
        categories: spigot ? [] : h[5], url: spigot ? 'https://www.spigotmc.org/resources/' : 'https://modrinth.com/' + (type === 'mod' ? 'mod' : type) + '/' + h[0],
        premium: spigot && i === 6, external: spigot && i === 4, rating: spigot ? (4 + Math.random()).toFixed(1) : null };
    });
    return { hits: source === 'spigot' && type !== 'plugin' ? [] : hits, total: hits.length, minecraft: '26.3' };
  }
  function backupsInfo() {
    var last = W.backups.filter(function (b) { return b.auto; }).sort(function (a, b) { return b.created - a.created; })[0];
    var base = last ? last.created : W.autoSince;
    return { folder: 'backups', items: W.backups.slice().sort(function (a, b) { return b.created - a.created; }), busy: false,
      auto: { settings: clone(W.auto), presets: [5, 10, 24], last: last ? last.created : null, lastError: null, next: W.auto.enabled ? base + W.auto.hours * 3600000 : null } };
  }
  function makeBackup(what, who, auto) {
    var name = (auto ? 'backup-auto-' : 'backup-') + what + '-' + stamp() + '.zip';
    if (W.state === 'running') { send('save-off', 'backup'); send('save-all flush', 'backup'); }
    W.backups.push({ file: name, size: what === 'full' ? 79691776 : 19398656, created: now(), auto: !!auto });
    if (W.state === 'running') { later(400, function () { send('save-on', 'backup'); note('Backup saved: backups/' + name); }); }
    log('backup made', { file: name, by: who });
    return { file: name };
  }

  var routes = [];
  function on(method, re, perm, fn) { routes.push({ method: method, re: re, perm: perm, fn: fn }); }

  on('GET', /^\/api\/state$/, null, function () { return { product: 'E_DX SCREEN TERMINAL PLUS', version: VERSION, needsSetup: false, loggedIn: !!W.me, title: W.title, theme: 'auto', me: W.me ? me() : null }; });
  on('POST', /^\/api\/login$/, null, function (b) {
    var name = String(b.username || '').trim();
    if (!name || !b.password) fail(400, 'Type any name and password. (It\'s a demo: nothing is checked or stored.)');
    var found = W.users.filter(function (u) { return u.name.toLowerCase() === name.toLowerCase(); })[0];
    W.me = found || user(name.slice(0, 32), 'owner');
    if (!found) W.users.unshift(W.me);
    log('login', { user: W.me.name, ip: '127.0.0.1' });
    return { ok: true, me: me() };
  });
  on('POST', /^\/api\/setup$/, null, function () { fail(409, 'Already set up.'); });
  on('POST', /^\/api\/logout$/, '', function () { log('logout', { user: W.me.name }); W.me = null; return { ok: true }; });
  on('GET', /^\/api\/me$/, '', function () { return me(); });
  on('POST', /^\/api\/me\/password$/, '', function (b) { if (String(b.password || '').length < 10) fail(400, 'Use 10 or more characters.'); return { ok: true }; });
  on('GET', /^\/api\/status$/, 'status', status);
  on('POST', /^\/api\/eula$/, 'settings', function (b) {
    if (b.accept !== true) fail(400, 'Tick "I accept" to accept the EULA.');
    W.eulaAccepted = true; F['/eula.txt'].text = F['/eula.txt'].text.replace('eula=false', 'eula=true');
    log('Minecraft EULA accepted', { by: W.me.name });
    return { ok: true, eula: status().eula };
  });
  on('POST', /^\/api\/power$/, 'power', function (b) {
    var who = W.me.name;
    if (b.action === 'start') start(who);
    else if (b.action === 'stop') stop(who);
    else if (b.action === 'restart') { stop(who, function () { later(400, function () { try { start(who); } catch (e) { note(e.message); } }); }); }
    else if (b.action === 'kill') { if (W.state === 'stopped') fail(409, 'The server isn\'t running.'); W.players = []; setPlayers(); note('Killed the server.'); setState('stopped'); }
    else fail(400, 'Unknown action.');
    log('power ' + b.action, { by: who });
    return { ok: true, state: W.state };
  });
  on('POST', /^\/api\/perf$/, 'console.send', function () { send('tps', W.me.name); send('mspt', W.me.name); return { ok: true }; });
  on('GET', /^\/api\/console(\?|$)/, 'console.view', function (b, url) { var after = +q(url, 'after') || 0; return { lines: W.lines.filter(function (l) { return l.n > after; }), state: W.state }; });
  on('POST', /^\/api\/console$/, 'console.send', function (b) {
    var cmd = String(b.command || '').replace(/^\//, '').trim();
    if (!cmd) fail(400, 'Type a command.');
    if (/[\r\n]/.test(cmd)) fail(400, 'Commands must be one line.');
    send(cmd, W.me.name);
    log('console command', { by: W.me.name, command: cmd });
    return { ok: true };
  });
  on('GET', /^\/api\/commands$/, 'console.view', commands);
  on('GET', /^\/api\/players$/, 'status', function () {
    var withId = function (n, i) { return { uuid: '00000000-0000-4000-8000-0000000000' + String(10 + i), name: n }; };
    return { running: W.state === 'running', online: W.players.map(function (p) { return { name: p.name, since: p.since }; }), whitelistOn: W.whitelistOn,
      whitelist: W.whitelist.map(withId), ops: W.ops.map(function (n, i) { return Object.assign(withId(n, i), { level: 4 }); }),
      banned: W.banned.map(function (n, i) { return Object.assign(withId(n, i), { reason: 'Banned by an operator.', created: new Date().toISOString(), source: W.me.name }); }),
      bannedIps: W.bannedIps, known: W.known.map(withId), scaleRange: [0.0625, 16] };
  });
  on('POST', /^\/api\/players$/, 'players', function (b) {
    var a = b.action, name = ['whitelist-on', 'whitelist-off', 'list'].indexOf(a) >= 0 ? '' : checkName(b.name), cmd;
    var reason = String(b.reason || '').replace(/[\r\n]/g, ' ').slice(0, 200);
    switch (a) {
      case 'whitelist-add': cmd = 'whitelist add ' + name; break;
      case 'whitelist-remove': cmd = 'whitelist remove ' + name; break;
      case 'whitelist-on': cmd = 'whitelist on'; break;
      case 'whitelist-off': cmd = 'whitelist off'; break;
      case 'list': cmd = 'list'; break;
      case 'op': cmd = 'op ' + name; break;
      case 'deop': cmd = 'deop ' + name; break;
      case 'kick': cmd = 'kick ' + name + (reason ? ' ' + reason : ''); break;
      case 'ban': cmd = 'ban ' + name + (reason ? ' ' + reason : ''); break;
      case 'pardon': cmd = 'pardon ' + name; break;
      case 'scale': { var v = Number(b.value); if (!(v >= 0.0625 && v <= 16)) fail(400, 'Size goes from 0.0625 (tiny) to 16 (giant).'); cmd = 'attribute ' + name + ' minecraft:scale base set ' + v; break; }
      case 'gamemode': if (['survival', 'creative', 'adventure', 'spectator'].indexOf(b.value) < 0) fail(400, 'Pick a game mode.'); cmd = 'gamemode ' + b.value + ' ' + name; break;
      default: fail(400, 'Unknown player action.');
    }
    if (W.state === 'running') { send(cmd, W.me.name); return { via: 'console', command: cmd }; }
    sendRaw(cmd); // stopped: the real panel edits the json files; here the effect is the same
    return { via: 'file' };
  });
  on('POST', /^\/api\/players\/essentials$/, 'players', function (b) {
    var name = checkName(b.name), a = b.args || {}, cmd;
    switch (b.action) {
      case 'heal': case 'feed': case 'balance': case 'seen': case 'whois': cmd = b.action + ' ' + name; break;
      case 'fly': case 'god': case 'vanish': cmd = b.action + ' ' + name + (a.state ? ' ' + a.state : ''); break;
      case 'mute': cmd = 'mute ' + name + (a.duration ? ' ' + a.duration : ''); break;
      case 'tempban': if (!/^(\d+(y|mo|w|d|h|m|s))+$/i.test(String(a.duration || ''))) fail(400, 'Durations look like 30m, 2h, 7d or 1w2d.'); cmd = 'tempban ' + name + ' ' + a.duration; break;
      case 'eco-give': case 'eco-take': case 'eco-set': if (!(Number(a.amount) >= 0)) fail(400, 'Enter an amount.'); cmd = 'eco ' + b.action.slice(4) + ' ' + name + ' ' + Number(a.amount); break;
      case 'kit': if (!a.kit) fail(400, 'Pick a kit.'); cmd = 'kit ' + a.kit + ' ' + name; break;
      case 'warp': if (!a.warp) fail(400, 'Pick a warp.'); cmd = 'warp ' + a.warp + ' ' + name; break;
      case 'nick': cmd = 'nick ' + name + ' ' + (a.nick || 'off'); break;
      case 'broadcast': cmd = 'broadcast ' + String(a.message || '').slice(0, 200); break;
      default: fail(400, 'Unknown Essentials action.');
    }
    send(cmd, W.me.name);
    return { ok: true, command: cmd };
  });
  on('POST', /^\/api\/commands\/scan$/, 'console.send', function () {
    if (W.state !== 'running') fail(409, 'Start the server first: the list comes from the running server.');
    send('help', 'panel: reading the command list');
    var c = commands();
    [['ajleaderboards', 'Commands for ajLeaderboards'], ['crates', 'Opens the crates menu.'], ['imageframe', 'Places images in item frames.']].forEach(function (x) {
      if (!c.commands.some(function (y) { return y.name === x[0]; })) c.commands.push({ name: x[0], source: 'Server', description: x[1], usage: '/' + x[0], aliases: [], fromServer: true });
    });
    c.commands.sort(function (a, b) { return a.name.localeCompare(b.name); });
    c.scannedAt = now(); c.scannedCount = c.commands.length;
    return Object.assign({ count: c.commands.length }, c);
  });
  var UPD = { channel: 'release', auto: true, checkHours: 6 }, updLast = null;
  function updInfo() { return { settings: clone(UPD), version: VERSION, commit: null, channel: 'release', fromGit: false, last: updLast, busy: false, serverRunning: W.state !== 'stopped' }; }
  on('GET', /^\/api\/updates$/, 'settings', updInfo);
  on('PUT', /^\/api\/updates$/, 'settings', function (b) { UPD = { channel: b.channel, auto: b.auto !== false, checkHours: +b.checkHours || 6 }; return updInfo(); });
  on('POST', /^\/api\/updates\/check$/, 'settings', function () {
    updLast = UPD.channel === 'off' ? { channel: 'off', available: false, checkedAt: now() }
      : { channel: UPD.channel, available: false, checkedAt: now(), version: VERSION, url: 'https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/releases' };
    return updInfo();
  });
  on('POST', /^\/api\/updates\/apply$/, 'settings', function () { fail(409, 'You already have the newest version. (In the demo nothing is installed.)'); });
  on('GET', /^\/api\/properties$/, 'settings', function () { return { properties: clone(W.props), running: W.state === 'running' }; });
  on('PUT', /^\/api\/properties$/, 'settings', function (b) {
    var ch = b.changes || {}; Object.keys(ch).forEach(function (k) { W.props.forEach(function (p) { if (p.key === k && !p.secret) p.value = String(ch[k]); }); });
    log('server.properties changed', { by: W.me.name });
    return { ok: true, note: W.state === 'running' ? 'Restart the server to apply the changes.' : null };
  });
  on('GET', /^\/api\/settings$/, 'settings', function () {
    return { settings: clone(W.settings), eula: W.eulaAccepted, jars: ['paper-26.3-12.jar'],
      tlsFingerprint: '3A:91:7C:0E:55:12:DE:4B:9F:A0:2C:61:88:17:B3:E5:7D:40:AA:19:C2:6F:08:93:5E:D1:74:2B:CC:60:1F:98', selfSigned: true, cloudflared: true };
  });
  on('PUT', /^\/api\/settings$/, 'settings', function (b) {
    Object.keys(b.settings || {}).forEach(function (k) { W.settings[k] = Object.assign({}, W.settings[k], b.settings[k]); });
    if (typeof b.eula === 'boolean') W.eulaAccepted = b.eula;
    log('settings changed', { by: W.me.name, sections: Object.keys(b.settings || {}) });
    return { ok: true, note: b.settings && b.settings.panel ? 'Panel address or HTTPS changes apply after restarting the panel.' : null };
  });

  on('GET', /^\/api\/files\?/, 'files.read', function (b, url) { return list(q(url, 'path') || '/'); });
  on('GET', /^\/api\/files\/read\?/, 'files.read', function (b, url) {
    var p = norm(q(url, 'path')), f = F[p];
    if (!f || f.dir) fail(404, 'No such file.');
    if (f.text === null || f.text === undefined) fail(415, 'That\'s not a text file. Download it instead.');
    return { path: p, text: f.text, mtime: f.mtime };
  });
  on('PUT', /^\/api\/files\/write$/, 'files.write', function (b) {
    var p = norm(b.path);
    var problems = /\.ya?ml$/i.test(p) && !b.force && LINT_YAML ? LINT_YAML(String(b.text || '')) : [];
    if (problems.length) return { ok: false, problems: problems };
    if (F[p] && F[p].dir) fail(400, 'That\'s a folder.');
    if (!F[parentOf(p)] && parentOf(p) !== '/') fail(404, 'The folder doesn\'t exist.');
    F[p] = { text: String(b.text || ''), size: String(b.text || '').length, mtime: now() };
    log('file saved', { by: W.me.name, path: p });
    return { ok: true, path: p, mtime: F[p].mtime };
  });
  on('POST', /^\/api\/files\/lint$/, 'files.read', function (b) { return { problems: LINT_YAML ? LINT_YAML(String(b.text || '')) : [] }; });
  on('POST', /^\/api\/files\/mkdir$/, 'files.write', function (b) { var p = norm(b.path); if (F[p]) fail(409, 'Something with that name already exists.'); addDir(p); F[p].mtime = now(); return { ok: true }; });
  on('POST', /^\/api\/files\/rename$/, 'files.write', function (b) {
    var from = norm(b.from), to = norm(b.to);
    if (!F[from]) fail(404, 'No such file.');
    if (F[to]) fail(409, 'Something with that name already exists.');
    Object.keys(F).forEach(function (k) { if (k === from || k.indexOf(from + '/') === 0) { F[to + k.slice(from.length)] = F[k]; delete F[k]; } });
    return { ok: true };
  });
  on('POST', /^\/api\/files\/delete$/, 'files.write', function (b) {
    var p = norm(b.path);
    if (p === '/') fail(400, 'You can\'t delete the server folder.');
    if (!F[p]) fail(404, 'No such file.');
    Object.keys(F).forEach(function (k) { if (k === p || k.indexOf(p + '/') === 0) delete F[k]; });
    log('file deleted', { by: W.me.name, path: p });
    return { ok: true };
  });
  on('PUT', /^\/api\/files\/upload\?/, 'files.write', function (b, url, raw) {
    var p = norm(q(url, 'dir') + '/' + q(url, 'name'));
    if (F[p] && q(url, 'overwrite') !== '1') fail(409, 'A file with that name is already there.');
    var size = raw && raw.size !== undefined ? raw.size : 0;
    F[p] = { text: null, size: size, mtime: now() };
    if (raw && raw.size < 200000 && /\.(txt|yml|yaml|json|properties|md|cfg|toml|log|mcfunction)$/i.test(p) && raw.text) {
      return raw.text().then(function (t) { F[p].text = t; return { ok: true, path: p }; });
    }
    return { ok: true, path: p };
  });
  on('GET', /^\/api\/shares$/, 'shares', function () { return { shares: W.shares }; });
  on('POST', /^\/api\/shares$/, 'shares', function (b) {
    var p = norm(b.path);
    if (!F[p] && p !== '/') fail(404, 'No such file.');
    var s = { id: token(24), path: p, isDir: p === '/' || !!(F[p] && F[p].dir), created: now(), expires: now() + (+b.hours || 24) * 3600000, maxDownloads: +b.maxDownloads || null, downloads: 0, by: W.me.name };
    W.shares.unshift(s);
    log('share link made', { by: W.me.name, path: p });
    return s;
  });
  on('DELETE', /^\/api\/shares\/[^/]+$/, 'shares', function (b, url) { var id = url.split('/').pop(); W.shares = W.shares.filter(function (s) { return s.id !== id; }); return { ok: true }; });

  on('GET', /^\/api\/software$/, 'status', function () { return W.software; });
  on('GET', /^\/api\/software\/paper(\?|$)/, 'paper', function (b, url) {
    var v = q(url, 'version');
    if (!v) return { versions: ['26.3', '26.2', '26.1', '1.21.11', '1.21.10', '1.21.8', '1.21.4', '1.20.6'] };
    var builds = [];
    for (var i = 0; i < 8; i++) builds.push({ id: (v === '26.3' ? 12 : 140) - i, channel: i < 6 ? 'STABLE' : 'BETA', time: new Date(now() - i * 86400000 * 2).toISOString(),
      changes: [['Fix entity tracking after teleport', 'Update upstream', 'Improve chunk loading', 'Fix a rare crash with hoppers', 'Faster startup', 'Update Adventure'][i % 6]] });
    return { version: v, builds: builds };
  });
  on('GET', /^\/api\/software\/fabric$/, 'paper', function () { return { games: ['26.3', '26.2', '26.1', '1.21.11', '1.21.10', '1.21.8', '1.21.4', '1.20.6', '1.20.1'], loader: '0.20.1', installer: '1.1.0' }; });
  on('POST', /^\/api\/software\/install$/, 'paper', function (b) {
    if (W.state !== 'stopped') fail(409, 'Stop the server first.');
    var jar = b.type === 'fabric' ? 'fabric-server-' + b.version + '.jar' : 'paper-' + b.version + '-' + b.build + '.jar';
    W.software = { jar: jar, exists: true, type: b.type, minecraft: b.version, dataFormat: [121, 0], javaVersion: 25, size: b.type === 'fabric' ? 180224 : 52428800 };
    log('server software installed', { by: W.me.name, jar: jar });
    return { ok: true, installed: jar };
  });

  on('GET', /^\/api\/plugins$/, 'plugins', function () {
    var kind = W.software.type === 'fabric' ? 'mod' : 'plugin';
    return { installed: { kind: kind, folder: kind === 'mod' ? 'mods' : 'plugins', items: clone(W.plugins) }, datapacks: { folder: 'world/datapacks', items: clone(W.datapacks) }, defaultSource: 'modrinth' };
  });
  on('GET', /^\/api\/plugins\/search\?/, 'plugins', function (b, url) { return search(url); });
  on('POST', /^\/api\/plugins\/install$/, 'plugins', function (b) {
    var type = b.type || 'plugin';
    var hit = (HITS[type] || HITS.plugin).filter(function (h) { return h[0] === b.id; })[0] || (HITS[type] || HITS.plugin)[+b.id - 1000];
    if (!hit) fail(404, 'Not found.');
    if (type === 'datapack') {
      W.datapacks.push({ file: hit[0] + '.zip', folder: false, size: 1048576, description: hit[2], note: null });
      return { ok: true, file: hit[0] + '.zip', needsRestart: false };
    }
    var file = hit[1].replace(/\s+/g, '') + '-1.0.0.jar';
    W.plugins = W.plugins.filter(function (p) { return p.name !== hit[1]; });
    W.plugins.push({ file: file, enabled: true, size: 1048576, name: hit[1], version: '1.0.0', description: hit[2], authors: hit[3], paper: false });
    log('plugin installed', { by: W.me.name, file: file });
    return { ok: true, file: file, needsRestart: true };
  });
  on('GET', /^\/api\/plugins\/updates(\?|$)/, 'plugins', function (b, url) {
    var items;
    if (q(url, 'target') === 'datapacks') {
      items = W.datapacks.map(function (d) {
        return d.folder ? { file: d.file, name: d.file, current: null, source: 'unknown', status: 'local', latest: null, url: null, canUpdate: false }
          : { file: d.file, name: d.file, current: '2.5.1', source: 'modrinth', status: 'update', latest: '2.5.6', url: 'https://modrinth.com/', canUpdate: true };
      });
    } else {
      items = W.plugins.map(function (p) {
        if (p.name === 'LuckPerms') return { file: p.file, name: p.name, current: p.version, source: 'modrinth', status: p.version === '5.5.18' ? 'current' : 'update', latest: '5.5.18', url: 'https://modrinth.com/plugin/luckperms', canUpdate: p.version !== '5.5.18' };
        if (p.name === 'Essentials') return { file: p.file, name: p.name, current: p.version, source: 'spigot-name', status: 'maybe', latest: '2.22.2', url: 'https://www.spigotmc.org/resources/', canUpdate: false, note: 'Matched by name on SpigotMC. Check the page before updating.' };
        if (p.name === 'spark' || p.name === 'Chunky') return { file: p.file, name: p.name, current: p.version, source: 'modrinth', status: 'current', latest: p.version, url: 'https://modrinth.com/', canUpdate: false };
        return { file: p.file, name: p.name, current: p.version, source: 'unknown', status: 'unknown', latest: null, url: null, canUpdate: false };
      });
    }
    return { items: items, updates: items.filter(function (i) { return i.status === 'update'; }), unknown: [] };
  });
  on('POST', /^\/api\/plugins\/update$/, 'plugins', function (b) {
    W.plugins.forEach(function (p) { if (p.file === b.file) { p.version = '5.5.18'; p.file = p.file.replace('5.5.17', '5.5.18'); } });
    W.datapacks.forEach(function (d) { if (d.file === b.file) d.description = 'Updated to 2.5.6'; });
    return { ok: true, file: b.file };
  });
  on('POST', /^\/api\/plugins\/toggle$/, 'plugins', function (b) { W.plugins.forEach(function (p) { if (p.file === b.file) p.enabled = !!b.enable; }); return { ok: true }; });
  on('POST', /^\/api\/plugins\/remove$/, 'plugins', function (b) {
    W.plugins = W.plugins.filter(function (p) { return p.file !== b.file; });
    W.datapacks = W.datapacks.filter(function (p) { return p.file !== b.file; });
    return { ok: true };
  });
  on('POST', /^\/api\/datapacks\/create$/, 'plugins', function (b) {
    var name = String(b.name || '').toLowerCase();
    if (!/^[a-z0-9_.-]{1,64}$/.test(name)) fail(400, 'Use lowercase letters, numbers, _ . or - for the name.');
    var ns = String(b.namespace || name).toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
    var root = '/world/datapacks/' + name;
    if (F[root]) fail(409, 'A datapack with that name already exists.');
    [root, root + '/data', root + '/data/' + ns, root + '/data/' + ns + '/function', root + '/data/' + ns + '/advancement', root + '/data/' + ns + '/recipe', root + '/data/' + ns + '/loot_table',
      root + '/data/minecraft', root + '/data/minecraft/tags', root + '/data/minecraft/tags/function'].forEach(addDir);
    addFile(root + '/pack.mcmeta', JSON.stringify({ pack: { description: String(b.description || name), min_format: [121, 0], max_format: [121, 0] } }, null, 2) + '\n');
    addFile(root + '/data/' + ns + '/function/load.mcfunction', 'say ' + name + ' loaded\n');
    addFile(root + '/data/' + ns + '/function/tick.mcfunction', '# runs every tick\n');
    addFile(root + '/data/minecraft/tags/function/load.json', JSON.stringify({ values: [ns + ':load'] }, null, 2) + '\n');
    addFile(root + '/data/minecraft/tags/function/tick.json', JSON.stringify({ values: [ns + ':tick'] }, null, 2) + '\n');
    W.datapacks.push({ file: name, folder: true, size: 0, description: String(b.description || name), note: null });
    return { ok: true, path: root, format: [121, 0] };
  });

  on('GET', /^\/api\/backups$/, 'backups', backupsInfo);
  on('POST', /^\/api\/backups$/, 'backups', function (b) { return makeBackup(b.what === 'full' ? 'full' : 'world', W.me.name, false); });
  on('PUT', /^\/api\/backups\/auto$/, 'backups', function (b) {
    var hours = Number(b.hours), keep = Number(b.keep);
    if (!(Math.floor(hours) === hours && hours >= 1 && hours <= 168)) fail(400, 'Back up every 1 to 168 hours (whole hours).');
    if (!(Math.floor(keep) === keep && keep >= 1 && keep <= 200)) fail(400, 'Keep 1 to 200 automatic backups.');
    if (b.what !== 'world' && b.what !== 'full') fail(400, 'Back up the world or everything.');
    W.auto = { enabled: b.enabled === true, hours: hours, what: b.what, keep: keep, onlyWhenUsed: b.onlyWhenUsed !== false };
    W.settings.backups.auto = W.auto;
    log('automatic backups changed', { by: W.me.name, settings: W.auto });
    return backupsInfo().auto;
  });
  on('DELETE', /^\/api\/backups\/[^/]+$/, 'backups', function (b, url) { var f = decodeURIComponent(url.split('/').pop()); W.backups = W.backups.filter(function (x) { return x.file !== f; }); return { ok: true }; });
  on('GET', /^\/api\/schedules$/, 'schedules', function () { return { tasks: clone(W.schedules) }; });
  on('PUT', /^\/api\/schedules$/, 'schedules', function (b) {
    W.schedules = (b.tasks || []).slice(0, 50).map(function (t) { return Object.assign({ id: t.id || token(8), enabled: true, days: [0, 1, 2, 3, 4, 5, 6], warnMinutes: 0, backupWhat: 'world', lastRun: null }, t); });
    log('schedules changed', { by: W.me.name });
    return { tasks: clone(W.schedules) };
  });
  on('GET', /^\/api\/users$/, 'users', function () { return { users: clone(W.users), roles: ROLE_LABELS }; });
  on('POST', /^\/api\/users$/, 'users', function (b) {
    var name = String(b.name || '');
    if (!/^[A-Za-z0-9_.-]{2,32}$/.test(name)) fail(400, 'Names are 2-32 letters, numbers, _ . or -.');
    if (String(b.password || '').length < 10) fail(400, 'Passwords need 10 or more characters.');
    if (W.users.some(function (u) { return u.name.toLowerCase() === name.toLowerCase(); })) fail(409, 'That name is taken.');
    var u = user(name, ROLES[b.role] ? b.role : 'viewer'); u.ftp = !!b.ftp; W.users.push(u);
    log('user added', { by: W.me.name, user: name });
    return { ok: true, user: u };
  });
  on('PUT', /^\/api\/users\/[^/]+$/, 'users', function (b, url) {
    var name = decodeURIComponent(url.split('/').pop());
    W.users.forEach(function (u) { if (u.name === name) { if (b.role && ROLES[b.role]) { u.role = b.role; u.roleLabel = ROLE_LABELS[b.role]; u.permissions = ROLES[b.role]; } if (b.ftp !== undefined) u.ftp = !!b.ftp; } });
    return { ok: true };
  });
  on('DELETE', /^\/api\/users\/[^/]+$/, 'users', function (b, url) {
    var name = decodeURIComponent(url.split('/').pop());
    if (W.me && W.me.name === name) fail(400, 'You can\'t remove your own account.');
    W.users = W.users.filter(function (u) { return u.name !== name; });
    return { ok: true };
  });
  on('GET', /^\/api\/audit$/, 'users', function () { return { entries: W.audit.slice(0, 200) }; });
  on('GET', /^\/api\/network$/, 'network', function () {
    return { upnp: clone(W.network), mappings: clone(W.mappings), tunnel: clone(W.tunnel), lan: ['192.168.1.20'], panelPort: 25580, ftpPort: 2121, gamePort: 25565 };
  });
  on('POST', /^\/api\/network\/upnp$/, 'network', function (b) {
    return new Promise(function (resolve) {
      setTimeout(function () {
        if (b.action === 'remove') { W.mappings = []; W.network.upnp = false; resolve({ ok: true, mappings: [] }); return; }
        if (b.action === 'apply') {
          W.network = Object.assign(W.network, { upnp: true, upnpGamePort: !!b.game, upnpPanel: !!b.panel, upnpFtp: !!b.ftp });
          W.mappings = [];
          if (b.game) W.mappings.push({ port: 25565, protocol: 'TCP', label: 'Minecraft' });
          if (b.panel) W.mappings.push({ port: 25580, protocol: 'TCP', label: 'Panel' });
          if (b.ftp) W.mappings.push({ port: 2121, protocol: 'TCP', label: 'FTP' });
          resolve({ ok: true, mapped: W.mappings.map(function (m) { return m.label + ' ' + m.port; }), mappings: W.mappings, publicIp: '203.0.113.42' });
          return;
        }
        resolve({ ok: true, router: 'Demo Home Router', publicIp: '203.0.113.42' });
      }, 900);
    });
  });
  on('POST', /^\/api\/network\/tunnel$/, 'network', function (b) {
    if (b.action === 'stop') { W.tunnel.running = false; W.tunnel.url = null; return { ok: true, tunnel: clone(W.tunnel) }; }
    return new Promise(function (resolve) {
      setTimeout(function () {
        W.tunnel.running = true; W.tunnel.url = 'https://demo-' + token(6).toLowerCase() + '.trycloudflare.com';
        W.tunnel.recent = ['Your quick Tunnel has been created! Visit it at ' + W.tunnel.url];
        resolve({ ok: true, url: W.tunnel.url, tunnel: clone(W.tunnel) });
      }, 1200);
    });
  });

  // ------------------------------------------------------------------ fetch and EventSource in place of the network
  function jsonResponse(status, obj) {
    return new Response(JSON.stringify(obj), { status: status, headers: { 'Content-Type': 'application/json' } });
  }
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, opts) {
    var url = typeof input === 'string' ? input : input.url;
    if (url.indexOf('/api/') !== 0) return realFetch(input, opts);
    opts = opts || {};
    var method = (opts.method || 'GET').toUpperCase();
    var body = {}, raw = null;
    if (opts.body instanceof Blob) raw = opts.body;
    else if (typeof opts.body === 'string') { try { body = JSON.parse(opts.body); } catch (e) { body = {}; } }
    return new Promise(function (resolve) { setTimeout(resolve, 60 + Math.random() * 120); }).then(function () {
      var path = url.split('#')[0];
      var route = routes.filter(function (r) { return r.method === method && r.re.test(path); })[0];
      if (!route) return jsonResponse(404, { error: 'That part isn\'t in the demo.' });
      if (route.perm !== null && !W.me) return jsonResponse(401, { error: 'Please log in.' });
      if (route.perm && W.me.permissions.indexOf(route.perm) < 0) return jsonResponse(403, { error: 'Your account isn\'t allowed to do that.' });
      try {
        return Promise.resolve(route.fn(body, path, raw)).then(function (r) { return jsonResponse(200, r === undefined ? {} : r); },
          function (e) { return jsonResponse(e.status || 500, { error: e.message || String(e) }); });
      } catch (e) {
        return jsonResponse(e.status || 500, { error: e.message || String(e) });
      }
    });
  };

  function FakeEventSource(url) {
    var self = this;
    this.url = url;
    this.readyState = 1;
    this.handlers = {};
    var after = +(/after=(\d+)/.exec(url) || [])[1] || 0;
    setTimeout(function () {
      if (self.readyState === 2) return;
      self.fire('history', { lines: W.lines.filter(function (l) { return l.n > after; }).slice(-1000) });
      self.fire('state', { state: W.state });
      if (W.perf) self.fire('perf', W.perf);
    }, 50);
    this.listener = function (event, data) { if (self.readyState !== 2) self.fire(event, data); };
    listeners.push(this.listener);
  }
  FakeEventSource.prototype.addEventListener = function (type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); };
  FakeEventSource.prototype.removeEventListener = function (type, fn) { this.handlers[type] = (this.handlers[type] || []).filter(function (f) { return f !== fn; }); };
  FakeEventSource.prototype.fire = function (type, data) {
    var ev = { type: type, data: JSON.stringify(data) };
    (this.handlers[type] || []).forEach(function (fn) { try { fn(ev); } catch (e) { setTimeout(function () { throw e; }); } });
  };
  FakeEventSource.prototype.close = function () {
    this.readyState = 2;
    var l = this.listener;
    listeners = listeners.filter(function (x) { return x !== l; });
  };
  window.EventSource = FakeEventSource;

  // ------------------------------------------------------------------ demo banner, and links that would leave the demo
  function demoToast(msg) {
    var box = document.getElementById('toasts');
    if (!box) return;
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(function () { t.remove(); }, 4000);
  }
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (href.indexOf('/api/') === 0) { e.preventDefault(); demoToast('Downloads are turned off in the demo. In the real panel this downloads the file.'); }
  }, true);
  document.addEventListener('DOMContentLoaded', function () {
    var bar = document.createElement('div');
    bar.className = 'demo-bar';
    var home = document.createElement('a');
    home.href = '../';
    home.textContent = '\u2190 Back to the project page';
    var text = document.createElement('span');
    text.textContent = 'DEMO: a pretend server running in your browser. Log in with any name and password. Nothing is real and nothing is saved.';
    var gh = document.createElement('a');
    gh.href = 'https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/releases/latest';
    gh.textContent = 'Download the real thing';
    bar.appendChild(home); bar.appendChild(text); bar.appendChild(gh);
    document.body.insertBefore(bar, document.body.firstChild);
  });
})();
