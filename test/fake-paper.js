'use strict';
// A pretend Paper server for tests: prints Paper-style log lines and answers a few commands.
const readline = require('readline');
const fs = require('fs');
const t = () => new Date().toTimeString().slice(0, 8);
const log = (m) => console.log('[' + t() + ' INFO]: ' + m);
log('Starting minecraft server version 26.3');
log('This server is running Paper version 26.3-12-main@abc1234 (2026-12-01T09:44:00Z) (Implementing API version 26.3-R0.1-SNAPSHOT)');
setTimeout(() => {
  if (process.env.FAKE_PROMPT) process.stdout.write('> [' + t() + ' INFO]: Done (1.234s)! For help, type "help"\n');
  else log('Done (1.234s)! For help, type "help"');
}, 300);
let players = [];
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const [cmd, ...rest] = line.trim().split(' ');
  if (cmd === 'stop') { log('Stopping the server'); log('Saving worlds'); setTimeout(() => process.exit(0), 150); }
  else if (cmd === 'crash') { console.error('Exception in server tick loop'); process.exit(3); }
  else if (cmd === 'join') { players.push(rest[0]); log(rest[0] + ' joined the game'); }
  else if (cmd === 'leave') { players = players.filter(p => p !== rest[0]); log(rest[0] + ' left the game'); }
  // Paper 26.x with a plugin that rewords join messages (seen on a real server)
  else if (cmd === 'join26') {
    players.push(rest[0]);
    console.log('[' + t() + '] [User Authenticator #0/INFO]: UUID of player ' + rest[0] + ' is 00000000-0000-4000-8000-000000000099');
    console.log('[' + t() + '] [Server thread/INFO]: System chat: Overworld | ' + rest[0] + ' joined the game');
    console.log('[' + t() + '] [Server thread/INFO]: ' + rest[0] + '[/192.0.2.10:51419] logged in with entity id 25 at ([minecraft:overworld]98.0, 144.0, -91.7)');
  }
  else if (cmd === 'quit26') {
    players = players.filter(p => p !== rest[0]);
    console.log('[' + t() + '] [Server thread/INFO]: ' + rest[0] + ' lost connection: Disconnected');
    console.log('[' + t() + '] [Server thread/INFO]: System chat: Overworld | ' + rest[0] + ' left the game');
  }
  // Paper on Windows: the "> " prompt ends up in front of every line, sometimes with a
  // carriage return and an erase-line code in between
  else if (cmd === 'prompty') {
    process.stdout.write('> [' + t() + ' INFO]: TPS from last 1m, 5m, 15m: 19.5, 19.7, 19.9\n');
    process.stdout.write('>\r\u001b[K[' + t() + ' INFO]: Prompty_Player joined the game\r\n');
    process.stdout.write('> > [' + t() + ' INFO]: Prompty_Player[/192.0.2.11:5000] logged in with entity id 7 at ([world]0.0, 64.0, 0.0)\n');
  }
  else if (cmd === 'help') {
    ['--------- Help: Index (1/1) --------------------', 'Use /help [n] to get page n of help.', 'Aliases: Lists command aliases',
      'Essentials: All commands for Essentials', 'SecretThing: All commands for SecretThing', '/advancement: A Mojang provided command.',
      '/heal: Heals you or the given player.', '/secretplugin: Opens the \u00a7asecret\u00a7r menu.', '/minecraft:help: A Mojang provided command.',
      '/ajleaderboards: Commands for ajLeaderboards'].forEach(function (l) { console.log('> [' + t() + ' INFO]: ' + l); });
  }
  else if (cmd === 'chatjoin') console.log('[' + t() + '] [Async Chat Thread - #0/INFO]: <' + rest[0] + '> ' + rest.slice(1).join(' ') + ' joined the game');
  else if (cmd === 'list') log('There are ' + players.length + ' of a max of 20 players online: ' + players.join(', '));
  else if (cmd === 'tps') log('TPS from last 1m, 5m, 15m: 20.0, 20.0, 19.98');
  else if (cmd === 'mspt') { log('Server tick times (avg/min/max) from last 5s, 10s, 1m:'); log('◴ 4.1/2.0/9.5, 4.0/2.0/9.9, 4.2/1.9/12.0'); }
  else if (cmd === 'save-off') log('Automatic saving is now disabled');
  else if (cmd === 'save-all') log('Saved the game');
  else if (cmd === 'save-on') log('Automatic saving is now enabled');
  else if (cmd === 'whitelist' || cmd === 'op' || cmd === 'kick' || cmd === 'attribute' || cmd === 'heal' || cmd === 'tempban') log('Ran: ' + line);
  else log('Unknown or incomplete command: ' + line);
});
