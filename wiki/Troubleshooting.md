# Troubleshooting

| Problem | Fix |
|---|---|
| **"Port 25580 is already in use"** | The panel is already running, or something else uses that port. Start it with `--port 25581`. |
| **The browser warns about the certificate** | That's the panel's self-made certificate. Compare the SHA-256 fingerprint the panel printed, then continue. To get rid of the warning, use a real certificate (Settings → Panel & HTTPS). |
| **"Couldn't find java"** | Install Java (Minecraft 26.x needs **Java 25**), or set the full path in Settings → Server start → Java. |
| **"Accept the Minecraft EULA first"** | Settings → Server start → tick *I accept the Minecraft EULA*. |
| **The server crashes on start** | Read the red lines in the Console. The common causes: wrong Java version, not enough memory (`-Xmx`), a broken plugin (turn it off on the Plugins page), or a bad config (the YAML check helps). |
| **Auto-restart paused** | It crashed 3 times in 10 minutes. Fix the cause, then press Start. |
| **"Couldn't reach fill.papermc.io / api.modrinth.com"** | The server PC has no internet, or a firewall is blocking Node.js. |
| **Can't open the panel from another PC** | Use the "Home network" address it prints, and allow the panel through Windows Firewall (private networks). Check `panel.host` isn't `127.0.0.1`. |
| **Friends can't join** | See [Remote Access](Remote-Access). Check port 25565 is forwarded (UPnP or by hand), and that `white-list` is set the way you want. |
| **UPnP: "No UPnP router found"** | Turn UPnP on in your router, or forward ports by hand. It won't work behind CGNAT. |
| **FTP: "This server requires FTPS"** | In FileZilla choose *Require explicit FTP over TLS*. |
| **FTP connects but lists nothing / times out** | Passive ports blocked. Forward 50000-50010 too and set *Passive address* to your public IP (only needed from outside). |
| **Lost the setup code** | It's in `.edx-terminal/SETUP-CODE.txt`, or restart the panel. It's printed again until the owner exists. |
| **Locked out** | `edx-terminal <folder> --reset-password <name>` on the server PC. |
| **"Too many wrong logins"** | Wait the time shown. It's per address, and it resets after a correct login. |
| **A plugin config breaks after saving** | The editor checks YAML first. If you used *Save anyway*, open the file again and press *Check YAML*. |
| **Windows 7: the panel won't start** | Use the `windows7` download (Node 13.14). Newer Node versions don't run on Windows 7. |
| **OpenBSD: `node: not found`** | `doas pkg_add node`. |

**Still stuck?** Open an issue with the console lines and the panel's window output. Remove any passwords first.
