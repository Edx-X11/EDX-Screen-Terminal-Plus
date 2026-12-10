# E_DX SCREEN TERMINAL PLUS

**A free, open-source Minecraft server panel, inspired by Multicraft and Crafty Controller and styled like MS-DOS and early Linux consoles.**

Run it from your server folder and it opens a web panel. From there you can:
- start and stop the server and use its console
- manage players, files, plugins, mods and datapacks
- download Paper or Fabric, make backups and schedule tasks
- share files over HTTP and FTP
- let friends reach the server without touching your router

[![Tests](https://github.com/Edx-X11/webterminal-concept/actions/workflows/ci.yml/badge.svg)](https://github.com/Edx-X11/webterminal-concept/actions/workflows/ci.yml)
![Free and open source: MIT](https://img.shields.io/badge/free%20%26%20open%20source-MIT-55ffff)
![Windows 7-11 | Linux | OpenBSD](https://img.shields.io/badge/runs%20on-Windows%207--11%20%7C%20Linux%20%7C%20OpenBSD-ffff55)
![No dependencies](https://img.shields.io/badge/npm%20dependencies-none-55ff55)

```
 ___  _____  __  __   ___  ___  ___  ___  ___  _  _
| __||  _  \ \ \/ /  / __|/ __|| _ \| __|| __|| \| |
| _| | |_| |  >  <   \__ \ (__ |   /| _| | _| | .` |
|___||_____/ /_/\_\  |___/\___||_|_\|___||___||_|\_|
        T E R M I N A L   P L U S
```

**Full guide: the [wiki](https://github.com/Edx-X11/webterminal-concept/wiki).** It covers every page and setting, internet access, security, FTP, the API and troubleshooting.

---

## What it does

| | |
|---|---|
| **Console** | A live console with colours, filtering, command history, and **autocomplete for every command** (Minecraft, Paper and each installed plugin, read from its `plugin.yml`). |
| **Control** | Start, stop, restart and kill the server. Crashes trigger an automatic restart, and Stop waits for a clean save. Your existing `start.bat`/`start.sh` is imported on first run, including memory and Aikar flags. |
| **Players** | Online list, whitelist, ops and bans. Kick, game mode, and **player size** (the `scale` attribute). **Odd names work**: Bedrock/Geyser `.Names`, `null`, long names. |
| **EssentialsX** | One click for heal, feed, fly, god, vanish, mute, temp-ban, economy give/take/set, kits, warps, nicknames, balance/seen/whois and broadcast. |
| **Files** | Browse, edit, upload (drag and drop), download, zip folders, rename and delete. The editor **checks YAML indentation** before saving, so a broken `config.yml` can't take a plugin down. |
| **Plugins & mods** | Search and install from **Modrinth or SpigotMC** (you pick the source), plus Fabric mods and **datapacks**. Installed jars can be **checked for updates** by file hash, and turned on or off. |
| **Datapacks** | Lists the world's datapacks and warns about an old `pack.mcmeta`. "New datapack" builds the correct 26.x layout (`function/`, `advancement/`, `recipe/`, `loot_table/`, and load/tick tags) using the format number from your server jar. |
| **Server software** | Downloads **Paper** builds (Fill API v3, SHA-256 checked) or **Fabric**. The old jar is backed up. |
| **Performance** | TPS and MSPT on the dashboard and status bar. Install spark from the Plugins page for deep profiling. |
| **Backups** | World-only or full backups, as zips. Saving is paused while the backup runs, and old backups are cleaned up automatically. |
| **Schedules** | Daily restarts with chat warnings, backups, and commands, on chosen days or every N minutes. |
| **HTTP sharing** | Secret links to a file or folder (folders can download as `.zip`), with expiry and download limits. |
| **FTP / FTPS** | A built-in FTP server rooted at the server folder, with encrypted FTPS on by default. Works with FileZilla and WinSCP. |
| **Remote access** | **UPnP** asks your router to open ports and tells you your public IP. A **quick tunnel** (if `cloudflared` is installed) gives the panel a public `https://…trycloudflare.com` address with no port forwarding. |
| **Users** | Owner, admin, moderator and viewer roles, per-user FTP, and an activity log. |
| **Looks** | E_DX rose (the default, same look as the EDX Live Weather apps), plus MS-DOS blue, green screen, amber screen, Linux console and Modern. F1-F10 jump between pages. Works from phones to big monitors. |

## Get it

From the **[latest release](https://github.com/Edx-X11/webterminal-concept/releases/latest)**:

| Download | For |
|---|---|
| `…-windows.zip` | Windows 10 / 11. Node.js is included, nothing to install. |
| `…-windows7.zip` | Windows 7 / 8 / 8.1. Node.js 13.14 is included. |
| `…-linux-x64.tar.gz` | Linux x64. Node.js is included. |
| `…-any-os.tar.gz` | OpenBSD, FreeBSD, macOS and ARM boards. Install Node.js 12 or newer first (`doas pkg_add node` on OpenBSD). |

Or from source, with Node.js 12+ installed (no `npm install` needed, because there are no dependencies):

```sh
git clone https://github.com/Edx-X11/webterminal-concept.git
node webterminal-concept/bin/edx-terminal.js /path/to/your/server
```

## Start it

1. **Windows:** unzip, then double-click **`EDX Screen Terminal Plus.cmd`**. When it asks, drag your server folder into the window.
   **Linux / OpenBSD:** run `./edx-screen-terminal.sh /path/to/server`, or run it from inside the server folder.
2. It prints the panel's address and a **one-time setup code**, and opens the panel.
3. Enter the code and create your **owner** account.
4. On the **Dashboard**, press **Start**.

Next time you can skip the prompt by running `edx-terminal --make-launcher` once in your server folder. That puts a double-click launcher for that server right there.

**Your Minecraft server still needs Java.** Paper/Minecraft 26.x needs **Java 25**, which needs Windows 10 or newer. The panel itself runs on Windows 7.

## Use it from anywhere

- **On your home network:** open the "Home network" address the panel prints, on any phone, tablet or PC.
- **From the internet:**
  - forward the panel port on your router, or use **Remote Access → UPnP**
  - or start a **quick tunnel** (no router changes)
  - HTTPS is on by default, and every page needs a login
- **As an app window:** `EDX Screen Terminal Plus.cmd` opens the panel in its own window. To open another PC's panel the same way, use **`Connect to a Panel.cmd`** or `edx-terminal --connect https://host:25580/`.

## Security, in short

- **No default passwords.** The first account needs a one-time code from the server PC.
- **Passwords are stored as scrypt hashes.** Repeated wrong logins are locked out for a growing time.
- **The browser side is locked down:**
  - sessions use HttpOnly, SameSite=Strict cookies, with a CSRF token on every change
  - a strict Content-Security-Policy
- **HTTPS everywhere.** It uses your own certificate if you give it one, or makes a self-signed one; no OpenSSL is needed.
- **Files stay in the server folder.** The file manager, FTP and share links can't leave it, and can't open the panel's private `.edx-terminal` folder.
- **Console input is checked.** Commands must be a single line, player names can't be selectors like `@a`, and Essentials actions only take checked values.
- **No data goes anywhere.** No analytics, no telemetry, no cloud account.

Details: [wiki → Security](https://github.com/Edx-X11/webterminal-concept/wiki/Security).

## Command line

```
edx-terminal [server folder] [--port N] [--host IP] [--no-open] [--no-https] [--app]
edx-terminal [server folder] --reset-password <username>   # locked out
edx-terminal [server folder] --make-launcher                # double-click launcher in that folder
edx-terminal --connect https://host:25580/                  # open a remote panel as an app
```

## Files it creates in your server folder

| File | What |
|---|---|
| `edx-terminal.json` | Settings (safe to edit by hand while the panel is stopped) |
| `.edx-terminal/` | Private: accounts, certificate, share links, activity log, jar and plugin backups |
| `backups/` | Your backups |

## Building and testing

No build step. Run the tests with `node test/run.js` (they work on Node 12+). GitHub runs them on Windows, Linux and macOS with Node 12, 13.14, 18 and 22, and on OpenBSD.

The code is plain Node.js with **zero npm dependencies**. Each part is in `lib/`: `procman` (the server process), `ftp`, `files`, `plugins`, `software`, `network` (UPnP and tunnels), `tls`, `zip` and so on. The panel itself is `public/app.js`.

## Credits and licence

**Free and open source under the [MIT licence](LICENSE.md):** use, change and share it freely. Made by **EDX_X11**.

**Inspired by:**
- [Multicraft](https://www.multicraft.org/) and [Crafty Controller](https://craftycontrol.com/)
- MS-DOS and early Linux consoles
- ideas from [Resourcify](https://github.com/DeDiamondPro/Resourcify) (Modrinth browsing and updates) and [e4mc](https://github.com/vgskye/e4mc-minecraft-architectury) (easy hosting)

**Uses public services:**
- [PaperMC](https://papermc.io/) and [Fabric](https://fabricmc.net/) for server downloads
- [Modrinth](https://modrinth.com/) and [Spiget](https://spiget.org/) for plugins

Not affiliated with Mojang, Microsoft, PaperMC, Fabric, Modrinth, SpigotMC or EssentialsX.
