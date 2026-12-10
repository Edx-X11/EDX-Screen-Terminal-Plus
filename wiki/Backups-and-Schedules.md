# Backups and Schedules

## Backups (F7)

| Button | Includes |
|---|---|
| **Back up the world** | the world folder and its `_nether` and `_the_end` folders |
| **Back up everything** | the whole server folder, except caches (`cache`, `libraries`, `versions`, `logs`, `crash-reports`), old backups and the panel's private folder |

**How it works:**
- **While the server runs,** the panel sends `save-off` and `save-all flush`, waits for the save to finish, makes the zip, then sends `save-on`. The copy on disk is consistent and the server keeps running.
- **Where they go:** zips are saved in `backups/` (you can change this in Settings), so you can download them from the Backups page, Files, FTP or a share link.
- **Old backups** beyond the **Keep** number (10 by default) are deleted automatically. Manual and automatic backups each have their own Keep number.
- **Big worlds are fine:** files are streamed, and zips over 4 GB use ZIP64.

## Automatic backups

**On by default: a world backup every 10 hours.** Change it in the **Automatic backups** box on the Backups page.

| Setting | Choices |
|---|---|
| **How often** | **Every 5 hours**, **every 10 hours**, **every 24 hours**, or **Custom**: any whole number of hours from 1 to 168 (one week) |
| **What to back up** | The world (world, nether, end) or everything |
| **Keep** | How many automatic backups to keep (1-200, 10 by default) |
| **Skip when unused** | Skips the backup if nobody started the server since the last one, so the disk doesn't fill with identical copies (on by default) |

**Good to know:**
- **Names and pruning:** automatic backups are named `backup-auto-world-<date>.zip` (or `backup-auto-full-…`). They're pruned separately from manual ones, so they never delete a backup you made by hand.
- **Timing:**
  - the first automatic backup happens one interval after the panel first starts
  - the page shows when the next one is due, and when the last one was made
  - the timer survives panel restarts (it's kept in `.edx-terminal/auto-backup.json`)
- **Failures:** if a backup fails (for example, the disk is full), the console says so, the Backups page shows the error, and it tries again 15 minutes later.
- **Other times:** for backups at a fixed time (say 03:50 every night), use a **Schedule** instead (see below).

**Restoring:**
1. Stop the server.
2. Rename the current world folder, for example `world-old`.
3. Unzip the backup into the server folder, then start the server.

## Schedules (F8)

Like Multicraft's scheduled tasks:

| Action | Notes |
|---|---|
| Restart | can **warn players** in chat N minutes before, and again at 1 minute |
| Stop / Start | |
| Backup | world backup |
| Run a command | any single console command |

**When:** at a time on chosen weekdays, or **every N minutes** (at least 5). Times use the server PC's clock.

**Good starting setup:**
- a **daily restart at 04:00** with a 5-minute warning
- a **world backup at 03:50**
