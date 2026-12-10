'use strict';
// CPU and memory for the Minecraft process, on Windows 7-11, Linux, OpenBSD and macOS.

const os = require('os');
const childProcess = require('child_process');

const IS_WIN = process.platform === 'win32';
let lastCpu = null;   // Windows: { pid, cpuSeconds, at }

function run(cmd, args, timeoutMs) {
  return new Promise(function (resolve) {
    childProcess.execFile(cmd, args, { timeout: timeoutMs || 5000, windowsHide: true }, function (err, stdout) {
      resolve(err ? '' : String(stdout));
    });
  });
}

async function processStats(pid) {
  if (!pid) return null;
  if (IS_WIN) return windowsStats(pid);
  // ps exists with these options on Linux, OpenBSD, FreeBSD and macOS.
  const out = (await run('ps', ['-o', 'rss=', '-o', 'pcpu=', '-p', String(pid)])).trim();
  const m = /^(\d+)\s+([\d.,]+)/.exec(out);
  if (!m) return null;
  return { memoryBytes: parseInt(m[1], 10) * 1024, cpuPercent: parseFloat(m[2].replace(',', '.')) / Math.max(1, os.cpus().length) };
}

async function windowsStats(pid) {
  // PowerShell exists on Windows 7 (2.0) and later; fall back to tasklist for memory only.
  const ps = (await run('powershell', ['-NoProfile', '-NonInteractive', '-Command',
    '$p = Get-Process -Id ' + parseInt(pid, 10) + ' -ErrorAction SilentlyContinue; if ($p) { "" + $p.WorkingSet64 + " " + $p.TotalProcessorTime.TotalSeconds }'
  ], 8000)).trim();
  const m = /^(\d+)\s+([\d.,]+)/.exec(ps);
  if (m) {
    const cpuSeconds = parseFloat(m[2].replace(',', '.'));
    const now = Date.now();
    let cpuPercent = null;
    if (lastCpu && lastCpu.pid === pid && now > lastCpu.at) {
      cpuPercent = Math.max(0, (cpuSeconds - lastCpu.cpuSeconds) / ((now - lastCpu.at) / 1000) * 100 / os.cpus().length);
    }
    lastCpu = { pid: pid, cpuSeconds: cpuSeconds, at: now };
    return { memoryBytes: parseInt(m[1], 10), cpuPercent: cpuPercent };
  }
  const t = await run('tasklist', ['/FI', 'PID eq ' + parseInt(pid, 10), '/FO', 'CSV', '/NH']);
  const mm = /"([\d.,\s\u00a0]+) K"/.exec(t);
  if (!mm) return null;
  return { memoryBytes: parseInt(mm[1].replace(/[^\d]/g, ''), 10) * 1024, cpuPercent: null };
}

function systemStats() {
  return {
    platform: process.platform, release: os.release(), hostname: os.hostname(),
    cpus: os.cpus().length, cpuModel: (os.cpus()[0] || {}).model || '',
    load: IS_WIN ? null : os.loadavg(), totalMemory: os.totalmem(), freeMemory: os.freemem(),
    uptime: os.uptime(), node: process.version
  };
}

function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  Object.keys(ifaces).forEach(function (k) {
    (ifaces[k] || []).forEach(function (a) {
      if (!a.internal && a.family === 'IPv4') out.push(a.address);
    });
  });
  return out;
}

module.exports = { processStats: processStats, systemStats: systemStats, lanAddresses: lanAddresses, run: run };
