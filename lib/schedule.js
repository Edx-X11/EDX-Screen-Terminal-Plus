'use strict';
// Scheduled tasks, like Multicraft's: restart, backup, start, stop or run a command,
// every N minutes or daily at a time on chosen weekdays. Restarts and stops can warn
// players in chat first.

const util = require('./util');

const ACTIONS = ['restart', 'stop', 'start', 'backup', 'command'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function validate(task) {
  const t = {
    id: typeof task.id === 'string' && /^[\w-]{4,40}$/.test(task.id) ? task.id : util.token(8),
    name: String(task.name || '').slice(0, 60) || 'Task',
    enabled: task.enabled !== false,
    action: task.action,
    command: typeof task.command === 'string' ? task.command : '',
    mode: task.mode === 'interval' ? 'interval' : 'daily',
    every: Math.max(5, Math.min(7 * 24 * 60, parseInt(task.every, 10) || 60)),
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(task.time || '') ? task.time : '04:00',
    days: Array.isArray(task.days) ? task.days.filter(function (d) { return d >= 0 && d <= 6; }) : [0, 1, 2, 3, 4, 5, 6],
    warnMinutes: Math.max(0, Math.min(30, parseInt(task.warnMinutes, 10) || 0)),
    backupWhat: task.backupWhat === 'full' ? 'full' : 'world',
    lastRun: task.lastRun || null
  };
  if (ACTIONS.indexOf(t.action) < 0) throw new util.HttpError(400, 'Pick an action: ' + ACTIONS.join(', ') + '.');
  if (t.action === 'command') {
    const err = util.checkCommand(t.command);
    if (err) throw new util.HttpError(400, err);
  }
  if (!t.days.length) t.days = [0, 1, 2, 3, 4, 5, 6];
  return t;
}

class Scheduler {
  constructor(config, proc, backups, log) {
    this.config = config;
    this.proc = proc;
    this.backups = backups;
    this.log = log || function () {};
    this.pendingWarn = {};
    const self = this;
    this.timer = setInterval(function () { self.tick(new Date()); }, 20000);
    if (this.timer.unref) this.timer.unref();
  }

  list() { return (this.config.get('schedules') || []).slice(); }

  save(tasks) {
    const valid = (tasks || []).slice(0, 50).map(validate);
    this.config.data.schedules = valid;
    this.config.save();
    return valid;
  }

  // Minutes from midnight when a daily task fires, minus the warning lead time.
  due(task, now) {
    if (!task.enabled) return false;
    if (task.mode === 'interval') {
      return !task.lastRun || now.getTime() - task.lastRun >= task.every * 60000;
    }
    if (task.days.indexOf(now.getDay()) < 0) return false;
    const parts = task.time.split(':');
    const at = new Date(now);
    at.setHours(+parts[0], +parts[1], 0, 0);
    return now >= at && now - at < 60000 * 2 && (!task.lastRun || now.getTime() - task.lastRun > 120000);
  }

  tick(now) {
    const tasks = this.list();
    let changed = false;
    const self = this;
    tasks.forEach(function (task) {
      // Warnings before a timed restart/stop
      if (task.enabled && task.warnMinutes && task.mode === 'daily' && (task.action === 'restart' || task.action === 'stop') && self.proc.child) {
        const parts = task.time.split(':');
        const at = new Date(now);
        at.setHours(+parts[0], +parts[1], 0, 0);
        const mins = Math.round((at - now) / 60000);
        const key = task.id + '@' + at.toDateString() + '@' + mins;
        if (task.days.indexOf(now.getDay()) >= 0 && [task.warnMinutes, 1].indexOf(mins) >= 0 && !self.pendingWarn[key]) {
          self.pendingWarn[key] = true;
          try { self.proc.send('say The server will ' + task.action + ' in ' + mins + ' minute' + (mins === 1 ? '' : 's') + '.', 'schedule'); } catch (e) { /* ignore */ }
        }
      }
      if (!self.due(task, now)) return;
      task.lastRun = now.getTime();
      changed = true;
      self.run(task);
    });
    if (changed) { this.config.data.schedules = tasks; this.config.save(); }
  }

  run(task) {
    const p = this.proc;
    this.log('schedule ran', { task: task.name, action: task.action });
    p.note('Scheduled task "' + task.name + '": ' + task.action);
    try {
      if (task.action === 'restart') p.restart('schedule');
      else if (task.action === 'stop') p.stop('schedule');
      else if (task.action === 'start') { if (!p.child) p.start('schedule'); }
      else if (task.action === 'command') { if (p.child) p.send(task.command, 'schedule'); }
      else if (task.action === 'backup') this.backups.create(task.backupWhat, 'schedule').catch(function (e) { p.note('Scheduled backup failed: ' + e.message); });
    } catch (e) { p.note('Scheduled task failed: ' + e.message); }
  }

  close() { clearInterval(this.timer); }
}

module.exports = { Scheduler: Scheduler, validate: validate, ACTIONS: ACTIONS, DAY_NAMES: DAY_NAMES };
