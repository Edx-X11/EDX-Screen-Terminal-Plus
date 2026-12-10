# Users and Roles

**Users (F10)** is where the owner adds accounts for staff.

| Role | Can |
|---|---|
| **Owner** | everything, including managing accounts and setting a custom start command |
| **Admin** | everything except managing accounts |
| **Moderator** | watch the console and send commands, start/stop/restart, manage players, read and download files, make backups |
| **Viewer** | see the status and watch the console |

**Can use FTP** gives the account FTP access, with the same file permissions as in the panel.

## Rules
- **There's always at least one owner.** The last one can't be removed or downgraded.
- **Passwords need 10+ characters,** and obvious ones are refused.
- **Changing a password logs that account out everywhere else.**
- **Sessions end** after 12 hours of inactivity, or 7 days at most.

## Activity Log
**Activity Log** lists logins, failed logins, console commands, file changes, installs, settings changes and more, with who did it and when. The full log is kept in `.edx-terminal/audit.log` (one JSON line per entry).
