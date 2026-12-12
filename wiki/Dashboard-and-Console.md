# Dashboard and Console

## Dashboard (F1)

| Box | Shows |
|---|---|
| **Server** | State (STOPPED, STARTING, RUNNING, STOPPING, CRASHED), version, jar, uptime, and Start / Restart / Stop / Kill |
| **Resources** | RAM and CPU used by the Minecraft process, and the PC's memory |
| **Performance** | TPS (1m/5m/15m) and MSPT (avg/min/max). Press **Measure TPS now** |
| **Online players** | Who's on, and for how long |
| **How people join** | The address to use at home, and how to get one for the internet |

- **Stop** sends `stop` and waits up to the stop timeout (60 s by default) for a clean save. Only if the server hangs is it forced to close.
- **Kill** closes it straight away, without saving. Use it only when Stop doesn't work.
- **Crashes:** if the server exits unexpectedly, the panel restarts it after 5, 10, then 15 seconds. After 3 crashes in 10 minutes it stops trying, so a broken plugin can't loop forever.

**What the numbers mean:**
- **TPS** (ticks per second): 20 is perfect, under 18 players notice lag.
- **MSPT** (milliseconds per tick): under 50 means the server keeps up. Over 50, it's falling behind.

For deep profiling, install [spark](https://modrinth.com/plugin/spark) from **Plugins**, then use `spark profiler` in the console.

The status bar at the bottom shows the state, player count and the latest TPS/MSPT on every page.

## Console (F2)

- **Live** output, with errors in red, warnings in yellow, your commands in cyan and panel messages in purple.
- **Type commands without the `/`.** Press Enter to send.
- **Autocomplete:** start typing and press **Tab**. The list comes from Minecraft, Paper and **every installed plugin's `plugin.yml`**, so all 153 EssentialsX commands appear, with their descriptions.
- **History:** ↑ and ↓ step through your last 100 commands.
- **Filter:** shows only lines containing some text.
- **Every command is logged** with who sent it (see the Activity Log).

**Safety rules:**
- Commands must be **one line**, so nobody can smuggle in a second command.
- **Moderators** can't send `op`/`deop` unless they have the players permission. **Viewers** can only watch.

## Commands page

**Read all commands from the server** (the server must be running) runs `/help` on the server and adds every command it lists. That includes plugins that create their commands in code, so they never appear in a `plugin.yml`. The panel also does this by itself about 20 seconds after the server starts, whenever plugins were added or changed since the last read. The result is remembered in `.edx-terminal/server-commands.json`, and it feeds the console's autocomplete too.


Lists every known command, with its usage, aliases and which plugin it comes from. **Use** puts it into the console box.

## Themes

Pick a theme from the menu in the top bar, or under **My Account → Look and feel**. The choice is saved in your browser.

| Theme | Look |
|---|---|
| **E_DX Rose, match the device** | The default: E_DX Rose on a device set to dark, Rose Dawn on one set to light, and it follows when the device switches. |
| **E_DX Rose (dark)** | The same colours and layout as the EDX Live Weather apps: deep rose-black, flat panels with a rose bar on top, and big light numbers. The stripe down the left edge changes colour with the server: rose when running, amber while starting or stopping, grey when stopped, deep pink after a crash. |
| **Rose Dawn (light)** | The light version of E_DX Rose: blush backgrounds, deep plum text and rose accents, with the same layout and status stripe. |
| **MS-DOS blue** | Blue screen, double-line boxes, yellow headings, F-key menu. |
| **Green screen** / **Amber screen** | Old CRT terminals. |
| **Linux console** | Grey on black, like an early Linux text console. |
| **Modern** | Clean rounded cards. |

In every theme, the console and the file editor stay in a terminal font.

The panel's default theme for new browsers is `panel.theme` in `edx-terminal.json` (see [Settings Reference](Settings-Reference)).
