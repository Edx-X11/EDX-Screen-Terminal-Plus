# The Mod (Fabric, Quilt, NeoForge)

**E_DX SCREEN TERMINAL PLUS** has a client mod that brings the panel into the game. One source builds it for **every Minecraft version from 1.14.4 to 26.4** on **Fabric** and **Quilt**, and from **1.20.4** on **NeoForge**. Its source is in [`mod/`](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/tree/main/mod), under the same MIT licence.

It does two things:
1. **Server Terminal (J):** run your panel's server from inside Minecraft.
2. **Host for friends:** open your singleplayer world to friends, with the router set up for you.

Both use the E_DX rose colours, the same as the panel and the EDX Live Weather apps.

![Server Terminal](https://raw.githubusercontent.com/Edx-X11/EDX-Screen-Terminal-Plus/main/docs/screenshots/mod-terminal.png)

![The same screens on four versions and loaders](https://raw.githubusercontent.com/Edx-X11/EDX-Screen-Terminal-Plus/main/docs/screenshots/mod-versions.jpg)

## Install
1. **Pick the jar** for your loader and Minecraft version from the release (`...-mod-all-versions.zip` has them all):
   - `edx-screen-terminal-fabric-<ver>-mc<minecraft>.jar` for **Fabric**. Also install **Fabric API**.
   - `edx-screen-terminal-quilt-<ver>-mc<minecraft>.jar` for **Quilt** (with Quilted Fabric API, or Fabric API). Quilt can also load the Fabric jar.
   - `edx-screen-terminal-neoforge-<ver>-mc<minecraft>.jar` for **NeoForge**. Nothing else needed.
2. Put it in `.minecraft/mods`.

| Built for | Covers | Loaders | Java |
|---|---|---|---|
| 1.14.4, 1.15.2 | that version | Fabric, Quilt | 8 |
| 1.16.5 | 1.16.4 to 1.16.5 | Fabric, Quilt | 8 |
| 1.17.1, 1.18.2, 1.19.4 | that version | Fabric, Quilt | 16 / 17 |
| 1.20.1 | 1.20 to 1.20.1 | Fabric, Quilt | 17 |
| 1.20.4 | 1.20.3 to 1.20.4 | Fabric, Quilt, NeoForge | 17 |
| 1.20.6 | 1.20.5 to 1.20.6 | Fabric, Quilt, NeoForge | 21 |
| 1.21.1 | 1.21 to 1.21.1 | Fabric, Quilt, NeoForge | 21 |
| 1.21.4 | 1.21.4 | Fabric, Quilt, NeoForge | 21 |
| 1.21.8 | 1.21.6 to 1.21.8 | Fabric, Quilt, NeoForge | 21 |
| 1.21.11 | 1.21.11 | Fabric, Quilt, NeoForge | 21 |
| 26.1.2, 26.2, 26.3, 26.4 | that release (26.1 to 26.1.2 for the first) | Fabric, Quilt, NeoForge | 25 |

The launcher installs the right Java for you. On 1.14 and 1.15 the **Host for friends** button is added by a small mixin, because Fabric had no screen API yet; everything else is the same on every version.

## Server Terminal (press J)

You can change the key in **Options → Controls → Key Binds → E_DX Screen Terminal**.

### First time
1. Type your **panel address**, for example `192.168.1.20:25580`, or the address from Remote Access / a quick tunnel. `https://` is added for you. Use `http://` only if you run the panel with `--no-https`.
2. Type your panel **username** and **password**. These are the same accounts as the web panel.
3. **Check the certificate.** The panel uses its own self-made certificate, so the mod shows its **SHA-256 fingerprint**.
   - Compare it with the `SHA-256` line the panel printed when it started (it's also under Settings → Panel).
   - If they match, press **It matches, trust it**.
   - From then on, the mod only talks to that exact certificate.

### Every day
- **Header:** Start, Stop, Restart, Measure TPS, Log out, and the server's state (the side stripe changes colour with it, like on the web panel).
- **Console:** the live console, updated every second.
  - **Mouse wheel** or **Page Up / Page Down** scrolls back.
  - The command box sends with **Enter**. **↑ / ↓** bring back earlier commands. You don't need a `/`.
- **Side panel:** the players online (odd names such as `.Bedrock_Steve` are fine), TPS, MSPT, the server's RAM and uptime.
- **Roles are respected.** A viewer can watch but the buttons are greyed out. A moderator can start and stop. Commands that need more rights (like `op`) are refused by the panel, just as on the web.

### Sessions
- When you close the screen, the mod remembers the session. Press J again and you're straight back in, without typing the password.
- The session ends after 12 hours unused (or 7 days at most), or when you press **Log out**. Then you log in again.

### If the certificate changes
The mod says **THE PANEL'S CERTIFICATE CHANGED**.
- **It's normal** when the panel PC's network address changed, because the panel then makes a new certificate. Compare the fingerprint again and trust it.
- **If you didn't expect it,** press **Back**: someone may be listening in on the connection.

## Host for friends

In a singleplayer world, open the pause menu (Esc). The **Host for friends** button is at the top left.

1. **Choose a port.** 25565 is Minecraft's usual one. Any port from 1024 to 65535 works.
2. **Router forward (UPnP): On** asks your router to forward that port to your PC. Turn it **Off** to forward it yourself.
3. **Allow cheats**, if you want.
4. Press **Open to friends**.

The screen then shows:
- **Home network:** `192.168.x.x:port`, for friends on your Wi-Fi.
- **Internet:** `<your public IP>:port`, for everyone else. The public IP comes from your router, not from an outside website.
- **Copy** buttons for both, and **Remove the router forward now**.

**When you close the world,** the router forward is removed automatically. It's also removed when you quit the game.

### When it can't reach the internet
| The screen says | What to do |
|---|---|
| *No UPnP router found* | Turn on UPnP in your router's settings, or forward TCP `<port>` to your PC by hand. |
| *Another device already uses that port* | Pick a different port. |
| *Your provider shares one public IP (CGNAT)* | Port forwarding can't work on this connection. Use a tunnel mod such as **e4mc**, or host on a server PC running the panel's quick tunnel. |
| *Couldn't open on port …* | Something on your PC already uses that port. Pick another. |

## Privacy and security
- **What's saved:** `config/edx-screen-terminal.json` holds the panel address, your username, the trusted certificate fingerprint and the **session token**. Your **password is never saved**.
- **Certificates:** the mod trusts exactly one certificate per panel. It checks the fingerprint instead of public certificate authorities, so self-made certificates are safe to use.
- **Who it talks to:** only your panel, and (for hosting) your own router. There's no relay server, no analytics and no telemetry.
- **Text from the panel** (console lines, player names) is cleaned before it's drawn. Colour codes, control characters and right-to-left tricks are removed.

## Building it
Each Minecraft version and loader is one Gradle command, run from `mod/`:
```sh
./gradlew -p fabric   -Pmc=1.20.1 build      # Fabric + Quilt jars in fabric/build/libs
./gradlew -p neoforge -Pmc=1.21.1 build      # NeoForge jar in neoforge/build/libs
./gradlew -p fabric   -Pmc=1.20.1 runClient  # a dev client with the mod
```
`mod/versions/<minecraft>.properties` lists every version's Java and dependency versions. The build needs JDKs 17 and the version's own Java (8, 16, 17, 21 or 25).

**How one source fits every version:**
- **The screens are plain Java 8** (`ui/`): the Server Terminal and Host for friends don't call Minecraft at all. They draw through a tiny interface (rectangles and text), so they behave the same everywhere and are unit-tested without the game.
- **One small bridge per version** (`client/`): Minecraft's drawing, keyboard and mouse APIs changed many times between 1.14 and 26.4. `//#if MC >= 1.20` lines (a small preprocessor in `build-logic/`) pick the right code for each version, checked against the real API of every version with `javap`.
- **One entry point per loader** (`fabric/`, `neoforge/`).

**How it's tested on GitHub, for every version and loader (29 builds):**
- **unit tests** on that version's own Java (8 to 25): address checks, certificate fingerprints, safe text, router messages, settings, the text boxes, and every screen drawn at five window sizes
- **an integration test** against a real panel: log in, resume the session, start the server, console, players and TPS, stop, log out
- **an in-game test in a real Minecraft client of that version:** the mod opens the Server Terminal, checks the certificate prompt, logs in to a test panel, starts the test server, sends a command and reads the reply, stops it, opens Host for friends, and takes screenshots of each step
