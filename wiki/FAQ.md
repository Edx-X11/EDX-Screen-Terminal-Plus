# FAQ

**Is it free?**
Yes. It's free and open source under the MIT licence: use it, change it, share it, even commercially. No ads, no accounts, no telemetry.

**Do I need to install anything?**
- **Windows and Linux x64:** no, Node.js is included in the download.
- **Other systems:** install Node.js 12 or newer.
- **There are no npm packages.**
- **Minecraft itself still needs Java.**

**Does it work with my existing server?**
Yes. Run it from the server folder and it copies your start script's settings. It doesn't change your world, plugins or configs unless you ask it to.

**Paper, Spigot, Purpur, Fabric, vanilla?**
- **Any Java server jar runs.**
- **Downloads** are built in for Paper and Fabric.
- **Plugins** work on Paper, Spigot and Purpur. **Mods** work on Fabric.
- **Forge and NeoForge** run as custom jars, but the mod browser is Fabric-only for now.

**"This server's panel is already open in another window" when I start it?**
The old panel window is still running, for example after you copied new files into the server folder.
- **From 2.1.1:** the new window offers to stop the old one for you (the Minecraft server is saved and stopped safely first), then starts.
- **From an older window:** close it (Ctrl+C in it), and the new window starts by itself as soon as the old one has gone.
- **"Port 25580 is used by another program":** something else has the port; start the panel with `--port 25590`.

**Can several servers run on one PC?**
Yes. Run one panel per server folder, each with its own `--port`.

**Is it safe to put on the internet?**
It's built for it: HTTPS, a lockout after wrong logins, roles, CSRF protection, a strict CSP and a sandboxed file manager. See [Security](Security). If you only need it now and then, the quick tunnel is the simplest safe option.

**Why does my browser warn about the certificate?**
Because the panel makes its own certificate, and browsers only trust certificates from authorities. It's still encrypted. Use a real certificate to remove the warning.

**Can I use it from my phone?**
Yes. The layout adapts to phones and tablets.

**What about Bedrock players?**
They join through Geyser/Floodgate as usual, and their `.Names` work everywhere in the panel.

**Why does it look like that?**
The default E_DX Rose theme matches the EDX Live Weather apps, and switches to Rose Dawn, its light version, when your device is set to light. The panel was inspired by Multicraft and old MS-DOS and early Linux terminals, so those looks are one click away in the theme menu (top bar, or Account > Look and feel): MS-DOS blue, green screen, amber screen, Linux console, and Modern. The console always stays terminal-style.
