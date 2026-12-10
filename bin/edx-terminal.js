#!/usr/bin/env node
'use strict';
// E_DX SCREEN TERMINAL PLUS launcher.
//
//   edx-terminal                    run for the server in the current folder
//   edx-terminal "D:\My Server"     run for another folder
//   edx-terminal --port 8080 --no-open --no-https
//   edx-terminal --reset-password Matt     (locked out? makes a new password)
//   edx-terminal --make-launcher    put a double-click launcher in the server folder

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

const major = parseInt(process.versions.node.split('.')[0], 10);
if (major < 12) {
  console.error('E_DX SCREEN TERMINAL PLUS needs Node.js 12 or newer (Windows 7: Node 13.14). You have ' + process.version + '.');
  process.exit(1);
}

const util = require('../lib/util');
const App = require('../lib/app').App;
const Config = require('../lib/config').Config;
const Auth = require('../lib/auth').Auth;

function parseArgs(argv) {
  const out = { dir: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port') out.port = parseInt(argv[++i], 10);
    else if (a === '--host') out.host = argv[++i];
    else if (a === '--no-open') out.noOpen = true;
    else if (a === '--no-https') out.https = false;
    else if (a === '--https') out.https = true;
    else if (a === '--reset-password') out.reset = argv[++i];
    else if (a === '--make-launcher') out.makeLauncher = true;
    else if (a === '--connect') out.connect = argv[++i];
    else if (a === '--app') out.appWindow = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--version' || a === '-v') out.version = true;
    else if (!a.startsWith('--')) out.dir = a;
    else { console.error('Unknown option: ' + a); process.exit(2); }
  }
  return out;
}

const BANNER = [
  '\u2554\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2557',
  '\u2551  E_DX SCREEN TERMINAL PLUS  v' + util.VERSION + '                 \u2551',
  '\u2551  Minecraft server control  \u00b7  by EDX_X11      \u2551',
  '\u255a\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u255d'
].join('\n');

// Opens the panel in its own window (no tabs or address bar) using Edge, Chrome or
// Chromium if one is installed, otherwise the normal browser.
function findAppBrowser() {
  const c = [];
  if (process.platform === 'win32') {
    const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
    pf.forEach(function (base) {
      c.push(path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
      c.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    });
  } else if (process.platform === 'darwin') {
    c.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  } else {
    String(process.env.PATH || '').split(path.delimiter).forEach(function (d) {
      ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'microsoft-edge', 'brave-browser'].forEach(function (n) { c.push(path.join(d, n)); });
    });
  }
  for (let i = 0; i < c.length; i++) { try { if (fs.statSync(c[i]).isFile()) return c[i]; } catch (e) { /* next */ } }
  return null;
}

function openAppWindow(url) {
  const exe = findAppBrowser();
  if (!exe) return openBrowser(url);
  const profile = path.join(require('os').homedir(), '.edx-screen-terminal', 'app-profile');
  try {
    const c = childProcess.spawn(exe, ['--app=' + url, '--user-data-dir=' + profile, '--no-first-run', '--window-size=1280,860'], { detached: true, stdio: 'ignore' });
    c.on('error', function () { openBrowser(url); });
    c.unref();
  } catch (e) { openBrowser(url); }
}

function openBrowser(url) {
  let cmd;
  let args;
  if (process.platform === 'win32') { cmd = 'cmd'; args = ['/c', 'start', '""', url]; }
  else if (process.platform === 'darwin') { cmd = 'open'; args = [url]; }
  else { cmd = 'xdg-open'; args = [url]; }
  try {
    const c = childProcess.spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    c.on('error', function () { /* no browser: the address is printed anyway */ });
    c.unref();
  } catch (e) { /* ignore */ }
}

function looksLikeServer(dir) {
  try {
    return fs.readdirSync(dir).some(function (n) { return /^(server\.properties|eula\.txt|edx-terminal\.json)$/i.test(n) || /\.jar$/i.test(n); });
  } catch (e) { return false; }
}

