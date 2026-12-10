# Fabric Mod

**E_DX SCREEN TERMINAL PLUS for Fabric** is a client mod for **Minecraft 26.3** that brings the panel into the game. Its source is in [`fabric-mod/`](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/tree/main/fabric-mod), under the same MIT licence.

It does two things:
1. **Server Terminal (J):** run your panel's server from inside Minecraft.
2. **Host for friends:** open your singleplayer world to friends, with the router set up for you.

Both use the E_DX rose colours, the same as the panel and the EDX Live Weather apps.

![Server Terminal](https://raw.githubusercontent.com/Edx-X11/EDX-Screen-Terminal-Plus/main/docs/screenshots/mod-terminal.png)

## Install
1. Install **Fabric Loader 0.20.1 or newer** for Minecraft 26.3, and **Fabric API**.
2. Put `edx-screen-terminal-fabric-<version>.jar` in `.minecraft/mods`. Get it from the release, or from the **Fabric mod** workflow's artifacts on GitHub.
3. Minecraft 26.x needs **Java 25** (the official launcher includes it).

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
```sh
cd fabric-mod
./gradlew build            # jar in build/libs, runs the unit tests
./gradlew runClient        # a dev client with the mod
./gradlew runClientGameTest   # the in-game test (needs a display, or xvfb-run on Linux)
```
It needs **Java 25**. The project uses Gradle 9.8, Fabric Loom 1.19, Loader 0.20.1 and Fabric API 0.166.2+26.3. Minecraft 26.x is unobfuscated (Mojang names), so there are no mappings.

**How it's tested on GitHub:**
- **unit tests:** address checks, certificate fingerprints, safe text, router messages and settings
- **an integration test** against a real panel: log in, resume the session, start the server, the console, players and TPS, stop, log out
- **an in-game test:** a real Minecraft client opens the Server Terminal, logs in to a test panel, sends a command, opens a world, checks the pause-menu button, hosts the world on a chosen port, and saves screenshots of every step
