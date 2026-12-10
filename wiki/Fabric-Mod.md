# Fabric Mod

**EDX Screen Terminal for Fabric** is a client mod for Minecraft 26.3 that brings the panel into the game. Its source is in [`fabric-mod/`](https://github.com/Edx-X11/webterminal-concept/tree/main/fabric-mod).

## Manage your server from inside Minecraft
Press **J** (changeable in Options → Controls) to open the **Server Terminal** screen. Log in to your E_DX SCREEN TERMINAL PLUS panel, and it shows:
- the server state, with **Start / Stop / Restart**
- the **live console**, with a command box
- **players**, and TPS / MSPT

It uses the same accounts, roles and HTTPS as the web panel, so nothing new is exposed.

## Host your world for friends
The mod adds **Host for friends** to the pause menu in singleplayer:
1. It opens the world to LAN on a port you choose.
2. It asks your router to forward that port (**UPnP**) and finds your **public IP** from the router.
3. It shows the address friends type, with a **Copy** button.

When you close the world, the port is closed again.

**If UPnP isn't available** (it's turned off on the router, or you're behind CGNAT), the screen says so and suggests a tunnel service. Mods like e4mc solve that case with their own relay servers.

## Install
1. Install **Fabric Loader** and **Fabric API** for 26.3.
2. Put `edx-screen-terminal-fabric-<version>.jar` in `.minecraft/mods`.

## Privacy
- **Your panel login** is stored on your PC in `config/edx-screen-terminal.json`. The session token is saved, not your password.
- **Hosting** talks only to your own router (UPnP). There's no outside relay.
