# E_DX SCREEN TERMINAL PLUS

**A free, open-source Minecraft server manager: a web panel you run from your server folder, plus a mod (Fabric, Quilt, NeoForge; Minecraft 1.14.4 to 26.4) that brings the panel into the game.**

It's inspired by Multicraft (the main inspiration) and Crafty Controller, and by the look of MS-DOS and early Linux consoles. The default theme matches the EDX Live Weather apps.

[![Tests](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/actions/workflows/ci.yml/badge.svg)](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/actions/workflows/ci.yml)
[![Mod (all versions)](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/actions/workflows/mod.yml/badge.svg)](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/actions/workflows/mod.yml)
![Free and open source: MIT](https://img.shields.io/badge/free%20%26%20open%20source-MIT-e7a3ad)
![Windows 7-11 | Linux | OpenBSD](https://img.shields.io/badge/runs%20on-Windows%207--11%20%7C%20Linux%20%7C%20OpenBSD-c46b78)
![No dependencies](https://img.shields.io/badge/npm%20dependencies-none-8fd6a5)
![Mod: Minecraft 1.14.4 to 26.4](https://img.shields.io/badge/mod-Minecraft%201.14.4%E2%80%9326.4%20%C2%B7%20Fabric%20%C2%B7%20Quilt%20%C2%B7%20NeoForge-f0a359)

![The dashboard](docs/screenshots/dashboard.png)

```
 ___  _____  __  __   ___  ___  ___  ___  ___  _  _
| __||  _  \ \ \/ /  / __|/ __|| _ \| __|| __|| \| |
| _| | |_| |  >  <   \__ \ (__ |   /| _| | _| | .` |
|___||_____/ /_/\_\  |___/\___||_|_\|___||___||_|\_|
        T E R M I N A L   P L U S
```

**[Try the click-through demo](https://edx-x11.github.io/EDX-Screen-Terminal-Plus/demo/)**: the real panel with a pretend server, right in your browser. Project page: [edx-x11.github.io/EDX-Screen-Terminal-Plus](https://edx-x11.github.io/EDX-Screen-Terminal-Plus/).

**The full guide is the [wiki](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/wiki).** It covers every page and setting, internet access, security, FTP, the API, the mod and troubleshooting.

---

## Contents
- [What you get](#what-you-get)
- [Screenshots](#screenshots)
- [Download](#download)
- [Start it (first launch)](#start-it-first-launch)
- [Backups](#backups)
- [Play with friends over the internet](#play-with-friends-over-the-internet)
- [The mod](#the-mod)
- [Security](#security)
- [Command line](#command-line)
- [Files it creates](#files-it-creates)
- [How it's built and tested](#how-its-built-and-tested)
- [Credits and licence](#credits-and-licence)

## What you get

There are two parts, and they work together:

1. **The panel** (Windows 7-11, Linux, OpenBSD). Start it in your server folder and it opens a web page where you run everything. Use it from the same PC, from a phone on your Wi-Fi, or from anywhere over the internet.
2. **The mod** (client; Fabric and Quilt for Minecraft 1.14.4 to 26.4, NeoForge for 1.20.4 to 26.4). Press **J** in game to log in to your panel and run the server from there. In singleplayer it adds **Host for friends**, which opens your world to friends and sets up your router for you.

### The panel

| | |
|---|---|
| **Console** | A live console with colours, filtering and command history. It **autocompletes every command**: Minecraft, Paper, and each plugin's own commands. **Read all commands from the server** collects every command the server knows (including plugins that create theirs in code), and it runs by itself when your plugins change. |
| **Control** | Start, stop, restart and kill. If the server crashes, it restarts on its own (up to 3 times in 10 minutes). Stop waits for a clean save. Your existing `start.bat` / `start.sh` is imported on first run, including memory settings and Aikar's flags. |
| **First launch** | If the Minecraft EULA hasn't been accepted, the panel asks you: **"Accept the Minecraft EULA in your server directory to start the server."** One tick and it writes `eula=true` for you. |
| **Players** | Online list, whitelist, ops and bans. Kick, change game mode, and set **player size** (the `scale` attribute, 0.0625× to 16×). **Odd names work**, including Bedrock/Geyser `.Names`, `null` and very long names. |
| **EssentialsX** | One click for heal, feed, fly, god, vanish, mute, temp-ban, economy give/take/set, kits, warps, nicknames, balance/seen/whois and broadcast. |
| **Files** | Browse, edit, upload (drag and drop), download, zip folders, rename and delete. The editor **checks YAML indentation** before saving, so a broken `config.yml` can't take a plugin down. |
| **Plugins and mods** | Search and install from **Modrinth or SpigotMC** (you pick the source), plus Fabric mods and **datapacks**. **Check for updates** covers plugins, mods and datapacks in one table: Modrinth by file hash, SpigotMC by page or name. One-click update where it's safe. |
| **Datapacks** | Lists each world's datapacks and warns about an old `pack.mcmeta`. **New datapack** builds the correct 26.x layout (`function/`, `advancement/`, `recipe/`, `loot_table/`, plus load and tick tags), using the format number from your server jar. |
| **Server software** | Downloads **Paper** builds (Fill API v3, SHA-256 checked) or **Fabric**. The old jar is backed up first. |
| **Performance** | TPS and MSPT on the dashboard and status bar. For deep profiling, install spark from the Plugins page. |
| **Backups** | One-click world or full backups. **Automatic backups every 5, 10 or 24 hours, or any number of hours you choose.** See [Backups](#backups). |
| **Schedules** | Daily restarts with chat warnings, backups and commands, on chosen days or every N minutes. |
| **HTTP sharing** | Secret links to a file or folder (folders download as `.zip`), with an expiry time and a download limit. |
| **FTP / FTPS** | A built-in FTP server rooted at the server folder, encrypted (FTPS) by default. Works with FileZilla and WinSCP. |
| **Remote access** | **UPnP** asks your router to open ports and reads your public IP from it. A **quick tunnel** (if `cloudflared` is installed) gives the panel a public `https://…trycloudflare.com` address, with no router changes. |
| **Updates itself** | The panel checks GitHub for new releases, or for every change if you prefer, and installs them by itself once the Minecraft server has been stopped for a couple of minutes. Releases are checked against their SHA-256 checksums, and the new version has to start before it replaces the old one. |
| **Users** | Owner, admin, moderator and viewer roles, FTP access per user, and an activity log. |
| **Looks** | **E_DX Rose** (the default, the same look as the EDX Live Weather apps), dark or light (**Rose Dawn**), matching your device's light or dark setting. Also MS-DOS blue, green screen, amber screen, Linux console and Modern. The side stripe changes colour with the server's state. F1-F10 jump between pages. Works on phones and on big monitors. |

## Screenshots

| | |
|---|---|
| ![Console](docs/screenshots/console.png) | ![Players](docs/screenshots/players.png) |
| **Console** with autocomplete and history | **Players**, whitelist and odd names |
| ![Files](docs/screenshots/files.png) | ![Backups](docs/screenshots/backups.png) |
| **Files**, with upload and zip download | **Backups**, manual and automatic |
| ![MS-DOS theme](docs/screenshots/theme-dos.png) | ![Green screen theme](docs/screenshots/theme-green.png) |
| **MS-DOS blue** theme | **Green screen** theme |

<img src="docs/screenshots/phone.png" alt="On a phone" width="260">

## Download

From the **[latest release](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/releases/latest)**:

| Download | For |
|---|---|
| `…-windows.zip` | Windows 10 / 11. Node.js is included, so there's nothing else to install. |
| `…-windows7.zip` | Windows 7 / 8 / 8.1. Node.js 13.14 is included. |
| `…-linux-x64.tar.gz` | Linux x64. Node.js is included. |
| `…-any-os.tar.gz` | OpenBSD, FreeBSD, macOS and ARM boards. Install Node.js 12 or newer first (`doas pkg_add node` on OpenBSD). |
| `...-mod-all-versions.zip` (and each jar on its own) | The mod: `edx-screen-terminal-<fabric\|quilt\|neoforge>-<version>-mc<minecraft>.jar`. Pick the one for your loader and Minecraft version. |

Or run it from source with Node.js 12+. There's no `npm install` step, because it has no dependencies:

```sh
git clone https://github.com/Edx-X11/EDX-Screen-Terminal-Plus.git
node EDX-Screen-Terminal-Plus/bin/edx-terminal.js /path/to/your/server
```

## Start it (first launch)

1. **Windows:** unzip it, then double-click **`EDX Screen Terminal Plus.cmd`**. When it asks, drag your server folder into the window.
   **Linux / OpenBSD:** run `./edx-screen-terminal.sh /path/to/server`, or run it from inside the server folder.
2. The window prints the panel's address and a **one-time setup code**, and opens the panel.
3. Type the code and create your **owner** account.
4. If you haven't accepted the Minecraft EULA yet, the panel asks you now. Tick **I have read and accept the Minecraft EULA**, then press **Accept and continue**.
5. On the **Dashboard**, press **Start**.

To skip the folder question next time, run `edx-terminal --make-launcher` once in your server folder. That puts a double-click launcher for that server right there.

**Your Minecraft server still needs Java.** Paper/Minecraft 26.x needs **Java 25**, which needs Windows 10 or newer. The panel itself runs on Windows 7.

## Backups

- **By hand:** *Back up the world* (the world, nether and end) or *Back up everything* (the whole server folder, without caches and logs).
- **Automatically:** on by default, **every 10 hours**. On the **Backups** page, pick **every 5, 10 or 24 hours**, or **Custom** for any whole number of hours from 1 to 168. You also choose:
  - what to back up
  - how many automatic backups to keep
  - whether to skip a backup when nobody started the server since the last one, so the disk doesn't fill with identical copies
- **While the server runs,** saving is paused during the copy (`save-off`, `save-all flush`, then `save-on`), so the world on disk is consistent.
- **Automatic backups are named `backup-auto-…`** and are kept separately, so they never push out a backup you made by hand.
- **If one fails** (for example, the disk is full), it's noted in the console and tried again 15 minutes later.

Backups are ordinary `.zip` files in `backups/`. Download them from the Backups or Files page.

## Play with friends over the internet

| Way | What happens |
|---|---|
| **UPnP** (Remote Access page) | The panel asks your router to forward the game port (and the panel and FTP ports, if you want). It shows your public IP, which it reads from the router itself. |
| **Quick tunnel** | If `cloudflared` is installed, the panel gets a public `https://…trycloudflare.com` address. You don't need an account or any router changes. |
| **By hand** | Forward TCP 25565 (the game) and 25580 (the panel) to the server PC in your router. |
| **From inside Minecraft** | In singleplayer, the mod's **Host for friends** opens your world and sets up UPnP. See below. |

## The mod

| | |
|---|---|
| ![Server Terminal in Minecraft](docs/screenshots/mod-terminal.png) | ![Host for friends](docs/screenshots/mod-host.png) |
| **Server Terminal** (J): the live console in game | **Host for friends**: the address to give out |

*(Screenshots from the automatic in-game test.)*

![The same screens on Minecraft 1.14.4 (Fabric), 26.4 (Fabric), 1.20.4 (NeoForge) and 1.21.1 (Quilt)](docs/screenshots/mod-versions.jpg)

*The same mod in real game clients: 1.14.4 Fabric, 26.4 Fabric, 1.20.4 NeoForge and 1.21.1 Quilt (from the automatic test of every version).*

- **Server Terminal (press J):** log in to your panel, using the same accounts and roles as the web panel. You get:
  - Start / Stop / Restart
  - the live console with a command box (Enter sends, ↑/↓ brings back earlier commands, mouse wheel and Page Up/Down scroll)
  - players, TPS, MSPT, RAM and uptime
- **Host for friends** (singleplayer pause menu):
  1. Pick a port.
  2. It opens the world and asks your router to forward that port.
  3. It shows your **home network** and **internet** addresses, each with a **Copy** button.
  4. When you close the world, the router forward is removed.

  If your router has no UPnP, or your provider uses CGNAT, the screen tells you what to do instead.
- **Safe by design:**
  - The panel's self-made certificate is checked against the fingerprint the panel prints when it starts. You confirm it once, and if it ever changes, the mod warns you.
  - Only the session token is saved, in `config/edx-screen-terminal.json`. Your password is never saved.
- **Every version:** one source builds it for Minecraft **1.14.4 to 26.4** on **Fabric** and **Quilt**, and **1.20.4 to 26.4** on **NeoForge**. GitHub tests each of the 29 builds in a real Minecraft client of that version.
- **Install:** put the jar for your loader and Minecraft version in `.minecraft/mods` (Fabric also needs Fabric API).

More: [wiki → The Mod](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/wiki/Fabric-Mod).

## Security

- **No default passwords.** The first account needs a one-time code from the server PC.
- **Passwords are stored as scrypt hashes.** Repeated wrong logins are locked out, for longer each time.
- **The browser side is locked down:**
  - sessions use HttpOnly, SameSite=Strict cookies, with a CSRF token on every change
  - a strict Content-Security-Policy, with no inline scripts
- **HTTPS by default.** It uses your own certificate if you give it one, or makes a self-signed one, with no OpenSSL needed.
- **Files stay in the server folder.** The file manager, FTP and share links can't leave it, and can't open the panel's private `.edx-terminal` folder.
- **Console input is checked.** Commands must be a single line, player names can't be selectors like `@a`, and Essentials actions only take checked values.
- **Nothing is sent anywhere.** No analytics, no telemetry and no cloud account. It only contacts Paper, Fabric, Modrinth or Spiget when you ask it to download something.

Details: [wiki → Security](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/wiki/Security).

## Command line

```
edx-terminal [server folder] [--port N] [--host IP] [--no-open] [--no-https] [--app]
edx-terminal [server folder] --reset-password <username>   # locked out
edx-terminal [server folder] --make-launcher                # double-click launcher in that folder
edx-terminal --connect https://host:25580/                  # open a remote panel as an app window
```

## Files it creates

| File | What |
|---|---|
| `edx-terminal.json` | Settings. Safe to edit by hand while the panel is stopped. |
| `.edx-terminal/` | Private: accounts, the certificate, share links, the activity log, jar and plugin backups. |
| `backups/` | Your backups. |
| `eula.txt` | Only if you accept the EULA in the panel. |

## How it's built and tested

- **The panel:**
  - plain Node.js with **zero npm dependencies**, and no build step
  - written for Node 12+, so it still runs on Windows 7; a test enforces this
  - each part has its own file in `lib/` (`procman` for the server process, `backups`, `ftp`, `files`, `plugins`, `software`, `network`, `tls`, `zip` and so on)
  - the web page is `public/app.js`
- **The mod:** in `mod/`. The screens are plain Java 8 with no Minecraft code; one small bridge per Minecraft version (picked by `//#if MC >= ...` lines) and one entry point per loader. Build one version with `cd mod && ./gradlew -p fabric -Pmc=1.20.1 build` (or `-p neoforge`).
- **The website:** `site/` and `tools/build-site.js` build the GitHub Pages project page, plus a demo. The demo is the real `public/` panel, with a pretend server (`site/demo-api.js`) that runs in the browser. `tools/check-site.js` clicks through it in a real browser before every publish.
- **Tests:**
  - `node test/run.js` runs unit and end-to-end tests: a real panel, a pretend Paper server, HTTPS requests and FTPS with curl
  - GitHub runs them on Windows, Linux and macOS with Node 12, 13.14, 18 and 22, and on OpenBSD
  - the mod has unit tests on each Minecraft version's own Java, an integration test against a real panel, and an in-game test in a real client of every version and loader
  - an **in-game test** starts a real Minecraft client on a virtual screen, opens every screen of the mod, logs in to a test panel, hosts a world, and saves screenshots

## Credits and licence

**Free and open source under the [MIT licence](LICENSE.md):** use it, change it and share it freely. Made by **E_DX (EDX_X11)**.

**Inspired by:**
- [Multicraft](https://www.multicraft.org/) and [Crafty Controller](https://craftycontrol.com/)
- MS-DOS and early Linux consoles
- ideas from [Resourcify](https://github.com/DeDiamondPro/Resourcify) (Modrinth browsing and updates) and [e4mc](https://github.com/vgskye/e4mc-minecraft-architectury) (easy hosting)

**Uses public services:**
- [PaperMC](https://papermc.io/) and [Fabric](https://fabricmc.net/) for server downloads
- [Modrinth](https://modrinth.com/) and [Spiget](https://spiget.org/) for plugins

Not affiliated with Mojang, Microsoft, PaperMC, Fabric, Modrinth, SpigotMC or EssentialsX.
