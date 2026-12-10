'use strict';
// Keeps the panel running on Node 12/13 (the last versions for Windows 7): fails if the
// server code uses newer syntax or APIs. CI also runs the whole suite on Node 12 and 13.14.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const FILES = [].concat(
  fs.readdirSync(path.join(ROOT, 'lib')).map(function (f) { return path.join(ROOT, 'lib', f); }),
  fs.readdirSync(path.join(ROOT, 'bin')).map(function (f) { return path.join(ROOT, 'bin', f); }),
  fs.readdirSync(__dirname).filter(function (f) { return /\.js$/.test(f); }).map(function (f) { return path.join(__dirname, f); })
).filter(function (f) { return /\.js$/.test(f) && path.basename(f) !== 'compat.test.js'; });

// Blank out strings, template text, regex literals and comments so only code is checked.
function codeOnly(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, '""')
    .replace(/([=(,:;!&|?{}]\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]])*\]|[^/\\\n])+\/[gimsuy]*/g, '$1/x/');
}

const RULES = [
  [/\?\.[A-Za-z_$([]/, 'optional chaining (?.) needs Node 14'],
  [/\?\?/, 'nullish coalescing (??) needs Node 14'],
  [/(\|\||&&)=/, 'logical assignment needs Node 15'],
  [/\.replaceAll\(/, 'String.replaceAll needs Node 15'],
  [/\.at\(\s*-?\d/, 'Array.at needs Node 16.6'],
  [/\.findLast(Index)?\(/, 'findLast needs Node 18'],
  [/\bfs\.(rm|rmSync)\(/, 'fs.rm needs Node 14.14 (use util.removeRecursive)'],
  [/\bstructuredClone\(/, 'structuredClone needs Node 17'],
  [/\bObject\.hasOwn\(/, 'Object.hasOwn needs Node 16.9'],
  [/\bfetch\(/, 'fetch needs Node 18 (use lib/net.js)'],
  [/\bAbortController\b/, 'AbortController needs Node 15'],
  [/\bPromise\.any\(/, 'Promise.any needs Node 15'],
  [/\bcrypto\.randomUUID\(/, 'crypto.randomUUID needs Node 14.17'],
  [/require\(""\)/, null],
  [/\b\d+_\d+\b/, 'numeric separators need Node 12.5+ (avoid)'],
  [/\bstatic\s*\{/, 'class static blocks need Node 16.11'],
  [/^\s*#[A-Za-z_]\w*\s*[=;(]/m, 'private class fields need Node 12+ flags (avoid)'],
  [/^\s*[A-Za-z_$][\w$]*\s*=\s*[^=].*;\s*$/m, null]
];

test('server code only uses Node 12 features', function () {
  const problems = [];
  FILES.forEach(function (f) {
    const src = fs.readFileSync(f, 'utf8');
    const code = codeOnly(src);
    RULES.forEach(function (r) {
      if (!r[1]) return;
      const m = r[0].exec(code);
      if (m) {
        const line = code.slice(0, m.index).split('\n').length;
        problems.push(path.relative(ROOT, f) + ':' + line + ' ' + r[1]);
      }
    });
    // node: prefixed built-ins and promise sub-modules arrived after Node 12
    const reqs = src.match(/require\(['"][^'"]+['"]\)/g) || [];
    reqs.forEach(function (rq) {
      if (/['"]node:|fs\/promises|stream\/promises|timers\/promises|util\/types/.test(rq)) problems.push(path.relative(ROOT, f) + ' ' + rq + ' needs a newer Node');
    });
  });
  assert.deepStrictEqual(problems, []);
});

test('the browser code has no inline event handlers (CSP blocks them)', function () {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  assert.ok(!/\son[a-z]+=/i.test(html));
  assert.ok(!/<script>[^<]/i.test(html));
  assert.ok(!/style="/i.test(html));
});
