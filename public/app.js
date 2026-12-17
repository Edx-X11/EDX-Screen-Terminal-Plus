/* E_DX SCREEN TERMINAL PLUS - web panel.
   No frameworks, no outside scripts: everything is drawn with the small h() helper below.
   Text from the server is always inserted as text, never as HTML. */
(function () {
  'use strict';

  // ------------------------------------------------------------------ tiny helpers
  var S = { me: null, csrf: '', state: null, page: 'dashboard', lines: [], lastLine: 0, serverState: 'stopped',
    players: [], perf: null, catalog: null, es: null, theme: 'auto' };

  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
    el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function bytes(n) {
    if (n === null || n === undefined) return '-';
    var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i ? n.toFixed(1) : n) + ' ' + u[i];
  }
  function ago(ms) {
    if (!ms) return '-';
    var s = Math.round((Date.now() - ms) / 1000);
    if (s < 60) return s + 's ago';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    return Math.round(s / 86400) + 'd ago';
  }
  function dur(sec) {
    var d = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    return (d ? d + 'd ' : '') + (d || hh ? hh + 'h ' : '') + m + 'm';
  }
  function when(ms) { return ms ? new Date(ms).toLocaleString() : '-'; }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem('edx:' + k); localStorage.setItem('edx:' + k, v); } catch (e) { return null; } }
  function can(p) { return !!(S.me && S.me.user.permissions.indexOf(p) >= 0); }

  function toast(msg, kind) {
    var t = h('div', { class: 'toast ' + (kind || '') }, msg);
    $('#toasts').appendChild(t);
    setTimeout(function () { t.remove(); }, kind === 'bad' ? 7000 : 3500);
  }

  function api(method, path, body, raw) {
    var opts = { method: method, headers: {}, credentials: 'same-origin' };
    if (S.csrf) opts.headers['X-CSRF-Token'] = S.csrf;
    if (raw !== undefined) { opts.body = raw; }
    else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch(path, opts).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : {}; } catch (e) { j = { error: t || r.statusText }; }
        if (r.status === 401 && path !== '/api/login') { S.me = null; boot(); }
        if (!r.ok) { var err = new Error((j && j.error) || ('Error ' + r.status)); err.status = r.status; err.data = j; throw err; }
        return j;
      });
    });
  }
  function run(promise, okMsg) {
    return promise.then(function (r) { if (okMsg) toast(okMsg, 'ok'); return r; }, function (e) { toast(e.message, 'bad'); throw e; });
  }

  // Modal dialog. buttons: [{text, primary, danger, value}] -> resolves with value (or null).
  function dialog(title, content, buttons, wide) {
    return new Promise(function (resolve) {
      var ov;
      function close(v) { ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); }
      function onKey(e) { if (e.key === 'Escape') close(null); }
      var row = h('div', { class: 'row end' });
      (buttons || [{ text: 'OK', primary: true, value: true }]).forEach(function (b) {
        row.appendChild(h('button', { class: 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''),
          onclick: function () { close(typeof b.value === 'function' ? b.value() : b.value); } }, b.text));
      });
      ov = h('div', { class: 'overlay', onclick: function (e) { if (e.target === ov) close(null); } },
        h('div', { class: 'dialog' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' }, h('h3', { text: title }), content, row));
      document.body.appendChild(ov);
      document.addEventListener('keydown', onKey);
      var first = ov.querySelector('input,select,textarea,button');
      if (first) first.focus();
    });
  }
  function confirmBox(title, text, danger) {
    return dialog(title, h('p', { text: text }), [{ text: 'Cancel', value: false }, { text: danger ? 'Yes, do it' : 'OK', primary: !danger, danger: danger, value: true }]);
  }
  function prompt(title, label, value) {
    var inp = h('input', { type: 'text', value: value || '' });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') e.target.closest('.dialog').querySelector('.btn.primary').click(); });
    return dialog(title, h('label', { class: 'field' }, h('span', { text: label }), inp),
      [{ text: 'Cancel', value: null }, { text: 'OK', primary: true, value: function () { return inp.value; } }]);
  }
  function field(label, input, hint) { return h('label', { class: 'field' }, h('span', { text: label }), input, hint ? h('small', { class: 'muted', text: hint }) : null); }
  function check(label, checked) { var c = h('input', { type: 'checkbox', checked: checked }); return { el: h('label', { class: 'check' }, c, label), input: c }; }
  function box(title) { var b = h('section', { class: 'box' }, title ? h('h2', { text: title }) : null); for (var i = 1; i < arguments.length; i++) add(b, arguments[i]); return b; }

  // ------------------------------------------------------------------ themes
  var THEMES = { auto: 'E_DX Rose, match the device', edx: 'E_DX Rose (dark)', dawn: 'Rose Dawn (light)', dos: 'MS-DOS blue', green: 'Green screen', amber: 'Amber screen', tty: 'Linux console', modern: 'Modern' };
  // "auto" is E_DX Rose or Rose Dawn, whichever matches the device's light or dark setting, and follows it when it changes
  var lightMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  function paintTheme() {
    var t = S.theme === 'auto' ? (lightMedia && lightMedia.matches ? 'dawn' : 'edx') : S.theme;
    document.body.className = 'theme-' + t;
  }
  if (lightMedia && lightMedia.addEventListener) lightMedia.addEventListener('change', function () { if (S.theme === 'auto') paintTheme(); });
  function setTheme(t) {
    if (!THEMES[t]) t = 'auto';
    S.theme = t;
    paintTheme();
    store('theme', t);
  }

  // ------------------------------------------------------------------ boot, setup and login
  function boot() {
    if (S.es) { S.es.close(); S.es = null; }
    return api('GET', '/api/state').then(function (st) {
      S.state = st;
      setTheme(store('theme') || st.theme || 'auto');
      document.title = st.title + ' \u2014 E_DX SCREEN TERMINAL PLUS';
      if (st.needsSetup) return showSetup();
      if (!st.loggedIn) return showLogin();
      S.me = st.me; S.csrf = st.me.csrf;
      showShell();
    }).catch(function (e) {
      clear($('#app')).appendChild(h('div', { class: 'login' }, box('Can\'t reach the panel', h('p', { text: e.message }), h('button', { class: 'btn', onclick: boot }, 'Try again'))));
    });
  }

  var LOGO = ' ___  _____  __  __   ___  ___  ___  ___  ___  _  _ \n| __||  _  \\ \\ \\/ /  / __|/ __|| _ \\| __|| __|| \\| |\n| _| | |_| |  >  <   \\__ \\ (__ |   /| _| | _| | .` |\n|___||_____/ /_/\\_\\  |___/\\___||_|_\\|___||___||_|\\_|\n        T E R M I N A L   P L U S';

  function showSetup() {
    var code = h('input', { type: 'text', autocomplete: 'off', placeholder: 'e.g. 3F9A01BC' });
    var user = h('input', { type: 'text', autocomplete: 'username', placeholder: 'your name' });
    var pw = h('input', { type: 'password', autocomplete: 'new-password' });
    var pw2 = h('input', { type: 'password', autocomplete: 'new-password' });
    var form = h('form', { onsubmit: function (e) {
      e.preventDefault();
      if (pw.value !== pw2.value) return toast('The passwords don\'t match.', 'bad');
      run(api('POST', '/api/setup', { code: code.value, username: user.value, password: pw.value })).then(function () { toast('Welcome! Your owner account is ready.', 'ok'); boot(); });
    } },
      h('p', { text: 'First run: make the owner account. The one-time setup code is shown in the window where you started the panel (and in .edx-terminal/SETUP-CODE.txt).' }),
      field('Setup code', code), field('Username', user), field('Password (10+ characters)', pw), field('Password again', pw2),
      h('div', { class: 'row end' }, h('button', { class: 'btn primary', type: 'submit' }, 'Create owner account')));
    clear($('#app')).appendChild(h('div', { class: 'login' }, h('div', { class: 'login-inner' }, h('pre', { text: LOGO }), box('Welcome to ' + S.state.title, form))));
    code.focus();
  }

  function showLogin() {
    var user = h('input', { type: 'text', autocomplete: 'username' });
    var pw = h('input', { type: 'password', autocomplete: 'current-password' });
    var form = h('form', { onsubmit: function (e) {
      e.preventDefault();
      run(api('POST', '/api/login', { username: user.value, password: pw.value })).then(function () { boot(); }, function () { pw.value = ''; pw.focus(); });
    } }, field('Username', user), field('Password', pw), h('div', { class: 'row end' }, h('button', { class: 'btn primary', type: 'submit' }, 'Log in')));
    clear($('#app')).appendChild(h('div', { class: 'login' }, h('div', { class: 'login-inner' }, h('pre', { text: LOGO }),
      box(S.state.title, form, h('p', { class: 'muted small', text: 'Locked out? Run the panel with --reset-password <name> on the server PC.' })))));
    user.focus();
  }

  // ------------------------------------------------------------------ the main shell
  var PAGES = [
    ['dashboard', 'Dashboard', 'status', 'F1'], ['console', 'Console', 'console.view', 'F2'], ['players', 'Players', 'status', 'F3'],
    ['files', 'Files', 'files.read', 'F4'], ['plugins', 'Plugins & Mods', 'plugins', 'F5'], ['software', 'Server Software', 'paper', 'F6'],
    ['backups', 'Backups', 'backups', 'F7'], ['schedules', 'Schedules', 'schedules', 'F8'], ['commands', 'Commands', 'console.view', ''],
    ['sep'], ['settings', 'Settings', 'settings', 'F9'], ['network', 'Remote Access', 'network', ''], ['shares', 'Share Links', 'shares', ''],
    ['users', 'Users', 'users', 'F10'], ['audit', 'Activity Log', 'users', ''], ['account', 'My Account', null, '']
  ];

  function showShell() {
    var side = h('nav', { class: 'side', 'aria-label': 'Pages' });
    PAGES.forEach(function (p) {
      if (p[0] === 'sep') { side.appendChild(h('div', { class: 'sep' })); return; }
      if (p[2] && !can(p[2])) return;
      side.appendChild(h('a', { href: '#/' + p[0], 'data-page': p[0], onclick: function () { side.classList.remove('open'); } }, p[1], p[3] ? h('span', { class: 'key', text: p[3] }) : null));
    });
    var themeSel = h('select', { 'aria-label': 'Theme', onchange: function () { setTheme(themeSel.value); } });
    Object.keys(THEMES).forEach(function (k) { themeSel.appendChild(h('option', { value: k, text: THEMES[k] })); });
    themeSel.value = S.theme;
    var top = h('header', { class: 'topbar' },
      h('button', { class: 'menu-btn', 'aria-label': 'Menu', onclick: function () { side.classList.toggle('open'); } }, '\u2261'),
      h('img', { src: '/server-icon.png', alt: '' }), h('span', { class: 'brand', text: 'E_DX SCREEN TERMINAL+' }),
      h('span', { class: 'title', text: '\u2502 ' + S.state.title }), themeSel,
      h('span', { class: 'who' }, S.me.user.name + ' [' + S.me.user.roleLabel + '] '),
      h('button', { class: 'btn small', onclick: function () { api('POST', '/api/logout', {}).then(function () { S.me = null; boot(); }); } }, 'Log out'));
    var status = h('footer', { class: 'statusbar' }, h('span', { id: 'sb-state' }), h('span', { id: 'sb-players' }), h('span', { id: 'sb-perf' }),
      h('span', { class: 'spacer' }), h('span', { text: 'v' + S.state.version + ' \u00b7 free & open source (MIT)' }));
    clear($('#app')).appendChild(h('div', { class: 'shell' }, top, side, h('main', { id: 'main' }), status));
    connectStream();
    route();
    refreshStatusbar();
    if (can('status')) {
      api('GET', '/api/status').then(function (st) {
        S.eulaNeeded = !!(st.eula && st.eula.needed);
        if (S.eulaNeeded && !S.eulaAsked) {
          S.eulaAsked = true;
          eulaPrompt(st.eula).then(function (ok) { if (ok && S.page === 'dashboard') route(); });
        }
      }, function () { /* the dashboard shows errors */ });
    }
  }

  function refreshStatusbar() {
    var st = $('#sb-state');
    if (!st) return;
    st.textContent = 'Server: ' + S.serverState.toUpperCase();
    st.className = 'state-' + S.serverState;
    document.body.setAttribute('data-state', S.serverState);
    $('#sb-players').textContent = 'Players: ' + S.players.length;
    $('#sb-perf').textContent = S.perf && S.perf.tps ? 'TPS ' + S.perf.tps[0] + (S.perf.mspt ? ' \u00b7 MSPT ' + S.perf.mspt[0] : '') : '';
  }

  // Live console + state over Server-Sent Events (reconnects by itself).
  function connectStream() {
    if (!can('console.view')) return;
    if (S.es) S.es.close();
    var es = new EventSource('/api/console/stream?after=' + S.lastLine);
    S.es = es;
    es.addEventListener('history', function (e) { JSON.parse(e.data).lines.forEach(pushLine); });
    es.addEventListener('line', function (e) { pushLine(JSON.parse(e.data)); });
    es.addEventListener('state', function (e) { S.serverState = JSON.parse(e.data).state; refreshStatusbar(); onLive('state'); });
    es.addEventListener('players', function (e) { S.players = JSON.parse(e.data).players; refreshStatusbar(); onLive('players'); });
    es.addEventListener('perf', function (e) { S.perf = JSON.parse(e.data); refreshStatusbar(); onLive('perf'); });
    es.onerror = function () { if (!S.me) es.close(); };
  }
  function pushLine(l) {
    if (l.n <= S.lastLine) return;
    S.lastLine = l.n;
    S.lines.push(l);
    if (S.lines.length > 3000) S.lines.shift();
    var c = $('#console');
    if (c) appendConsoleLine(c, l, true);
  }
  var liveHooks = {};
  function onLive(kind) { if (liveHooks[kind]) liveHooks[kind](); }

  function route() {
    var page = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/')[0];
    var def = PAGES.find(function (p) { return p[0] === page; });
    if (!def || (def[2] && !can(def[2]))) page = 'dashboard';
    S.page = page;
    liveHooks = {};
    document.querySelectorAll('.side a').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-page') === page); });
    var main = clear($('#main'));
    (VIEWS[page] || VIEWS.dashboard)(main);
    main.focus && main.focus();
  }
  window.addEventListener('hashchange', function () { var sd = $('.side'); if (sd) sd.classList.remove('open'); if (S.me) route(); });
  document.addEventListener('keydown', function (e) {
    if (!S.me || e.ctrlKey || e.altKey || e.metaKey) return;
    var m = /^F(\d+)$/.exec(e.key);
    if (!m) return;
    var p = PAGES.find(function (x) { return x[3] === e.key; });
    if (p && (!p[2] || can(p[2]))) { e.preventDefault(); location.hash = '#/' + p[0]; }
  });

  // ------------------------------------------------------------------ Minecraft EULA (first launch)
  // Resolves true once the EULA is accepted.
  function eulaPrompt(eula) {
    var link = h('a', { href: 'https://aka.ms/MinecraftEULA', target: '_blank', rel: 'noopener noreferrer', text: 'Read the Minecraft EULA (aka.ms/MinecraftEULA)' });
    if (!can('settings')) {
      return dialog('Minecraft EULA', h('div', null,
        h('p', { text: 'Accept the Minecraft EULA in your server directory to start the server.' }),
        h('p', { class: 'muted', text: 'Your account can\'t accept it. Ask the server owner to log in and accept it.' }), link)).then(function () { return false; });
    }
    var agree = check('I have read and accept the Minecraft EULA', false);
    return dialog('Accept the Minecraft EULA', h('div', null,
      h('p', { class: 'big-note', text: 'Accept the Minecraft EULA in your server directory to start the server.' }),
      h('p', { class: 'muted', text: 'Minecraft servers only run after the owner agrees to Mojang\'s End User License Agreement. Accepting writes eula=true to eula.txt in:' }),
      h('p', null, h('code', { text: eula && eula.folder ? eula.folder : 'the server folder' })),
      h('p', null, link), agree.el),
      [{ text: 'Not now', value: false }, { text: 'Accept and continue', primary: true, value: function () { return agree.input.checked ? 'yes' : 'unticked'; } }]
    ).then(function (v) {
      if (v === 'unticked') { toast('Tick "I have read and accept the Minecraft EULA" first.', 'bad'); return eulaPrompt(eula); }
      if (v !== 'yes') return false;
      return run(api('POST', '/api/eula', { accept: true }), 'EULA accepted. You can start the server now.').then(function () { S.eulaNeeded = false; S.eulaAcceptedAt = Date.now(); return true; });
    });
  }

  // ------------------------------------------------------------------ pages
  var VIEWS = {};

  VIEWS.dashboard = function (main) {
    var stateEl = h('div', { class: 'big' });
    var info = h('div', { class: 'small' });
    var res = h('div');
    var perf = h('div');
    var power = h('div', { class: 'row' });
    var players = h('div');
    if (can('power')) {
      [['start', 'Start', 'primary'], ['restart', 'Restart', ''], ['stop', 'Stop', ''], ['kill', 'Kill', 'danger']].forEach(function (b) {
        power.appendChild(h('button', { class: 'btn ' + b[2], 'data-action': b[0], onclick: function () {
          var go = b[0] === 'kill' ? confirmBox('Kill the server?', 'Killing doesn\'t save the world. Only use it if Stop doesn\'t work.', true)
            : (b[0] === 'start' || b[0] === 'restart') && S.eulaNeeded ? eulaPrompt(S.eulaInfo) : Promise.resolve(true);
          go.then(function (ok) { if (ok) run(api('POST', '/api/power', { action: b[0] })).then(load); });
        } }, b[1]));
      });
    }
    main.appendChild(h('div', { class: 'grid' },
      box('Server', stateEl, info, h('div', { class: 'row' }, power)),
      box('Resources', res),
      box('Performance', perf, can('console.send') ? h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: function () { run(api('POST', '/api/perf', {}), 'Measuring...'); } }, 'Measure TPS now')) : null),
      box('Online players', players)));
    var eulaBox = h('div');
    main.insertBefore(eulaBox, main.firstChild);
    var howTo = box('How people join');
    main.appendChild(howTo);

    function meter(pct) { return h('div', { class: 'meter' }, (function () { var i = h('i'); i.style.width = Math.max(0, Math.min(100, pct)) + '%'; return i; })()); }
    function load() {
      return api('GET', '/api/status').then(function (s) {
        S.serverState = s.server.state; S.players = s.server.players; S.perf = s.server.perf || S.perf;
        S.eulaNeeded = !!(s.eula && s.eula.needed) && !(S.eulaAcceptedAt && Date.now() - S.eulaAcceptedAt < 15000); S.eulaInfo = s.eula; // a refresh that started before accepting can arrive late
        clear(eulaBox);
        if (S.eulaNeeded) {
          eulaBox.appendChild(h('div', { class: 'note bad row' },
            h('span', { class: 'spacer', text: 'Accept the Minecraft EULA in your server directory to start the server.' }),
            h('button', { class: 'btn primary', onclick: function () { eulaPrompt(s.eula).then(function (ok) { if (ok) load(); }); } }, can('settings') ? 'Accept the EULA' : 'More info')));
        }
        refreshStatusbar();
        stateEl.textContent = s.server.state.toUpperCase();
        var st = s.server.state, up = st === 'running' || st === 'starting';
        Array.prototype.forEach.call(power.querySelectorAll('button[data-action]'), function (btn) {
          var a = btn.getAttribute('data-action');
          btn.disabled = a === 'start' ? up || st === 'stopping' : a === 'kill' ? st === 'stopped' || st === 'crashed' : !up;
        });
        stateEl.className = 'big state-' + s.server.state;
        clear(info).appendChild(h('div', null,
          h('div', { text: s.server.version || (s.software.type !== 'unknown' ? s.software.type + ' ' + (s.software.minecraft || '') : 'Version shows once started') }),
          h('div', { class: 'muted', text: 'Jar: ' + (s.software.jar || 'none') + (s.software.javaVersion ? ' \u00b7 needs Java ' + s.software.javaVersion : '') }),
          s.server.uptime ? h('div', { class: 'muted', text: 'Up ' + dur(s.server.uptime) }) : null));
        var sys = s.system;
        var used = sys.totalMemory - sys.freeMemory;
        clear(res).appendChild(h('div', null,
          h('div', { text: 'Server RAM: ' + (s.server.stats ? bytes(s.server.stats.memoryBytes) : '-') + (s.server.stats && s.server.stats.cpuPercent !== null && s.server.stats.cpuPercent !== undefined ? ' \u00b7 CPU ' + s.server.stats.cpuPercent.toFixed(0) + '%' : '') }),
          h('div', { class: 'muted small', text: 'PC memory ' + bytes(used) + ' / ' + bytes(sys.totalMemory) }), meter(used / sys.totalMemory * 100),
          h('div', { class: 'muted small', text: sys.cpus + ' CPU threads \u00b7 ' + sys.platform + ' \u00b7 Node ' + sys.node })));
        drawPerf();
        drawPlayers();
        clear(howTo);
        howTo.appendChild(h('h2', { text: 'How people join' }));
        howTo.appendChild(h('div', null,
          h('div', null, 'On your network: ', h('code', { text: (s.lan[0] || 'this-pc') + (s.port !== 25565 ? ':' + s.port : '') })),
          h('div', { class: 'muted small' }, 'From the internet: your public IP (see Remote Access) with port ' + s.port + ' forwarded \u2014 or use UPnP on the Remote Access page.')));
      });
    }
    function drawPerf() {
      var p = S.perf;
      clear(perf).appendChild(p && p.tps ? h('div', null,
        h('div', null, 'TPS (1m/5m/15m): ', h('b', { class: p.tps[0] >= 19 ? 'ok' : p.tps[0] >= 15 ? 'warn' : 'bad', text: p.tps.join(' / ') })),
        p.mspt ? h('div', null, 'MSPT avg/min/max: ', h('b', { class: p.mspt[0] <= 40 ? 'ok' : p.mspt[0] <= 50 ? 'warn' : 'bad', text: p.mspt.join(' / ') })) : null,
        h('div', { class: 'muted small', text: 'Measured ' + ago(p.at) + '. 20 TPS is perfect; MSPT under 50 means no lag. For deep profiling install spark from Plugins.' }))
        : h('div', { class: 'muted', text: 'No numbers yet. Start the server and press "Measure TPS now".' }));
    }
    function drawPlayers() {
      clear(players).appendChild(S.players.length ? h('ul', null, S.players.map(function (p) {
        return h('li', null, h('a', { href: '#/players', text: p.name }), h('span', { class: 'muted small', text: ' online ' + ago(p.since).replace(' ago', '') }));
      })) : h('div', { class: 'muted', text: 'Nobody online.' }));
    }
    liveHooks.state = load; liveHooks.players = drawPlayers; liveHooks.perf = drawPerf;
    load();
    var timer = setInterval(function () { if (S.page !== 'dashboard') return clearInterval(timer); load(); }, 6000);
  };

  // ---- console
  function appendConsoleLine(c, l, scroll) {
    var atBottom = c.scrollHeight - c.scrollTop - c.clientHeight < 40;
    var cls = l.kind === 'err' || /\b(ERROR|SEVERE)\b|Exception/.test(l.text) ? 'err' : /\bWARN/.test(l.text) ? 'warn' : l.kind === 'cmd' ? 'cmd' : l.kind === 'panel' ? 'panel' : '';
    c.appendChild(h('div', { class: cls, text: l.text }));
    while (c.childNodes.length > 3000) c.removeChild(c.firstChild);
    if (scroll && atBottom) c.scrollTop = c.scrollHeight;
  }

  VIEWS.console = function (main) {
    var c = h('div', { id: 'console', class: 'console', tabindex: '0', 'aria-label': 'Server console' });
    S.lines.forEach(function (l) { appendConsoleLine(c, l, false); });
    var history = JSON.parse(store('history') || '[]');
    var hi = history.length;
    var input = h('input', { type: 'text', placeholder: can('console.send') ? 'Type a command (no / needed). Tab completes, \u2191\u2193 history.' : 'Your account can only watch the console.',
      disabled: !can('console.send'), autocomplete: 'off', spellcheck: 'false' });
    var sug = h('div', { class: 'suggest hidden' });
    var picked = -1;
    function suggestions() {
      var v = input.value.replace(/^\//, '');
      if (!S.catalog || !v || /\s/.test(v)) { sug.classList.add('hidden'); return []; }
      var list = S.catalog.commands.filter(function (c) {
        return c.name.indexOf(v.toLowerCase()) === 0 || (c.aliases || []).some(function (a) { return a.indexOf(v.toLowerCase()) === 0; });
      }).slice(0, 12);
      clear(sug);
      list.forEach(function (cmd, i) {
        sug.appendChild(h('div', { class: i === picked ? 'on' : '', onmousedown: function (e) { e.preventDefault(); input.value = cmd.name + ' '; sug.classList.add('hidden'); input.focus(); } },
          h('span', { class: 'src', text: cmd.source }), h('b', { text: cmd.usage || cmd.name }), ' ', h('span', { class: 'muted', text: cmd.description || '' })));
      });
      sug.classList.toggle('hidden', !list.length);
      return list;
    }
    input.addEventListener('input', function () { picked = -1; suggestions(); });
    input.addEventListener('keydown', function (e) {
      var list = sug.classList.contains('hidden') ? [] : suggestions();
      if (e.key === 'Tab' && list.length) { e.preventDefault(); input.value = list[Math.max(0, picked)].name + ' '; sug.classList.add('hidden'); return; }
      if (e.key === 'ArrowDown' && list.length) { e.preventDefault(); picked = Math.min(list.length - 1, picked + 1); suggestions(); return; }
      if (e.key === 'ArrowUp' && list.length && picked >= 0) { e.preventDefault(); picked--; suggestions(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); if (hi > 0) input.value = history[--hi]; return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); if (hi < history.length - 1) input.value = history[++hi]; else { hi = history.length; input.value = ''; } return; }
      if (e.key === 'Escape') { sug.classList.add('hidden'); return; }
      if (e.key === 'Enter') { e.preventDefault(); send(); }
    });
    function send() {
      var cmd = input.value.trim();
      if (!cmd) return;
      sug.classList.add('hidden');
      run(api('POST', '/api/console', { command: cmd })).then(function () {
        history.push(cmd); if (history.length > 100) history.shift(); hi = history.length; store('history', JSON.stringify(history));
        input.value = '';
      });
    }
    var filter = h('input', { type: 'search', placeholder: 'Filter lines...', oninput: function () {
      var q = filter.value.toLowerCase();
      Array.prototype.forEach.call(c.childNodes, function (d) { d.classList.toggle('hidden', !!q && d.textContent.toLowerCase().indexOf(q) < 0); });
    } });
    main.appendChild(box('Console \u2014 live',
      h('div', { class: 'row' }, filter, h('span', { class: 'spacer' }),
        h('button', { class: 'btn small', onclick: function () { clear(c); } }, 'Clear view'),
        h('button', { class: 'btn small', onclick: function () { c.scrollTop = c.scrollHeight; } }, 'Jump to end')),
      c, h('div', { class: 'console-input' }, h('span', { class: 'prompt', text: '>' }), input, h('button', { class: 'btn primary', onclick: send, disabled: !can('console.send') }, 'Send'), sug)));
    c.scrollTop = c.scrollHeight;
    if (!S.catalog) api('GET', '/api/commands').then(function (cat) { S.catalog = cat; });
    if (can('console.send')) input.focus();
  };

  // ---- commands catalog
  VIEWS.commands = function (main) {
    var q = h('input', { type: 'search', placeholder: 'Search commands, e.g. heal, eco, warp...' });
    var out = h('div', { class: 'table-wrap' });
    var info = h('span', { class: 'muted small' });
    var scanBtn = can('console.send') ? h('button', { class: 'btn small primary', title: 'Runs /help on the server and lists every command it knows', onclick: function () {
      scanBtn.disabled = true; scanBtn.textContent = 'Reading...';
      run(api('POST', '/api/commands/scan', {})).then(function (cat) {
        S.catalog = cat; draw(); toast('Read ' + cat.count + ' commands from the server.', 'ok');
      }).then(function () { scanBtn.disabled = false; scanBtn.textContent = 'Read all commands from the server'; },
        function () { scanBtn.disabled = false; scanBtn.textContent = 'Read all commands from the server'; });
    } }, 'Read all commands from the server') : null;
    main.appendChild(box('Commands from Minecraft, Paper and your plugins', h('div', { class: 'row' }, q, scanBtn, info), out));
    function draw() {
      info.textContent = S.catalog.commands.length + ' commands. ' + (S.catalog.scannedAt
        ? 'Last read from the server ' + when(S.catalog.scannedAt) + ' (' + S.catalog.scannedCount + ' found).'
        : 'Plugins that make their commands in code only show up after "Read all commands from the server" (the server must be running).');
      var s = q.value.toLowerCase();
      var list = S.catalog.commands.filter(function (c) { return !s || c.name.indexOf(s) >= 0 || (c.description || '').toLowerCase().indexOf(s) >= 0 || c.source.toLowerCase().indexOf(s) >= 0; });
      clear(out).appendChild(h('table', null, h('tr', null, h('th', { text: 'Command' }), h('th', { text: 'What it does' }), h('th', { class: 'hide-sm', text: 'From' }), h('th')),
        list.slice(0, 2000).map(function (c) {
          return h('tr', null, h('td', null, h('code', { text: c.usage || '/' + c.name }), c.aliases && c.aliases.length ? h('div', { class: 'muted small', text: 'also: ' + c.aliases.slice(0, 6).join(', ') }) : null),
            h('td', { text: c.description || '' }), h('td', { class: 'hide-sm muted', text: c.source + (c.fromServer ? ' (from /help)' : '') }),
            h('td', null, can('console.send') ? h('button', { class: 'btn small', onclick: function () { location.hash = '#/console'; setTimeout(function () { var i = $('.console-input input'); if (i) { i.value = c.name + ' '; i.focus(); } }, 50); } }, 'Use') : null));
        })));
    }
    q.addEventListener('input', draw);
    api('GET', '/api/commands').then(function (cat) { S.catalog = cat; draw(); });
  };

  // ---- players
  VIEWS.players = function (main) {
    var data = null;
    var online = h('div');
    var lists = h('div', { class: 'grid' });
    var addBox = h('div');
    main.appendChild(box('Online now', online));
    main.appendChild(addBox);
    main.appendChild(lists);
    var ess = null;
    api('GET', '/api/commands').then(function (cat) { S.catalog = cat; ess = cat.essentials; load(); });

    function act(action, name, extra) {
      var b = Object.assign({ action: action, name: name }, extra || {});
      return run(api('POST', '/api/players', b)).then(function (r) { toast(r.via === 'console' ? 'Sent: ' + r.command : 'Saved (the server is stopped, so the file was edited).', 'ok'); setTimeout(load, 700); });
    }
    function essAct(action, name, args) {
      return run(api('POST', '/api/players/essentials', { action: action, name: name, args: args || {} })).then(function (r) { toast('Sent: ' + r.command, 'ok'); });
    }

    function playerMenu(name) {
      var body = h('div');
      var reason = h('input', { type: 'text', placeholder: 'Reason (optional)' });
      var scale = h('input', { type: 'range', min: '0.0625', max: '4', step: '0.0625', value: '1' });
      var scaleNum = h('input', { type: 'number', min: '0.0625', max: '16', step: '0.0625', value: '1' });
      scale.addEventListener('input', function () { scaleNum.value = scale.value; });
      scaleNum.addEventListener('input', function () { scale.value = scaleNum.value; });
      function btn(text, fn, cls) { return h('button', { class: 'btn small ' + (cls || ''), onclick: fn }, text); }
      add(body, [
        h('p', { class: 'muted small', text: 'Names are used exactly as written, so Bedrock names like ".Steve" and odd names work.' }),
        h('div', { class: 'row' }, btn('Kick', function () { act('kick', name, { reason: reason.value }); }), btn('Ban', function () { act('ban', name, { reason: reason.value }); }, 'danger'),
          btn('Op', function () { act('op', name); }), btn('De-op', function () { act('deop', name); }),
          btn('Whitelist', function () { act('whitelist-add', name); }), btn('Un-whitelist', function () { act('whitelist-remove', name); })),
        field('Reason', reason),
        h('div', { class: 'row' }, ['survival', 'creative', 'adventure', 'spectator'].map(function (g) { return btn(g, function () { act('gamemode', name, { value: g }); }); })),
        h('h4', { text: 'Player size (scale attribute)' }),
        h('div', { class: 'row' }, scale, scaleNum, btn('Set size', function () { act('scale', name, { value: scaleNum.value }); }, 'primary'), btn('Normal (1)', function () { scale.value = scaleNum.value = 1; act('scale', name, { value: 1 }); })),
        h('p', { class: 'muted small', text: '0.0625 is tiny, 1 is normal, up to 16 is giant. The server must be running.' })
      ]);
      if (ess) {
        var amount = h('input', { type: 'number', min: '0', step: '1', placeholder: 'Amount' });
        var duration = h('input', { type: 'text', placeholder: 'e.g. 30m, 2h, 7d' });
        var kit = h('select', null, h('option', { value: '', text: 'Kit...' }), (ess.kits || []).map(function (k) { return h('option', { value: k, text: k }); }));
        var warp = h('select', null, h('option', { value: '', text: 'Warp...' }), (ess.warps || []).map(function (k) { return h('option', { value: k, text: k }); }));
        var nick = h('input', { type: 'text', placeholder: 'Nickname or off' });
        add(body, [h('h4', { text: 'EssentialsX' }),
          h('div', { class: 'row' }, ['heal', 'feed', 'fly', 'god', 'vanish', 'balance', 'seen', 'whois'].map(function (a) { return btn(a, function () { essAct(a, name); }); })),
          h('div', { class: 'row' }, amount, btn('Give money', function () { essAct('eco-give', name, { amount: amount.value }); }), btn('Take', function () { essAct('eco-take', name, { amount: amount.value }); }), btn('Set', function () { essAct('eco-set', name, { amount: amount.value }); })),
          h('div', { class: 'row' }, duration, btn('Mute', function () { essAct('mute', name, { duration: duration.value, reason: reason.value }); }), btn('Temp-ban', function () { essAct('tempban', name, { duration: duration.value, reason: reason.value }); }, 'danger')),
          h('div', { class: 'row' }, kit, btn('Give kit', function () { essAct('kit', name, { kit: kit.value }); }), warp, btn('Warp', function () { essAct('warp', name, { warp: warp.value }); })),
          h('div', { class: 'row' }, nick, btn('Set nickname', function () { essAct('nick', name, { nick: nick.value }); })),
          h('p', { class: 'muted small', text: 'Answers (balance, seen, whois) appear in the Console.' })]);
      }
      dialog('Player: ' + name, body, [{ text: 'Close', value: null }]);
    }

    function list(title, items, removeAction, extra) {
      var rows = items.length ? h('table', null, items.map(function (e) {
        return h('tr', null, h('td', null, h('a', { href: '#', onclick: function (ev) { ev.preventDefault(); if (can('players')) playerMenu(e.name || e.ip); }, text: e.name || e.ip })),
          h('td', { class: 'muted small hide-sm', title: e.uuid || '', text: e.reason || (e.created ? 'since ' + String(e.created).slice(0, 10) : '') }),
          h('td', null, can('players') && removeAction ? h('button', { class: 'btn small', onclick: function () { act(removeAction, e.name || '', { ip: e.ip }); } }, 'Remove') : null));
      })) : h('div', { class: 'muted', text: 'Empty.' });
      return box(title + ' (' + items.length + ')', extra || null, rows);
    }

    function load() {
      return api('GET', '/api/players').then(function (d) {
        data = d;
        clear(online).appendChild(d.online.length ? h('div', { class: 'cards' }, d.online.map(function (p) {
          return h('div', { class: 'card' }, h('img', { src: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#8b5a2b"/><rect y="0" width="8" height="2" fill="#3b2412"/><rect x="1" y="3" width="2" height="1" fill="#fff"/><rect x="5" y="3" width="2" height="1" fill="#fff"/></svg>'), alt: '' }),
            h('div', null, h('div', { class: 't', text: p.name }), h('div', { class: 'd', text: 'online ' + ago(p.since).replace(' ago', '') })),
            h('div', { class: 'actions' }, can('players') ? h('button', { class: 'btn small primary', onclick: function () { playerMenu(p.name); } }, 'Manage') : null));
        })) : h('div', { class: 'row' }, h('span', { class: 'muted', text: d.running ? 'Nobody online.' : 'The server is stopped.' }),
          d.running && can('players') ? h('button', { class: 'btn small', title: 'Asks the server with /list', onclick: function () { act('list', ''); } }, 'Check again') : null));
        if (can('players')) {
          var nameIn = h('input', { type: 'text', placeholder: 'Player name (Java, .Bedrock, anything)' });
          clear(addBox).appendChild(box('Add or find a player', h('div', { class: 'row' }, nameIn,
            h('button', { class: 'btn primary', onclick: function () { if (nameIn.value.trim()) playerMenu(nameIn.value.trim()); } }, 'Open'),
            h('button', { class: 'btn', onclick: function () { act('whitelist-add', nameIn.value.trim()); } }, 'Whitelist'),
            h('label', { class: 'check' }, (function () { var c = h('input', { type: 'checkbox', checked: d.whitelistOn, onchange: function () { act(c.checked ? 'whitelist-on' : 'whitelist-off', ''); } }); return c; })(), 'Whitelist on')),
            ess ? h('div', { class: 'row' }, (function () {
              var msg = h('input', { type: 'text', placeholder: 'Broadcast a message to everyone' });
              return [msg, h('button', { class: 'btn', onclick: function () { essAct('broadcast', '', { message: msg.value }); msg.value = ''; } }, 'Broadcast')];
            })()) : null));
        }
        clear(lists);
        lists.appendChild(list('Whitelist', d.whitelist, 'whitelist-remove'));
        lists.appendChild(list('Operators', d.ops, 'deop'));
        lists.appendChild(list('Banned players', d.banned, 'pardon'));
        lists.appendChild(list('Banned IPs', d.bannedIps, 'pardon-ip'));
        lists.appendChild(list('Seen before', d.known, null));
      });
    }
    liveHooks.players = function () { if (data) load(); };
  };

  // ---- files
  VIEWS.files = function (main) {
    var cwd = decodeURIComponent((location.hash.split('/').slice(2).join('/') || '')) || '/';
    var listEl = h('div', { class: 'table-wrap' });
    var crumbs = h('div', { class: 'crumbs row' });
    var drop = h('div', { class: 'drop', text: can('files.write') ? 'Drop files here to upload, or ' : 'Read-only access.' });
    var fileIn = h('input', { type: 'file', multiple: true, class: 'hidden', onchange: function () { upload(fileIn.files); } });
    if (can('files.write')) drop.appendChild(h('button', { class: 'btn small', onclick: function () { fileIn.click(); } }, 'pick files'));
    main.appendChild(box('Files', crumbs, h('div', { class: 'row' },
      can('files.write') ? h('button', { class: 'btn small', onclick: function () { prompt('New folder', 'Folder name').then(function (n) { if (n) run(api('POST', '/api/files/mkdir', { path: join(cwd, n) })).then(load); }); } }, 'New folder') : null,
      can('files.write') ? h('button', { class: 'btn small', onclick: function () { prompt('New file', 'File name (e.g. notes.txt)').then(function (n) { if (n) run(api('PUT', '/api/files/write', { path: join(cwd, n), text: '' })).then(function () { openEditor(join(cwd, n)); load(); }); }); } }, 'New file') : null,
      h('a', { class: 'btn small', href: '/api/files/zip?path=' + encodeURIComponent(cwd) }, 'Download folder as .zip'),
      can('shares') ? h('button', { class: 'btn small', onclick: function () { makeShare(cwd); } }, 'Share this folder') : null),
      drop, fileIn, listEl));
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { if (can('files.write')) upload(e.dataTransfer.files); });

    function join(a, b) { return (a.replace(/\/$/, '') + '/' + b).replace(/\/+/g, '/'); }
    function go(p) { location.hash = '#/files/' + encodeURIComponent(p); }
    function upload(files) {
      var list = Array.prototype.slice.call(files || []);
      var next = function () {
        var f = list.shift();
        if (!f) { load(); return; }
        toast('Uploading ' + f.name + ' (' + bytes(f.size) + ')...');
        api('PUT', '/api/files/upload?dir=' + encodeURIComponent(cwd) + '&name=' + encodeURIComponent(f.name), undefined, f)
          .catch(function (e) {
            if (e.status === 409) return confirmBox('Replace?', f.name + ' already exists. Replace it?').then(function (ok) {
              if (ok) return api('PUT', '/api/files/upload?overwrite=1&dir=' + encodeURIComponent(cwd) + '&name=' + encodeURIComponent(f.name), undefined, f);
            });
            throw e;
          }).then(function () { toast('Uploaded ' + f.name, 'ok'); next(); }, function (e) { toast(e.message, 'bad'); next(); });
      };
      next();
    }
    function load() {
      run(api('GET', '/api/files?path=' + encodeURIComponent(cwd))).then(function (d) {
        clear(crumbs);
        var parts = d.path.split('/').filter(Boolean);
        crumbs.appendChild(h('a', { onclick: function () { go('/'); }, text: '[server]' }));
        parts.forEach(function (p, i) { crumbs.appendChild(h('span', { text: '\\' })); crumbs.appendChild(h('a', { onclick: function () { go('/' + parts.slice(0, i + 1).join('/')); }, text: p })); });
        var rows = [];
        if (parts.length) rows.push(h('tr', { class: 'clickable', onclick: function () { go('/' + parts.slice(0, -1).join('/')); } }, h('td', { text: '..' }), h('td'), h('td', { class: 'hide-sm' }), h('td')));
        d.entries.forEach(function (e) {
          var p = join(d.path, e.name);
          var actions = h('td', { class: 'row' });
          if (e.type === 'file') actions.appendChild(h('a', { class: 'btn small', href: '/api/files/download?path=' + encodeURIComponent(p), onclick: function (ev) { ev.stopPropagation(); } }, 'Download'));
          if (can('shares')) actions.appendChild(h('button', { class: 'btn small', onclick: function (ev) { ev.stopPropagation(); makeShare(p); } }, 'Share'));
          if (can('files.write')) {
            actions.appendChild(h('button', { class: 'btn small', onclick: function (ev) { ev.stopPropagation(); prompt('Rename or move', 'New path', p).then(function (to) { if (to && to !== p) run(api('POST', '/api/files/rename', { from: p, to: to })).then(load); }); } }, 'Rename'));
            actions.appendChild(h('button', { class: 'btn small danger', onclick: function (ev) { ev.stopPropagation(); confirmBox('Delete?', 'Delete ' + p + (e.type === 'dir' ? ' and everything in it' : '') + '? This can\'t be undone.', true).then(function (ok) { if (ok) run(api('POST', '/api/files/delete', { path: p }), 'Deleted.').then(load); }); } }, 'Delete'));
          }
          rows.push(h('tr', { class: 'clickable', onclick: function () { if (e.type === 'dir') go(p); else openEditor(p); } },
            h('td', null, (e.type === 'dir' ? '\u25A0 ' : '  ') + e.name + (e.type === 'dir' ? '\\' : '')),
            h('td', { class: 'muted', text: e.type === 'dir' ? '<DIR>' : bytes(e.size) }),
            h('td', { class: 'muted hide-sm', text: e.mtime ? new Date(e.mtime).toLocaleString() : '' }), actions));
        });
        clear(listEl).appendChild(h('table', null, h('tr', null, h('th', { text: 'Name' }), h('th', { text: 'Size' }), h('th', { class: 'hide-sm', text: 'Changed' }), h('th')), rows));
      });
    }
    load();
  };

  function openEditor(p) {
    if (/\.(jar|zip|png|jpg|gif|mca|dat|gz|exe|dll|so|db|bin|nbt|mcc|ogg)$/i.test(p)) { location.href = '/api/files/download?path=' + encodeURIComponent(p); return; }
    run(api('GET', '/api/files/read?path=' + encodeURIComponent(p))).then(function (f) {
      var ta = h('textarea', { class: 'code', spellcheck: 'false', readonly: !can('files.write') });
      ta.value = f.text;
      var problems = h('div');
      var mtime = f.mtime;
      ta.addEventListener('keydown', function (e) {
        if (e.key === 'Tab') { e.preventDefault(); var s = ta.selectionStart; ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(ta.selectionEnd); ta.selectionStart = ta.selectionEnd = s + 2; }
        if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(false); }
      });
      function showProblems(list) {
        clear(problems).appendChild(list.length ? h('div', { class: 'note bad' }, h('b', { text: 'YAML problems found:' }),
          h('ul', null, list.map(function (pr) { return h('li', { text: 'Line ' + pr.line + ': ' + pr.message }); }))) : null);
      }
      function save(force) {
        return api('PUT', '/api/files/write', { path: p, text: ta.value, mtime: mtime, force: force }).then(function (r) {
          if (r.problems) { showProblems(r.problems); toast('Not saved: fix the YAML problems, or press "Save anyway".', 'bad'); return; }
          mtime = r.mtime; showProblems([]); toast('Saved ' + p, 'ok');
        }, function (e) { toast(e.message, 'bad'); });
      }
      var buttons = [{ text: 'Close', value: null }];
      if (can('files.write')) {
        if (/\.ya?ml$/i.test(p)) buttons.push({ text: 'Check YAML', value: function () { api('POST', '/api/files/lint', { text: ta.value }).then(function (r) { showProblems(r.problems); if (!r.problems.length) toast('No problems found.', 'ok'); }); reopen(); return 'keep'; } });
        if (/\.ya?ml$/i.test(p)) buttons.push({ text: 'Save anyway', value: function () { save(true); reopen(); return 'keep'; } });
        buttons.push({ text: 'Save (Ctrl+S)', primary: true, value: function () { save(false); reopen(); return 'keep'; } });
      }
      var content = h('div', null, h('div', { class: 'muted small', text: p + (can('files.write') ? '' : ' (read-only)') }), problems, ta);
      function reopen() { setTimeout(function () { dialog(p.split('/').pop(), content, buttons, true); }, 0); }
      dialog(p.split('/').pop(), content, buttons, true);
    });
  }

  function makeShare(p) {
    var hours = h('select', null, [['1', '1 hour'], ['24', '1 day'], ['168', '1 week'], ['720', '30 days'], ['0', 'Never expires']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    hours.value = '24';
    var maxD = h('input', { type: 'number', min: '0', placeholder: 'No limit' });
    dialog('Share ' + p, h('div', null, h('p', { class: 'muted', text: 'Anyone with the link can download this without logging in, until it expires or you delete it.' }),
      field('Expires after', hours), field('Max downloads', maxD)),
      [{ text: 'Cancel', value: null }, { text: 'Make link', primary: true, value: true }]).then(function (ok) {
      if (!ok) return;
      run(api('POST', '/api/shares', { path: p, hours: +hours.value, maxDownloads: +maxD.value || 0 })).then(function (s) {
        var url = location.origin + '/s/' + s.id + '/';
        var inp = h('input', { type: 'text', value: url, readonly: true });
        dialog('Share link ready', h('div', null, inp, h('p', { class: 'muted small', text: 'Copy this link and send it. Manage links on the Share Links page.' })),
          [{ text: 'Copy', primary: true, value: function () { inp.select(); try { navigator.clipboard.writeText(url); } catch (e) { document.execCommand('copy'); } toast('Copied!', 'ok'); return true; } }, { text: 'Close', value: null }]);
      });
    });
  }

  VIEWS.shares = function (main) {
    var out = h('div');
    main.appendChild(box('Share links', h('p', { class: 'muted', text: 'Make new links from the Files page (Share button).' }), out));
    function load() {
      api('GET', '/api/shares').then(function (d) {
        clear(out).appendChild(d.shares.length ? h('table', null, h('tr', null, h('th', { text: 'Path' }), h('th', { text: 'Downloads' }), h('th', { class: 'hide-sm', text: 'Expires' }), h('th')),
          d.shares.map(function (s) {
            return h('tr', null, h('td', null, h('a', { href: '/s/' + s.id + '/', target: '_blank', rel: 'noopener', text: s.path })),
              h('td', { text: s.downloads + (s.maxDownloads ? ' / ' + s.maxDownloads : '') }), h('td', { class: 'hide-sm', text: s.expires ? when(s.expires) : 'never' }),
              h('td', null, h('button', { class: 'btn small danger', onclick: function () { run(api('DELETE', '/api/shares/' + encodeURIComponent(s.id)), 'Link deleted.').then(load); } }, 'Delete')));
          })) : h('div', { class: 'muted', text: 'No active share links.' }));
      });
    }
    load();
  };

  // ---- plugins, mods and datapacks
  VIEWS.plugins = function (main) {
    var installed = h('div');
    var packs = h('div');
    var results = h('div');
    var source = store('pluginSource') || 'modrinth';
    var type = 'plugin';
    var kind = 'plugin';
    var srcTabs = h('div', { class: 'tabs', role: 'tablist' });
    var typeTabs = h('div', { class: 'tabs', role: 'tablist' });
    var q = h('input', { type: 'search', placeholder: 'Search...' });
    var sort = h('select', null, [['relevance', 'Best match'], ['downloads', 'Most downloads'], ['updated', 'Recently updated'], ['newest', 'Newest']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    var anyVer = check('Show all Minecraft versions', false);
    var offset = 0;
    var more = h('button', { class: 'btn', onclick: function () { offset += 20; search(true); } }, 'More results');
    main.appendChild(box('Find and install', h('div', { class: 'row' }, h('b', { text: 'Get from:' }), srcTabs, h('span', { class: 'spacer' }), typeTabs),
      h('div', { class: 'row' }, q, sort, h('button', { class: 'btn primary', onclick: function () { offset = 0; search(false); } }, 'Search'), anyVer.el), results, more));
    main.appendChild(h('div', { class: 'grid' }, installed, packs));
    q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { offset = 0; search(false); } });

    function drawTabs() {
      clear(srcTabs);
      [['modrinth', 'Modrinth'], ['spigot', 'SpigotMC']].forEach(function (s) {
        if (s[0] === 'spigot' && type !== 'plugin') return;
        srcTabs.appendChild(h('button', { class: source === s[0] ? 'on' : '', role: 'tab', onclick: function () { source = s[0]; store('pluginSource', source); drawTabs(); offset = 0; search(false); } }, s[1]));
      });
      clear(typeTabs);
      [[kind, kind === 'mod' ? 'Mods (Fabric)' : 'Plugins'], ['datapack', 'Datapacks']].forEach(function (t) {
        typeTabs.appendChild(h('button', { class: type === t[0] ? 'on' : '', role: 'tab', onclick: function () { type = t[0]; if (type !== 'plugin') source = 'modrinth'; drawTabs(); offset = 0; search(false); } }, t[1]));
      });
    }
    function search(append) {
      var url = '/api/plugins/search?source=' + source + '&type=' + type + '&q=' + encodeURIComponent(q.value) + '&sort=' + sort.value + '&offset=' + offset + (anyVer.input.checked ? '&anyVersion=1' : '');
      if (!append) clear(results).appendChild(h('div', { class: 'muted blink', text: 'Searching ' + (source === 'spigot' ? 'SpigotMC' : 'Modrinth') + '...' }));
      run(api('GET', url)).then(function (r) {
        if (!append) clear(results);
        var cards = append && results.querySelector('.cards') ? results.querySelector('.cards') : h('div', { class: 'cards' });
        if (!append) results.appendChild(h('p', { class: 'muted small', text: (r.minecraft ? 'Showing ' + type + 's for Minecraft ' + r.minecraft + '. ' : '') + (r.total !== undefined ? r.total + ' found.' : '') }));
        r.hits.forEach(function (x) {
          cards.appendChild(h('div', { class: 'card' }, x.icon ? h('img', { src: x.icon, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('img', { src: '/server-icon.png', alt: '' }),
            h('div', null, h('div', { class: 't', text: x.title }), h('div', { class: 'd', text: x.description || '' }),
              h('div', { class: 'small muted' }, (x.author ? 'by ' + x.author + ' \u00b7 ' : '') + (x.downloads || 0).toLocaleString() + ' downloads' + (x.rating ? ' \u00b7 \u2605' + x.rating : '')),
              (x.categories || []).slice(0, 4).map(function (c) { return h('span', { class: 'tag', text: c }); }),
              x.premium ? h('span', { class: 'tag', text: 'paid' }) : null, x.external ? h('span', { class: 'tag', text: 'external download' }) : null),
            h('div', { class: 'actions' },
              h('button', { class: 'btn small primary', disabled: x.premium, onclick: function (e) {
                var b = e.target; b.disabled = true; b.textContent = 'Installing...';
                run(api('POST', '/api/plugins/install', { source: source, id: x.id, type: type, anyVersion: anyVer.input.checked })).then(function (res) {
                  toast('Installed ' + res.file + (res.needsRestart ? '. Restart the server to load it.' : '. Run /reload to load it.'), 'ok'); b.textContent = 'Installed'; loadInstalled();
                }, function () { b.disabled = false; b.textContent = 'Install'; });
              } }, 'Install'),
              h('a', { class: 'btn small', href: x.url, target: '_blank', rel: 'noopener noreferrer' }, 'Page'))));
        });
        if (!append) results.appendChild(cards);
        more.classList.toggle('hidden', r.hits.length < 20);
      }, function () { clear(results); });
    }
    function loadInstalled() {
      api('GET', '/api/plugins').then(function (d) {
        kind = d.installed.kind;
        if (type !== 'datapack') type = kind;
        drawTabs();
        function checkBtn(target) {
          var btn = h('button', { class: 'btn small', onclick: function () {
            btn.textContent = 'Checking...'; btn.disabled = true;
            run(api('GET', '/api/plugins/updates?target=' + target)).then(function (u) {
              btn.textContent = 'Check for updates'; btn.disabled = false;
              showUpdates(u, target);
            }, function () { btn.textContent = 'Check for updates'; btn.disabled = false; });
          } }, 'Check for updates');
          return btn;
        }
        function showUpdates(u, target) {
          var LABEL = { update: ['Update available', 'warn'], maybe: ['Newer version may exist', 'warn'], current: ['Up to date', 'ok'],
            unknown: ['Can\'t check', 'muted'], local: ['Made here (no online source)', 'muted'] };
          var SRC = { modrinth: 'Modrinth', spigot: 'SpigotMC', 'spigot-name': 'SpigotMC (by name)', unknown: '-' };
          var order = { update: 0, maybe: 1, current: 2, unknown: 3, local: 4 };
          var items = u.items.slice().sort(function (a, b) { return order[a.status] - order[b.status] || a.name.localeCompare(b.name); });
          var counts = {};
          items.forEach(function (x) { counts[x.status] = (counts[x.status] || 0) + 1; });
          var summary = (counts.update || 0) + ' update' + (counts.update === 1 ? '' : 's') + ' ready' + (counts.maybe ? ', ' + counts.maybe + ' to look at' : '') +
            ', ' + (counts.current || 0) + ' up to date' + ((counts.unknown || 0) + (counts.local || 0) ? ', ' + ((counts.unknown || 0) + (counts.local || 0)) + ' can\'t be checked' : '') + '.';
          dialog(target === 'datapacks' ? 'Datapack updates' : (kind === 'mod' ? 'Mod updates' : 'Plugin updates'), h('div', null,
            h('p', { class: 'muted', text: summary }),
            h('div', { class: 'table-wrap' }, h('table', null, h('tr', null, h('th', { text: 'Name' }), h('th', { text: 'You have' }), h('th', { text: 'Latest' }), h('th', { class: 'hide-sm', text: 'From' }), h('th', { text: 'Status' }), h('th')),
              items.map(function (x) {
                var l = LABEL[x.status] || LABEL.unknown;
                return h('tr', null, h('td', null, h('b', { text: x.name }), h('div', { class: 'muted small', text: x.file }), x.note ? h('div', { class: 'muted small', text: x.note }) : null),
                  h('td', { text: x.current || '-' }), h('td', { text: x.latest || '-' }), h('td', { class: 'hide-sm', text: SRC[x.source] || x.source }),
                  h('td', { class: l[1], text: l[0] }),
                  h('td', null, h('div', { class: 'row' }, x.canUpdate ? h('button', { class: 'btn small primary', onclick: function (e) {
                      var b = e.target; b.disabled = true; b.textContent = 'Updating...';
                      run(api('POST', '/api/plugins/update', { file: x.file, type: target === 'datapacks' ? 'datapack' : kind }), 'Updated ' + x.name + (target === 'datapacks' ? '. Run /reload to load it.' : '. Restart to load it.')).then(function () { b.textContent = 'Updated'; loadInstalled(); }, function () { b.disabled = false; b.textContent = 'Update'; });
                    } }, 'Update') : null,
                    x.url ? h('a', { class: 'btn small', href: x.url, target: '_blank', rel: 'noopener noreferrer' }, 'Page') : null)));
              }))),
            h('p', { class: 'muted small', text: 'Modrinth files are matched exactly by their file hash. Plugins installed from SpigotMC by the panel are tracked by their SpigotMC page. Others are looked up on SpigotMC by name, so check the page before updating those. Old files are kept in the panel\'s backup folder.' })), null, true);
        }
        clear(installed).appendChild(box('Installed ' + (kind === 'mod' ? 'mods' : 'plugins') + ' (' + d.installed.items.length + ')',
          h('div', { class: 'row' }, checkBtn('plugins'), h('span', { class: 'muted small', text: 'Folder: ' + d.installed.folder })),
          h('table', null, d.installed.items.map(function (p) {
            return h('tr', null, h('td', null, h('b', { class: p.enabled ? '' : 'muted', text: p.name }), ' ', h('span', { class: 'muted small', text: p.version || '' }),
              h('div', { class: 'muted small', text: (p.description || '').slice(0, 140) }), p.enabled ? null : h('span', { class: 'tag', text: 'off' })),
              h('td', { class: 'row' },
                h('button', { class: 'btn small', onclick: function () { run(api('POST', '/api/plugins/toggle', { file: p.file, enable: !p.enabled }), (p.enabled ? 'Turned off' : 'Turned on') + '. Restart to apply.').then(loadInstalled); } }, p.enabled ? 'Turn off' : 'Turn on'),
                h('button', { class: 'btn small danger', onclick: function () { confirmBox('Remove ' + p.name + '?', 'The jar is moved to the panel\'s backup folder, so you can restore it.', true).then(function (ok) { if (ok) run(api('POST', '/api/plugins/remove', { file: p.file }), 'Removed.').then(loadInstalled); }); } }, 'Remove')));
          }))));
        clear(packs).appendChild(box('Datapacks (' + d.datapacks.items.length + ')',
          h('div', { class: 'row' }, h('button', { class: 'btn small primary', onclick: newDatapack }, 'New datapack'), checkBtn('datapacks'), h('span', { class: 'muted small', text: 'Folder: ' + d.datapacks.folder })),
          h('table', null, d.datapacks.items.map(function (p) {
            return h('tr', null, h('td', null, h('b', { text: p.file }), h('div', { class: 'muted small', text: p.description }), p.note ? h('div', { class: 'note small', text: p.note }) : null),
              h('td', null, h('button', { class: 'btn small', onclick: function () { location.hash = '#/files/' + encodeURIComponent('/' + d.datapacks.folder.split('\\').join('/') + '/' + p.file); } }, 'Open'),
                h('button', { class: 'btn small danger', onclick: function () { confirmBox('Remove ' + p.file + '?', 'It\'s moved to the panel\'s backup folder.', true).then(function (ok) { if (ok) run(api('POST', '/api/plugins/remove', { file: p.file, type: 'datapack' }), 'Removed.').then(loadInstalled); }); } }, 'Remove')));
          })), h('p', { class: 'muted small', text: 'After adding or changing a datapack, run /reload in the console.' })));
      });
    }
    function newDatapack() {
      var name = h('input', { type: 'text', placeholder: 'My Datapack' });
      var ns = h('input', { type: 'text', placeholder: 'my_pack (lowercase)' });
      var desc = h('input', { type: 'text', placeholder: 'What it does' });
      dialog('New datapack', h('div', null, field('Name', name), field('Namespace', ns, 'Used in data/<namespace>/ and in /function <namespace>:load'), field('Description', desc),
        h('p', { class: 'muted small', text: 'Makes pack.mcmeta (format read from your server jar), function/ with load and tick, advancement/, recipe/, loot_table/ and the minecraft load/tick tags.' })),
        [{ text: 'Cancel', value: null }, { text: 'Create', primary: true, value: true }]).then(function (ok) {
        if (ok) run(api('POST', '/api/datapacks/create', { name: name.value || ns.value, namespace: ns.value, description: desc.value })).then(function (r) {
          toast('Made ' + r.folder + ' (format ' + r.format.join('.') + '). ' + r.tip, 'ok'); loadInstalled();
        });
      });
    }
    loadInstalled();
    setTimeout(function () { search(false); }, 50);
  };

  // ---- server software
  VIEWS.software = function (main) {
    var cur = h('div');
    var paperBox = h('div');
    var fabricBox = h('div');
    main.appendChild(box('Current server', cur));
    main.appendChild(h('div', { class: 'grid' }, box('Paper (plugins)', paperBox), box('Fabric (mods)', fabricBox)));
    api('GET', '/api/software').then(function (s) {
      clear(cur).appendChild(h('div', null, h('div', { class: 'big', text: s.exists ? (s.type + ' ' + (s.minecraft || '')).toUpperCase() : 'NO SERVER JAR' }),
        h('div', { class: 'muted', text: 'File: ' + (s.jar || '-') + (s.size ? ' (' + bytes(s.size) + ')' : '') }),
        s.javaVersion ? h('div', { class: 'muted', text: 'Needs Java ' + s.javaVersion + ' or newer.' }) : null,
        s.dataFormat ? h('div', { class: 'muted', text: 'Datapack format: ' + s.dataFormat.join('.') }) : null,
        h('p', { class: 'note', text: 'Installing replaces this jar (the old one is backed up in .edx-terminal/jar-backups). Stop the server first.' })));
    });
    var ver = h('select');
    var builds = h('div', { class: 'table-wrap' });
    paperBox.appendChild(h('div', { class: 'row' }, ver, h('button', { class: 'btn', onclick: loadBuilds }, 'Show builds')));
    paperBox.appendChild(builds);
    run(api('GET', '/api/software/paper')).then(function (r) {
      r.versions.forEach(function (v) { ver.appendChild(h('option', { value: v, text: v })); });
      loadBuilds();
    });
    function loadBuilds() {
      clear(builds).appendChild(h('div', { class: 'muted blink', text: 'Loading builds...' }));
      run(api('GET', '/api/software/paper?version=' + encodeURIComponent(ver.value))).then(function (r) {
        clear(builds).appendChild(h('table', null, h('tr', null, h('th', { text: 'Build' }), h('th', { text: 'Channel' }), h('th', { class: 'hide-sm', text: 'Changes' }), h('th')),
          r.builds.map(function (b) {
            return h('tr', null, h('td', { text: '#' + b.id }), h('td', { class: b.channel === 'STABLE' ? 'ok' : 'warn', text: b.channel }),
              h('td', { class: 'hide-sm muted small', text: (b.changes || []).join(' \u00b7 ').slice(0, 160) }),
              h('td', null, h('button', { class: 'btn small primary', onclick: function () { install({ type: 'paper', version: ver.value, build: b.id }); } }, 'Install')));
          })));
      });
    }
    var fver = h('select');
    fabricBox.appendChild(h('p', { class: 'muted small', text: 'Fabric servers use mods from Modrinth (the Plugins page switches to mods).' }));
    fabricBox.appendChild(h('div', { class: 'row' }, fver, h('button', { class: 'btn primary', onclick: function () { install({ type: 'fabric', version: fver.value }); } }, 'Install Fabric')));
    api('GET', '/api/software/fabric').then(function (r) {
      r.games.slice(0, 60).forEach(function (v) { fver.appendChild(h('option', { value: v, text: v })); });
      fabricBox.appendChild(h('div', { class: 'muted small', text: 'Loader ' + r.loader + ' \u00b7 installer ' + r.installer }));
    }, function (e) { fabricBox.appendChild(h('div', { class: 'note bad', text: e.message })); });
    function install(b) {
      confirmBox('Install ' + b.type + ' ' + b.version + '?', 'This replaces the server jar. The old one is backed up. Make sure the server is stopped.', false).then(function (ok) {
        if (!ok) return;
        toast('Downloading and checking...');
        run(api('POST', '/api/software/install', b)).then(function (r) { toast('Installed ' + r.installed + '. Start the server when ready.', 'ok'); VIEWS.software(clear($('#main'))); });
      });
    }
  };

  // ---- backups
  VIEWS.backups = function (main) {
    var out = h('div');
    main.appendChild(box('Backups', h('p', { class: 'muted', text: 'Backups are .zip files in the server\'s backups folder. While the server runs, saving is paused during the copy so the world is consistent.' }),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: function () { make('world'); } }, 'Back up the world'),
        h('button', { class: 'btn', onclick: function () { make('full'); } }, 'Back up everything')), out));
    function make(what) {
      toast('Backing up... this can take a while for big worlds.');
      run(api('POST', '/api/backups', { what: what })).then(function (r) { toast('Saved ' + r.file, 'ok'); load(); });
    }
    var autoOut = h('div');
    main.appendChild(box('Automatic backups', autoOut));
    function drawAuto(info) {
      var a = info.settings;
      var on = check('Make automatic backups', a.enabled);
      var every = h('select', { 'aria-label': 'How often' });
      info.presets.forEach(function (p) { every.appendChild(h('option', { value: String(p), text: 'Every ' + p + ' hours' })); });
      every.appendChild(h('option', { value: 'custom', text: 'Custom...' }));
      var custom = h('input', { type: 'number', min: 1, max: 168, step: 1, value: a.hours, 'aria-label': 'Hours between backups' });
      var isPreset = info.presets.indexOf(a.hours) >= 0;
      every.value = isPreset ? String(a.hours) : 'custom';
      var customRow = h('label', { class: 'field' + (isPreset ? ' hidden' : '') }, h('span', { text: 'Hours between backups (1-168)' }), custom);
      every.onchange = function () { customRow.classList.toggle('hidden', every.value !== 'custom'); if (every.value !== 'custom') custom.value = every.value; };
      var what = h('select', { 'aria-label': 'What to back up' }, h('option', { value: 'world', text: 'The world (world, nether, end)' }), h('option', { value: 'full', text: 'Everything (whole server folder)' }));
      what.value = a.what;
      var keep = h('input', { type: 'number', min: 1, max: 200, step: 1, value: a.keep });
      var used = check('Skip when nobody started the server since the last backup', a.onlyWhenUsed);
      var save = h('button', { class: 'btn primary', onclick: function () {
        var hours = every.value === 'custom' ? +custom.value : +every.value;
        run(api('PUT', '/api/backups/auto', { enabled: on.input.checked, hours: hours, what: what.value, keep: +keep.value, onlyWhenUsed: used.input.checked }), 'Saved.').then(drawAuto);
      } }, 'Save');
      if (!can('backups')) save.disabled = true;
      clear(autoOut).appendChild(h('div', null,
        h('p', { class: 'muted', text: 'Automatic backups are named backup-auto-... and kept separately, so they never push out backups you made by hand.' }),
        on.el, field('How often', every), customRow, field('What to back up', what), field('Keep this many automatic backups', keep), used.el,
        h('p', { class: 'small' }, info.settings.enabled && info.next ? 'Next automatic backup: ' + when(info.next) : 'Automatic backups are off.',
          info.last ? ' \u00b7 Last one: ' + when(info.last) : ''),
        info.lastError ? h('p', { class: 'note bad', text: 'The last automatic backup failed: ' + info.lastError }) : null,
        h('div', { class: 'row end' }, save)));
    }
    function load() {
      api('GET', '/api/backups').then(function (d) {
        if (d.auto) drawAuto(d.auto);
        clear(out).appendChild(d.items.length ? h('table', null, h('tr', null, h('th', { text: 'File' }), h('th', { text: 'Size' }), h('th', { class: 'hide-sm', text: 'Made' }), h('th')),
          d.items.map(function (b) {
            return h('tr', null, h('td', null, b.file, b.auto ? h('span', { class: 'tag', text: 'auto' }) : null), h('td', { text: bytes(b.size) }), h('td', { class: 'hide-sm', text: when(b.created) }),
              h('td', { class: 'row' }, h('a', { class: 'btn small', href: '/api/files/download?path=' + encodeURIComponent('/' + d.folder + '/' + b.file) }, 'Download'),
                h('button', { class: 'btn small danger', onclick: function () { confirmBox('Delete backup?', b.file, true).then(function (ok) { if (ok) run(api('DELETE', '/api/backups/' + encodeURIComponent(b.file)), 'Deleted.').then(load); }); } }, 'Delete')));
          })) : h('div', { class: 'muted', text: d.busy ? 'A backup is running...' : 'No backups yet.' }));
      });
    }
    load();
  };

  // ---- schedules
  VIEWS.schedules = function (main) {
    var tasks = [];
    var out = h('div');
    var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    main.appendChild(box('Scheduled tasks', h('p', { class: 'muted', text: 'Times use this PC\'s clock. Restarts and stops can warn players in chat first.' }),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: function () { edit(null); } }, 'Add a task')), out));
    function save() { return run(api('PUT', '/api/schedules', { tasks: tasks }), 'Saved.').then(function (r) { tasks = r.tasks; draw(); }); }
    function draw() {
      clear(out).appendChild(tasks.length ? h('table', null, h('tr', null, h('th', { text: 'Task' }), h('th', { text: 'When' }), h('th', { class: 'hide-sm', text: 'Last run' }), h('th')),
        tasks.map(function (t, i) {
          return h('tr', null, h('td', null, h('b', { class: t.enabled ? '' : 'muted', text: t.name }), h('div', { class: 'muted small', text: t.action + (t.action === 'command' ? ': ' + t.command : '') })),
            h('td', { text: t.mode === 'interval' ? 'every ' + t.every + ' min' : t.time + ' on ' + (t.days.length === 7 ? 'every day' : t.days.map(function (d) { return DAYS[d]; }).join(' ')) }),
            h('td', { class: 'hide-sm muted', text: t.lastRun ? when(t.lastRun) : 'never' }),
            h('td', { class: 'row' }, h('button', { class: 'btn small', onclick: function () { edit(i); } }, 'Edit'),
              h('button', { class: 'btn small danger', onclick: function () { tasks.splice(i, 1); save(); } }, 'Delete')));
        })) : h('div', { class: 'muted', text: 'No tasks yet. Tip: a daily 04:00 restart with a 5 minute warning keeps servers smooth.' }));
    }
    function edit(i) {
      var t = i === null ? { name: 'Daily restart', action: 'restart', mode: 'daily', time: '04:00', days: [0, 1, 2, 3, 4, 5, 6], every: 60, warnMinutes: 5, enabled: true, command: '', backupWhat: 'world' } : JSON.parse(JSON.stringify(tasks[i]));
      var name = h('input', { type: 'text', value: t.name });
      var action = h('select', null, [['restart', 'Restart'], ['stop', 'Stop'], ['start', 'Start'], ['backup', 'Backup'], ['command', 'Run a command']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
      action.value = t.action;
      var cmd = h('input', { type: 'text', value: t.command, placeholder: 'e.g. say Hello! or save-all' });
      var mode = h('select', null, h('option', { value: 'daily', text: 'At a time' }), h('option', { value: 'interval', text: 'Every N minutes' }));
      mode.value = t.mode;
      var time = h('input', { type: 'time', value: t.time });
      var every = h('input', { type: 'number', min: '5', value: t.every });
      var warn = h('input', { type: 'number', min: '0', max: '30', value: t.warnMinutes });
      var en = check('Enabled', t.enabled);
      var days = DAYS.map(function (d, n) { return check(d, t.days.indexOf(n) >= 0); });
      dialog(i === null ? 'New task' : 'Edit task', h('div', null, field('Name', name), field('Action', action), field('Command (for "Run a command")', cmd), field('When', mode),
        h('div', { class: 'row' }, field('Time', time), field('Every (minutes)', every), field('Warn players (minutes before)', warn)),
        h('div', { class: 'row' }, days.map(function (d) { return d.el; })), en.el),
        [{ text: 'Cancel', value: null }, { text: 'Save', primary: true, value: true }]).then(function (ok) {
        if (!ok) return;
        var nt = { id: t.id, name: name.value, action: action.value, command: cmd.value, mode: mode.value, time: time.value, every: +every.value,
          warnMinutes: +warn.value, enabled: en.input.checked, backupWhat: 'world', lastRun: t.lastRun,
          days: days.map(function (d, n) { return d.input.checked ? n : -1; }).filter(function (n) { return n >= 0; }) };
        if (i === null) tasks.push(nt); else tasks[i] = nt;
        save();
      });
    }
    api('GET', '/api/schedules').then(function (r) { tasks = r.tasks; draw(); });
  };

  // ---- settings
  VIEWS.settings = function (main) {
    var tabs = h('div', { class: 'tabs' });
    var body = h('div');
    var current = 'server';
    main.appendChild(box('Settings', tabs, body));
    var data = null;
    function draw() {
      clear(tabs);
      [['server', 'Server start'], ['properties', 'server.properties'], ['panel', 'Panel & HTTPS'], ['ftp', 'FTP'], ['other', 'Backups & sharing'], ['updates', 'Panel updates']].forEach(function (t) {
        tabs.appendChild(h('button', { class: current === t[0] ? 'on' : '', onclick: function () { current = t[0]; draw(); } }, t[1]));
      });
      clear(body);
      ({ server: server, properties: properties, panel: panel, ftp: ftp, other: other, updates: updates })[current]();
    }
    function updates() {
      var out = h('div', null, h('p', { class: 'muted blink', text: 'Loading...' }));
      body.appendChild(out);
      function show(u) {
        var channel = h('select', { 'aria-label': 'Update channel' },
          h('option', { value: 'release', text: 'Releases (recommended): tested versions' }),
          h('option', { value: 'main', text: 'Every change (main branch): newest features first' }),
          h('option', { value: 'off', text: 'Off: never check' }));
        channel.value = u.settings.channel;
        var auto = check('Install updates automatically (waits until the Minecraft server has been stopped for 2 minutes)', u.settings.auto);
        var hours = h('input', { type: 'number', min: 1, max: 168, value: u.settings.checkHours });
        var l = u.last;
        var status;
        if (u.fromGit) status = h('p', { class: 'note', text: 'This copy runs from a git checkout, so it updates with "git pull", not from here.' });
        else if (u.managedBy) status = h('p', { class: 'note', text: 'This copy was installed by ' + u.managedBy + ', which keeps it up to date, so it doesn\'t update itself from here.' });
        else if (!l) status = h('p', { class: 'muted', text: 'Not checked yet.' });
        else if (l.channel === 'off') status = h('p', { class: 'muted', text: 'Updates are off.' });
        else if (l.available) status = h('div', { class: 'note' },
          h('b', { text: 'Update available: ' + (l.version ? 'version ' + l.version : 'commit ' + String(l.commit).slice(0, 7)) }),
          l.date ? h('span', { class: 'muted', text: ' (' + when(Date.parse(l.date)) + ')' }) : null,
          l.notes ? h('pre', { class: 'small', text: l.notes.slice(0, 1200) }) : null,
          l.url ? h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', text: 'See it on GitHub' }) : null);
        else status = h('p', { class: 'ok', text: 'You have the newest ' + (l.channel === 'main' ? 'change on main' : 'release') + '. Checked ' + when(l.checkedAt) + '.' });
        var applyBtn = h('button', { class: 'btn primary', disabled: !(l && l.available) || u.fromGit || !!u.managedBy, onclick: function () {
          if (u.serverRunning) return toast('Stop the Minecraft server first: the panel restarts to update.', 'bad');
          confirmBox('Update the panel now?', 'The panel downloads the new version, checks it starts, swaps it in and restarts. This page reconnects by itself.', false).then(function (ok) {
            if (!ok) return;
            applyBtn.disabled = true; applyBtn.textContent = 'Updating...';
            run(api('POST', '/api/updates/apply', {})).then(function (r) {
              toast('Updated to ' + r.version + '. Restarting...', 'ok');
              waitForRestart();
            }, function () { applyBtn.disabled = false; applyBtn.textContent = 'Update now'; });
          });
        } }, 'Update now');
        clear(out).appendChild(h('div', null,
          h('p', null, 'This panel: ', h('b', { text: 'version ' + u.version }), u.commit ? h('span', { class: 'muted', text: ' (commit ' + u.commit.slice(0, 7) + ')' }) : null),
          status,
          h('div', { class: 'row' }, h('button', { class: 'btn', onclick: function () { run(api('POST', '/api/updates/check', {})).then(show); } }, 'Check now'), applyBtn),
          h('h3', { text: 'Settings' }),
          field('Where updates come from', channel), auto.el, field('Check every (hours)', hours),
          h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: function () {
            run(api('PUT', '/api/updates', { channel: channel.value, auto: auto.input.checked, checkHours: +hours.value }), 'Saved.').then(show);
          } }, 'Save')),
          h('p', { class: 'muted small', text: 'Updates come from github.com/Edx-X11/EDX-Screen-Terminal-Plus. Releases are checked against their SHA-256 checksums. Only the panel\'s own files are replaced: your server, settings and the bundled Node.js stay as they are. The new version has to start before the old one is replaced.' })));
      }
      api('GET', '/api/updates').then(show, function (e) { clear(out).appendChild(h('p', { class: 'note bad', text: e.message })); });
    }
    function waitForRestart() {
      var tries = 0;
      var t = setInterval(function () {
        tries++;
        // Reload once the new panel answers (a different version, or the same version on a new commit)
        fetch('/api/state', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (st) {
          if (st && (st.version !== S.state.version || st.build !== S.state.build)) { clearInterval(t); location.reload(); }
        }, function () {});
        if (tries > 90) clearInterval(t);
      }, 2000);
    }
    function saveSection(section, values, extra) {
      var b = Object.assign({ settings: {} }, extra || {});
      b.settings[section] = values;
      return run(api('PUT', '/api/settings', b), 'Saved.').then(function (r) { if (r.note) toast(r.note); return load(); });
    }
    function server() {
      var s = data.settings.server;
      var jar = h('select', null, data.jars.map(function (j) { return h('option', { value: j, text: j }); }));
      jar.value = s.jar;
      var java = h('input', { type: 'text', value: s.java });
      var min = h('input', { type: 'text', value: s.memoryMin });
      var max = h('input', { type: 'text', value: s.memoryMax });
      var jvm = h('textarea', { class: 'code' }); jvm.value = (s.jvmArgs || []).join('\n'); jvm.style.minHeight = '140px';
      var args = h('input', { type: 'text', value: (s.serverArgs || []).join(' ') });
      var auto = check('Start the server when the panel starts', s.autoStart);
      var restart = check('Restart automatically after a crash (up to 3 times in 10 minutes)', s.autoRestart);
      var timeout = h('input', { type: 'number', min: '5', value: s.stopTimeoutSeconds });
      var eula = check('I accept the Minecraft EULA (aka.ms/MinecraftEULA)', data.eula);
      add(body, [field('Server jar', jar), field('Java command or full path', java, 'Paper 26.x needs Java 25. Example: C:\\Program Files\\Java\\jdk-25\\bin\\java.exe'),
        h('div', { class: 'row' }, field('Start memory (-Xms)', min), field('Max memory (-Xmx)', max)),
        field('JVM flags (one per line)', jvm), field('Server arguments', args), field('Seconds to wait for a clean stop', timeout),
        auto.el, restart.el, eula.el,
        h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: function () {
          saveSection('server', { jar: jar.value, java: java.value, memoryMin: min.value, memoryMax: max.value,
            jvmArgs: jvm.value.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean),
            serverArgs: args.value.split(/\s+/).filter(Boolean), autoStart: auto.input.checked, autoRestart: restart.input.checked,
            stopTimeoutSeconds: +timeout.value }, { eula: eula.input.checked });
        } }, 'Save'))]);
    }
    function properties() {
      api('GET', '/api/properties').then(function (r) {
        var inputs = {};
        var groups = {};
        r.properties.forEach(function (p) { (groups[p.group] = groups[p.group] || []).push(p); });
        Object.keys(groups).sort(function (a, b) { return a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b); }).forEach(function (g) {
          var sec = h('fieldset', null, h('legend', { text: g }));
          groups[g].forEach(function (p) {
            var inp;
            if (p.type === 'bool') { inp = h('select', null, h('option', { value: 'true', text: 'true' }), h('option', { value: 'false', text: 'false' })); inp.value = p.value; }
            else if (p.type === 'select') { inp = h('select', null, p.options.map(function (o) { return h('option', { value: o, text: o }); })); inp.value = p.value; }
            else inp = h('input', { type: p.secret ? 'password' : p.type === 'number' ? 'number' : 'text', value: p.value });
            inputs[p.key] = { el: inp, orig: p.value };
            sec.appendChild(field(p.label + (p.label !== p.key ? ' (' + p.key + ')' : ''), inp));
          });
          body.appendChild(sec);
        });
        body.appendChild(h('div', { class: 'row end' }, r.running ? h('span', { class: 'warn', text: 'Restart the server to apply changes.' }) : null,
          h('button', { class: 'btn primary', onclick: function () {
            var changes = {};
            Object.keys(inputs).forEach(function (k) { if (inputs[k].el.value !== inputs[k].orig) changes[k] = inputs[k].el.value; });
            if (!Object.keys(changes).length) return toast('Nothing changed.');
            run(api('PUT', '/api/properties', { changes: changes }), 'Saved server.properties.').then(draw);
          } }, 'Save')));
      });
    }
    function panel() {
      var p = data.settings.panel;
      var port = h('input', { type: 'number', value: p.port });
      var host = h('input', { type: 'text', value: p.host });
      var httpsC = check('Use HTTPS (needed for internet access)', p.https);
      var pub = h('input', { type: 'text', value: p.publicHost, placeholder: 'e.g. play.example.com or your public IP' });
      var cert = h('input', { type: 'text', value: p.tlsCert, placeholder: 'path to fullchain.pem (optional)' });
      var key = h('input', { type: 'text', value: p.tlsKey, placeholder: 'path to privkey.pem (optional)' });
      var open = check('Open the browser when the panel starts', p.openBrowser);
      add(body, [h('div', { class: 'row' }, field('Port', port), field('Listen on (0.0.0.0 = all networks, 127.0.0.1 = this PC only)', host)), httpsC.el,
        field('Public address (added to the certificate)', pub), field('Your own certificate', cert), field('Its private key', key), open.el,
        data.tlsFingerprint ? h('p', { class: 'muted small', text: 'Current certificate SHA-256: ' + data.tlsFingerprint + (data.selfSigned ? ' (self-made)' : '') }) : null,
        h('p', { class: 'note', text: 'Changes here apply after restarting the panel.' }),
        h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: function () {
          saveSection('panel', { port: +port.value, host: host.value, https: httpsC.input.checked, publicHost: pub.value, tlsCert: cert.value, tlsKey: key.value, openBrowser: open.input.checked });
        } }, 'Save'))]);
    }
    function ftp() {
      var f = data.settings.ftp;
      var en = check('Run the FTP server', f.enabled);
      var port = h('input', { type: 'number', value: f.port });
      var pmin = h('input', { type: 'number', value: f.passivePortMin });
      var pmax = h('input', { type: 'number', value: f.passivePortMax });
      var paddr = h('input', { type: 'text', value: f.passiveAddress, placeholder: 'Your public IP, only for access from the internet' });
      var tlsReq = check('Require FTPS (encrypted). Strongly recommended.', f.requireTls);
      add(body, [en.el, h('div', { class: 'row' }, field('Port', port), field('Passive ports from', pmin), field('to', pmax)), field('Passive address', paddr), tlsReq.el,
        h('p', { class: 'muted small', text: 'Log in with a panel account that has FTP turned on (Users page). In FileZilla choose "Require explicit FTP over TLS".' }),
        h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: function () {
          saveSection('ftp', { enabled: en.input.checked, port: +port.value, passivePortMin: +pmin.value, passivePortMax: +pmax.value, passiveAddress: paddr.value, requireTls: tlsReq.input.checked });
        } }, 'Save'))]);
    }
    function other() {
      var b = data.settings.backups;
      var keep = h('input', { type: 'number', min: '1', value: b.keep });
      var folder = h('input', { type: 'text', value: b.folder });
      var sh = data.settings.share;
      var shOn = check('Allow share links', sh.enabled);
      var hours = h('input', { type: 'number', min: '0', value: sh.defaultHours });
      var src = h('select', null, h('option', { value: 'modrinth', text: 'Modrinth' }), h('option', { value: 'spigot', text: 'SpigotMC' }));
      src.value = data.settings.plugins.defaultSource;
      add(body, [h('h4', { text: 'Backups' }), field('Backups folder', folder), field('Keep this many', keep),
        h('h4', { text: 'Share links' }), shOn.el, field('Default hours before links expire', hours),
        h('h4', { text: 'Plugins' }), field('Default plugin source', src),
        h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: function () {
          run(api('PUT', '/api/settings', { settings: { backups: { keep: +keep.value, folder: folder.value }, share: { enabled: shOn.input.checked, defaultHours: +hours.value }, plugins: { defaultSource: src.value } } }), 'Saved.').then(load);
        } }, 'Save'))]);
    }
    function load() { return api('GET', '/api/settings').then(function (d) { data = d; draw(); }); }
    load();
  };

  // ---- remote access
  VIEWS.network = function (main) {
    var out = h('div');
    main.appendChild(out);
    function load() {
      api('GET', '/api/network').then(function (n) {
        var game = check('Minecraft (port ' + n.gamePort + ')', n.upnp.upnpGamePort);
        var pan = check('This panel (port ' + n.panelPort + ')', n.upnp.upnpPanel);
        var ftp = check('FTP' + (n.ftpPort ? ' (port ' + n.ftpPort + ' + passive range)' : ' (turn FTP on first)'), n.upnp.upnpFtp);
        var info = h('div');
        clear(out);
        out.appendChild(box('Automatic port forwarding (UPnP)',
          h('p', { class: 'muted', text: 'Asks your home router to open ports so friends can join from the internet. Your router must have UPnP turned on. Ports are closed again when the panel stops.' }),
          h('div', { class: 'row' }, h('button', { class: 'btn', onclick: function () {
            clear(info).appendChild(h('span', { class: 'muted blink', text: 'Looking for your router...' }));
            run(api('POST', '/api/network/upnp', { action: 'detect' })).then(function (r) {
              clear(info).appendChild(h('div', null, 'Router: ', h('b', { text: r.router }), r.publicIp ? h('span', null, ' \u00b7 Public IP: ', h('b', { class: 'big', text: r.publicIp })) : ' (it didn\'t share the public IP)',
                r.publicIp ? h('div', { class: 'muted small', text: 'Friends join with ' + r.publicIp + (n.gamePort !== 25565 ? ':' + n.gamePort : '') }) : null));
            }, function () { clear(info); });
          } }, 'Find my router')), info,
          game.el, pan.el, ftp.el,
          h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: function () { run(api('POST', '/api/network/upnp', { action: 'apply', game: game.input.checked, panel: pan.input.checked, ftp: ftp.input.checked })).then(function (r) { toast('Forwarding: ' + (r.mapped.join(', ') || 'nothing'), 'ok'); load(); }); } }, 'Open these ports'),
            h('button', { class: 'btn', onclick: function () { run(api('POST', '/api/network/upnp', { action: 'remove' }), 'Ports closed.').then(load); } }, 'Close them')),
          n.mappings.length ? h('p', { class: 'ok', text: 'Open now: ' + n.mappings.map(function (m) { return m.label + ' ' + m.port; }).join(', ') }) : null,
          h('p', { class: 'note small', text: 'Only open the panel port if you need it from outside, and keep a strong password. HTTPS stays on.' })));
        out.appendChild(box('Quick tunnel for the panel (no port forwarding)',
          h('p', { class: 'muted', text: 'If cloudflared is installed (free, from Cloudflare), the panel gets a public https://\u2026.trycloudflare.com address. No account needed. Works behind any router. It\'s for the panel only; Minecraft players still need the game port.' }),
          n.tunnel.url ? h('p', null, 'Public address: ', h('a', { href: n.tunnel.url, target: '_blank', rel: 'noopener', class: 'big', text: n.tunnel.url })) : null,
          h('div', { class: 'row' }, n.tunnel.running ? h('button', { class: 'btn', onclick: function () { run(api('POST', '/api/network/tunnel', { action: 'stop' })).then(load); } }, 'Stop tunnel')
            : h('button', { class: 'btn primary', disabled: !n.tunnel.available, onclick: function () { run(api('POST', '/api/network/tunnel', { action: 'start' }), 'Starting tunnel...').then(function () { setTimeout(load, 5000); }); } }, n.tunnel.available ? 'Start quick tunnel' : 'cloudflared not found')),
          n.tunnel.recent.length ? h('pre', { class: 'small muted', text: n.tunnel.recent.join('\n') }) : null));
        out.appendChild(box('Other ways to host',
          h('ul', null,
            h('li', { text: 'Forward port ' + n.gamePort + ' (TCP) on your router by hand, then share your public IP.' }),
            h('li', { text: 'No router access? A tunnel service like playit.gg gives players an address without port forwarding.' }),
            h('li', { text: 'On your home network, players join with ' + (n.lan[0] || 'this PC\'s IP') + '.' }))));
      });
    }
    load();
  };

  // ---- users, activity, account
  VIEWS.users = function (main) {
    var out = h('div');
    main.appendChild(box('Users', h('p', { class: 'muted', text: 'Owner: everything. Admin: everything except users. Moderator: console, start/stop, players, read files, backups. Viewer: status and console only.' }),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: function () { edit(null); } }, 'Add user')), out));
    var roles = {};
    function edit(u) {
      var name = h('input', { type: 'text', value: u ? u.name : '', disabled: !!u });
      var pw = h('input', { type: 'password', placeholder: u ? 'Leave blank to keep' : '10+ characters', autocomplete: 'new-password' });
      var role = h('select', null, Object.keys(roles).map(function (r) { return h('option', { value: r, text: roles[r] }); }));
      role.value = u ? u.role : 'moderator';
      var ftp = check('Can use FTP', u ? u.ftp : false);
      dialog(u ? 'Edit ' + u.name : 'Add user', h('div', null, field('Username', name), field('Password', pw), field('Role', role), ftp.el),
        [{ text: 'Cancel', value: null }].concat(u ? [{ text: 'Delete user', danger: true, value: 'delete' }] : []).concat([{ text: 'Save', primary: true, value: 'save' }])).then(function (v) {
        if (v === 'delete') return confirmBox('Delete ' + u.name + '?', 'They\'ll be logged out.', true).then(function (ok) { if (ok) run(api('DELETE', '/api/users/' + encodeURIComponent(u.name)), 'Deleted.').then(load); });
        if (v !== 'save') return;
        var p = u ? api('PUT', '/api/users/' + encodeURIComponent(u.name), { role: role.value, ftp: ftp.input.checked, password: pw.value || undefined })
          : api('POST', '/api/users', { name: name.value, password: pw.value, role: role.value, ftp: ftp.input.checked });
        run(p, 'Saved.').then(load);
      });
    }
    function load() {
      api('GET', '/api/users').then(function (d) {
        roles = d.roles;
        clear(out).appendChild(h('table', null, h('tr', null, h('th', { text: 'User' }), h('th', { text: 'Role' }), h('th', { text: 'FTP' }), h('th', { class: 'hide-sm', text: 'Since' }), h('th')),
          d.users.map(function (u) {
            return h('tr', null, h('td', { text: u.name }), h('td', { text: u.roleLabel }), h('td', { text: u.ftp ? 'yes' : '-' }), h('td', { class: 'hide-sm muted', text: u.created ? new Date(u.created).toLocaleDateString() : '' }),
              h('td', null, h('button', { class: 'btn small', onclick: function () { edit(u); } }, 'Edit')));
          })));
      });
    }
    load();
  };

  VIEWS.audit = function (main) {
    var out = h('div', { class: 'table-wrap' });
    main.appendChild(box('Activity log', h('p', { class: 'muted', text: 'Logins, commands and changes. The full log is in .edx-terminal/audit.log.' }), out));
    api('GET', '/api/audit').then(function (d) {
      out.appendChild(h('table', null, h('tr', null, h('th', { text: 'When' }), h('th', { text: 'What' }), h('th', { text: 'Details' })),
        d.entries.map(function (e) { return h('tr', null, h('td', { class: 'muted small', text: new Date(e.t).toLocaleString() }), h('td', { text: e.action }), h('td', { class: 'small', text: JSON.stringify(e.details) })); })));
    });
  };

  VIEWS.account = function (main) {
    var cur = h('input', { type: 'password', autocomplete: 'current-password' });
    var p1 = h('input', { type: 'password', autocomplete: 'new-password' });
    var p2 = h('input', { type: 'password', autocomplete: 'new-password' });
    var themeSel = h('select', { onchange: function () { setTheme(themeSel.value); var t = $('.topbar select'); if (t) t.value = themeSel.value; } });
    Object.keys(THEMES).forEach(function (k) { themeSel.appendChild(h('option', { value: k, text: THEMES[k] })); });
    themeSel.value = S.theme;
    main.appendChild(h('div', { class: 'grid' },
      box('My account', h('p', null, 'Logged in as ', h('b', { text: S.me.user.name }), ' (' + S.me.user.roleLabel + ')'),
        field('Current password', cur), field('New password', p1), field('New password again', p2),
        h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: function () {
          if (p1.value !== p2.value) return toast('The new passwords don\'t match.', 'bad');
          run(api('POST', '/api/me/password', { current: cur.value, password: p1.value }), 'Password changed. Other sessions were logged out.').then(function () { cur.value = p1.value = p2.value = ''; });
        } }, 'Change password'))),
      box('Look and feel', field('Theme', themeSel), h('p', { class: 'muted small', text: 'Keyboard: F1 Dashboard, F2 Console, F3 Players, F4 Files, F5 Plugins, F6 Software, F7 Backups, F8 Schedules, F9 Settings, F10 Users.' })),
      box('About', h('p', null, h('b', { text: 'E_DX SCREEN TERMINAL PLUS ' + S.state.version })), h('p', { class: 'muted', text: 'Free and open source under the MIT licence, by EDX_X11. Inspired by Multicraft, Crafty Controller, MS-DOS and early Linux consoles.' }),
        h('p', null, h('a', { href: 'https://github.com/Edx-X11/EDX-Screen-Terminal-Plus', target: '_blank', rel: 'noopener', text: 'Source code and wiki on GitHub' })))));
  };

  // Errors are already shown as toasts by run(); don't also report them as page errors.
  window.addEventListener('unhandledrejection', function (e) { e.preventDefault(); });

  boot();
})();
