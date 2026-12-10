'use strict';
// Test runner that works on Node 12 (node:test needs 18). Runs every *.test.js file.
// Usage: node test/run.js [filter]

const fs = require('fs');
const path = require('path');

const tests = [];
global.test = function (name, fn) { tests.push({ name: name, fn: fn, file: current }); };
let current = '';

const filter = process.argv[2] || '';
fs.readdirSync(__dirname).filter(function (f) { return /\.test\.js$/.test(f) && f.indexOf(filter) >= 0; }).sort().forEach(function (f) {
  current = f;
  require(path.join(__dirname, f));
});

(async function () {
  let passed = 0;
  const failed = [];
  for (let i = 0; i < tests.length; i++) {
    const t = tests[i];
    const started = Date.now();
    try {
      await Promise.race([t.fn(), new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timed out after 60s')); }, 60000); })]);
      passed++;
      console.log('  ok   ' + t.file + ' > ' + t.name + ' (' + (Date.now() - started) + 'ms)');
    } catch (e) {
      failed.push(t);
      console.log('  FAIL ' + t.file + ' > ' + t.name + '\n       ' + String(e && e.stack || e).split('\n').slice(0, 40).join('\n       '));
    }
  }
  console.log('\n' + passed + ' passed, ' + failed.length + ' failed (Node ' + process.version + ', ' + process.platform + ')');
  process.exit(failed.length ? 1 : 0);
})();