function askForFolder() {
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(function (resolve) {
    console.log(BANNER + '\n');
    rl.question('  Which Minecraft server folder should this panel run?\n  (Drag the folder into this window, or type its path, then press Enter)\n  > ', function (answer) {
      rl.close();
      resolve(String(answer || '').trim().replace(/^["']|["']$/g, ''));
    });
  });
}

function makeLauncher(serverDir) {
  const script = path.resolve(__filename);
  if (process.platform === 'win32') {
    const file = path.join(serverDir, 'EDX Screen Terminal Plus.cmd');
    fs.writeFileSync(file, '@echo off\r\ntitle E_DX SCREEN TERMINAL PLUS\r\ncd /d "%~dp0"\r\n"' + process.execPath + '" "' + script + '" "%~dp0."\r\npause\r\n');
    return file;
  }
  const file = path.join(serverDir, 'edx-screen-terminal.sh');
  fs.writeFileSync(file, '#!/bin/sh\ncd "$(dirname "$0")"\nexec "' + process.execPath + '" "' + script + '" "$(pwd)" "$@"\n', { mode: 0o755 });
  return file;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.version) { console.log(util.VERSION); return; }
  if (args.help) {
    console.log(BANNER + '\n\nUsage: edx-terminal [server folder] [--port N] [--host IP] [--no-open] [--no-https]\n' +
      '       edx-terminal [server folder] --reset-password <username>\n' +
      '       edx-terminal [server folder] --make-launcher\n' +
      '       edx-terminal --app                (open the panel in its own window)\n' +
      '       edx-terminal --connect https://host:25580/   (open a remote panel as an app)\n\nRun it from your Minecraft server folder (or give the folder), then open the address it prints.');
    return;
  }
  if (args.connect) {
    if (!/^https?:\/\/[^\s]+$/.test(args.connect)) { console.error('Give the panel address, e.g. https://192.168.1.20:25580/'); process.exit(2); }
    openAppWindow(args.connect);
    console.log('Opened ' + args.connect + ' in an app window.');
    return;
  }
  let chosen = args.dir;
  if (!chosen && !looksLikeServer(process.cwd()) && process.stdin.isTTY) chosen = await askForFolder();
  const serverDir = path.resolve(chosen || process.cwd());
  if (!fs.existsSync(serverDir) || !fs.statSync(serverDir).isDirectory()) {
    console.error('That folder doesn\'t exist: ' + serverDir);
    process.exit(1);
  }

  if (args.reset) {
    const auth = new Auth(new Config(serverDir));
    const pw = await auth.resetPassword(args.reset);
    auth.close();
    console.log('New password for "' + args.reset + '": ' + pw + '\nLog in with it, then change it under Account.');
    return;
  }
  if (args.makeLauncher) {
    console.log('Made ' + makeLauncher(serverDir) + '\nDouble-click it to start the panel for this server.');
    return;
  }

  console.log(BANNER);
  const app = new App(serverDir, { port: args.port, host: args.host, https: args.https });
  if (app.config.importedFrom) console.log('  Copied your start settings from ' + app.config.importedFrom + '.');
  let port;
  try { port = await app.start(); } catch (e) {
    if (e.code === 'EADDRINUSE') console.error('\n  Port ' + app.config.get('panel').port + ' is already in use. Is the panel already running? Use --port to pick another.');
    else console.error('\n  Couldn\'t start: ' + e.message);
    process.exit(1);
  }
  const scheme = app.tls ? 'https' : 'http';
  const lan = require('../lib/sysinfo').lanAddresses();
  console.log('\n  Server folder : ' + serverDir);
  console.log('  Server jar    : ' + (app.config.get('server').jar || '(none yet: download one in the panel)'));
  console.log('\n  Open the panel:');
  console.log('    This PC     : ' + scheme + '://localhost:' + port + '/');
  lan.forEach(function (ip) { console.log('    Home network: ' + scheme + '://' + ip + ':' + port + '/'); });
  if (app.tls && app.tls.selfSigned) {
    console.log('\n  The panel uses its own HTTPS certificate, so your browser warns once. Check it matches:');
    console.log('    SHA-256 ' + app.tls.fingerprint);
  }
  if (app.auth.needsSetup()) {
    console.log('\n  \u2588 FIRST RUN \u2588  Create your owner account in the browser with this one-time code:');
    console.log('\n        ' + app.auth.setupCode + '\n');
  }
  if (app.ftp) console.log('  FTP           : port ' + app.ftpPort + (app.config.get('ftp').requireTls ? ' (FTPS required)' : ''));
  console.log('\n  Leave this window open. Press Ctrl+C to stop the panel (a running server is stopped safely first).\n');

  if (app.config.get('panel').openBrowser && !args.noOpen) {
    if (args.appWindow) openAppWindow(scheme + '://localhost:' + port + '/');
    else openBrowser(scheme + '://localhost:' + port + '/');
  }

  // After an update the panel restarts itself with the new files, in this same window
  app.updater.on('restart', function (r) {
    console.log('\n  Updated to ' + r.version + '. Restarting the panel...\n');
    stopping = true;
    app.stop().then(function () {
      const argv = [process.argv[1], serverDir, '--no-open'].concat(process.argv.slice(2).filter(function (a) {
        return a !== '--app' && path.resolve(a) !== serverDir;
      }));
      const child = require('child_process').spawn(process.execPath, argv, { stdio: 'inherit' });
      ['SIGINT', 'SIGTERM', 'SIGBREAK'].forEach(function (sig) { process.removeAllListeners(sig); try { process.on(sig, function () { /* the new panel handles it */ }); } catch (e) { /* not on this OS */ } });
      child.on('exit', function (code) { process.exit(code === null ? 1 : code); });
    });
  });

  let stopping = false;
  function shutdown() {
    if (stopping) { console.log('Forcing exit.'); process.exit(1); }
    stopping = true;
    console.log('\nStopping... (press Ctrl+C again to force)');
    app.stop().then(function () { process.exit(0); }, function () { process.exit(1); });
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  if (process.platform === 'win32') process.on('SIGBREAK', shutdown);
}

main().catch(function (e) { console.error(e && e.stack || e); process.exit(1); });
