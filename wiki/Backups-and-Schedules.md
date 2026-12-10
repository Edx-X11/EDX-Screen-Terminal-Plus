# Backups and Schedules

## Backups (F7)

| Button | Includes |
|---|---|
| **Back up the world** | the world folder and its `_nether` and `_the_end` folders |
| **Back up everything** | the whole server folder, except caches (`cache`, `libraries`, `versions`, `logs`, `crash-reports`), old backups and the panel's private folder |

**How it works:**
- **While the server runs,** the panel sends `save-off` and `save-all flush`, waits for the save to finish, makes the zip, then sends `save-on`. The copy on disk is consistent and the server keeps running.
- **Where they go:** zips are saved in `backups/` (you can change this in Settings), so you can download them from the Backups page, Files, FTP or a share link.
- **Old backups** beyond the **Keep** number (10 by default) are deleted automatically.
- **Big worlds are fine:** files are streamed, and zips over 4 GB use ZIP64.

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
