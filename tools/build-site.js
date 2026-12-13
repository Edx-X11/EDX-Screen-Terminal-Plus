'use strict';
// Builds the GitHub Pages site: the project page (site/), screenshots (docs/screenshots/)
// and a click-through demo of the real panel (public/) with a pretend server (site/demo-api.js).
// Usage: node tools/build-site.js [output folder, default _site]
const fs = require('fs');
const path = require('path');
const { lintYaml } = require('../lib/commands');

const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '_site'));
const VERSION = require('../package.json').version;

function rm(p) { if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true }); }
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    const a = path.join(from, name), b = path.join(to, name);
    if (fs.statSync(a).isDirectory()) copyDir(a, b); else fs.copyFileSync(a, b);
  }
}
function replaceOnce(text, from, to, file) {
  if (text.indexOf(from) < 0) throw new Error(file + ': expected to find ' + JSON.stringify(from));
  return text.split(from).join(to);
}

rm(OUT);
fs.mkdirSync(OUT, { recursive: true });

// Project page
for (const f of ['index.html', 'landing.css', 'edx-load.css', 'edx-load.js']) {
  fs.writeFileSync(path.join(OUT, f), fs.readFileSync(path.join(ROOT, 'site', f), 'utf8').split('{{VERSION}}').join(VERSION));
}
copyDir(path.join(ROOT, 'docs', 'screenshots'), path.join(OUT, 'screenshots'));
fs.copyFileSync(path.join(ROOT, 'public', 'icon.png'), path.join(OUT, 'icon.png'));
fs.copyFileSync(path.join(ROOT, 'site', 'edx-logo.png'), path.join(OUT, 'edx-logo.png'));
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
// for search engines: the project page is the one to show; the demo stays out of results (see below)
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  '  <url><loc>https://mc.etworks.xyz/</loc><lastmod>' + new Date().toISOString().slice(0, 10) + '</lastmod></url>\n</urlset>\n');

// Demo: the real panel files, with relative paths and the pretend server loaded first
const DEMO = path.join(OUT, 'demo');
copyDir(path.join(ROOT, 'public'), DEMO);
let html = fs.readFileSync(path.join(DEMO, 'index.html'), 'utf8');
html = replaceOnce(html, 'href="/server-icon.png"', 'href="icon.png"', 'index.html');
html = replaceOnce(html, 'href="/style.css"', 'href="style.css"', 'index.html');
html = replaceOnce(html, '<script src="/app.js"></script>',
  '<link rel="stylesheet" href="demo.css">\n<script src="demo-api.js"></script>\n<script src="app.js"></script>', 'index.html');
html = replaceOnce(html, '<title>E_DX SCREEN TERMINAL PLUS</title>', '<title>Demo: E_DX SCREEN TERMINAL PLUS</title>', 'index.html');
html = html.replace('<head>', '<head>\n<meta name="robots" content="noindex">');
fs.writeFileSync(path.join(DEMO, 'index.html'), html);

let app = fs.readFileSync(path.join(DEMO, 'app.js'), 'utf8');
app = app.split("'/server-icon.png'").join("'icon.png'");
fs.writeFileSync(path.join(DEMO, 'app.js'), app);

let api = fs.readFileSync(path.join(ROOT, 'site', 'demo-api.js'), 'utf8');
api = replaceOnce(api, '/*LINT_YAML*/null', '(' + lintYaml.toString() + ')', 'demo-api.js');
api = replaceOnce(api, "/*VERSION*/'2.0.0'", JSON.stringify(VERSION), 'demo-api.js');
fs.writeFileSync(path.join(DEMO, 'demo-api.js'), api);
fs.copyFileSync(path.join(ROOT, 'site', 'demo.css'), path.join(DEMO, 'demo.css'));

console.log('Built the site in ' + OUT);
