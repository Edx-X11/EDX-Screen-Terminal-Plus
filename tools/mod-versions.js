'use strict';
// Looks up the current dependency versions for every Minecraft version the mod builds for,
// from the official sources (Mojang, Fabric, Modrinth, NeoForge, Quilt). Prints a table and
// writes mod/versions.json. Run it when bumping: node tools/mod-versions.js
const https = require('https');
const fs = require('fs');
const path = require('path');

const TARGETS = ['1.14.4', '1.15.2', '1.16.5', '1.17.1', '1.18.2', '1.19.4', '1.20.1', '1.20.4', '1.20.6',
  '1.21.1', '1.21.4', '1.21.8', '1.21.11', '26.1.2', '26.2', '26.3', '26.4'];

function get(url) {
  return new Promise(function (resolve, reject) {
    https.get(url, { headers: { 'User-Agent': 'EDX-Screen-Terminal-Plus build (github.com/Edx-X11/EDX-Screen-Terminal-Plus)' } }, function (res) {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return resolve(get(res.headers.location));
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        const body = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode !== 200) return reject(new Error(url + ' -> ' + res.statusCode));
        resolve(body);
      });
    }).on('error', reject);
  });
}
const json = async function (u) { return JSON.parse(await get(u)); };

(async function () {
  const manifest = await json('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
  const loader = (await json('https://meta.fabricmc.net/v2/versions/loader')).find(function (l) { return l.stable; });
  const neoXml = await get('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml');
  const neo = (neoXml.match(/<version>[^<]+<\/version>/g) || []).map(function (v) { return v.replace(/<\/?version>/g, ''); });
  let quilt = null;
  try { quilt = (await json('https://meta.quiltmc.org/v3/versions/loader'))[0].version; } catch (e) { quilt = 'unknown: ' + e.message; }
  const out = { fabricLoader: loader.version, quiltLoader: quilt, latestRelease: manifest.latest.release, latestSnapshot: manifest.latest.snapshot, targets: {} };
  for (const mc of TARGETS) {
    const entry = manifest.versions.find(function (v) { return v.id === mc; });
    const row = { released: !!entry, type: entry ? entry.type : null };
    if (entry) {
      const meta = await json(entry.url);
      row.java = meta.javaVersion ? meta.javaVersion.majorVersion : 8;
      row.obfuscated = !!(meta.downloads && meta.downloads.client_mappings);
    }
    try {
      const fv = await json('https://api.modrinth.com/v2/project/fabric-api/version?game_versions=' + encodeURIComponent(JSON.stringify([mc])) + '&loaders=' + encodeURIComponent('["fabric"]'));
      row.fabricApi = fv.length ? fv[0].version_number : null;
    } catch (e) { row.fabricApi = null; }
    try {
      const fm = await json('https://meta.fabricmc.net/v2/versions/loader/' + mc);
      row.fabricLoaderSupported = Array.isArray(fm) && fm.length > 0;
    } catch (e) { row.fabricLoaderSupported = false; }
    // NeoForge: MC 1.A.B -> A.B.x ; 26.A.B -> 26.A.B.x
    let prefix;
    const p = mc.split('.');
    if (p[0] === '1') prefix = p[1] + '.' + (p[2] || '0') + '.';
    else prefix = p[0] + '.' + p[1] + '.' + (p[2] || '0') + '.';
    const neoList = neo.filter(function (v) { return v.indexOf(prefix) === 0; });
    const stable = neoList.filter(function (v) { return !/beta|alpha/.test(v); });
    row.neoforge = (stable.length ? stable : neoList).slice(-1)[0] || null;
    out.targets[mc] = row;
    console.log(mc.padEnd(8), JSON.stringify(row));
  }
  console.log('fabric loader', out.fabricLoader, '| quilt loader', out.quiltLoader, '| latest', out.latestRelease, out.latestSnapshot);
  fs.writeFileSync(path.join(__dirname, '..', 'mod-versions.json'), JSON.stringify(out, null, 2) + '\n');
  console.log('MODVERSIONS-JSON ' + JSON.stringify(out));
})().catch(function (e) { console.error(e); process.exit(1); });
