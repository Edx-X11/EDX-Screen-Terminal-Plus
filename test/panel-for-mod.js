'use strict';
// Starts a throwaway panel (with the pretend Paper server) for the Fabric mod's integration test.
// Prints one line: <url> <username> <password>. Keeps running until killed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { App } = require('../lib/app');

(async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edx-mod-test-'));
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n');
  fs.writeFileSync(path.join(dir, 'server.properties'), 'server-port=25565\nmotd=Mod test\n');
  const port = parseInt(process.argv[2] || '25611', 10);
  const app = new App(dir, { port: port, host: '127.0.0.1', openBrowser: false });
  app.config.update('server', { command: [process.execPath, path.join(__dirname, 'fake-paper.js')] });
  await app.start();
  await app.auth.setup(app.auth.setupCode, 'ModTester', 'mod tester password 1');
  console.log('READY https://127.0.0.1:' + port);
})().catch(function (e) { console.error(e); process.exit(1); });
