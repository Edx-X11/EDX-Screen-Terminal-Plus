# Installing

## Pick a download

From the [latest release](https://github.com/Edx-X11/EDX-Screen-Terminal-Plus/releases/latest):

| Your system | Download | Node.js |
|---|---|---|
| Windows 10 / 11 (64-bit) | `EDX-Screen-Terminal-Plus-<version>-windows.zip` | included |
| Windows 7 / 8 / 8.1 (64-bit) | `EDX-Screen-Terminal-Plus-<version>-windows7.zip` | included (13.14, the last version for Windows 7) |
| Linux x64 | `EDX-Screen-Terminal-Plus-<version>-linux-x64.tar.gz` | included |
| OpenBSD, FreeBSD, macOS, Raspberry Pi and other ARM | `EDX-Screen-Terminal-Plus-<version>-any-os.tar.gz` | install Node.js 12 or newer first |

Check a download against `SHA256SUMS` if you like:
- **Windows:** `Get-FileHash file.zip`
- **Linux / BSD:** `sha256sum file.tar.gz`

## Windows

1. Unzip it anywhere, for example `C:\EDX Screen Terminal`. It doesn't have to be in the server folder.
2. Double-click **`EDX Screen Terminal Plus.cmd`**.
3. It asks which server folder to run. **Drag the folder into the window** and press Enter.
4. The panel opens in its own window. Carry on with [First Run](First-Run).

**Want a launcher in the server folder?** Run this once:

```bat
node\node.exe bin\edx-terminal.js "D:\My Server" --make-launcher
```

That writes **`EDX Screen Terminal Plus.cmd`** into the server folder. Double-click that from now on.

**Windows Firewall** asks the first time whether the panel can use the network. Allow **private networks** to reach it from other devices at home. Allow public networks only if you really need to.

### Windows 7 notes
- **The panel works on Windows 7** with the `windows7` download.
- **Minecraft 26.x needs Java 25,** and Java 25 doesn't run on Windows 7. So on Windows 7 you can run the panel for an older Minecraft version, or run the panel on Windows 7 while the server runs on a newer PC. You can't run a 26.x server on Windows 7 itself.
- **Use a recent browser.** The last Chrome or Edge versions for Windows 7, or Firefox ESR, all work. Internet Explorer does not.

## Linux

```sh
tar -xzf EDX-Screen-Terminal-Plus-<version>-linux-x64.tar.gz
cd EDX-Screen-Terminal-Plus-<version>-linux-x64
./edx-screen-terminal.sh /srv/minecraft
```

### Run it as a service (systemd)

```ini
# /etc/systemd/system/edx-terminal.service
[Unit]
Description=E_DX SCREEN TERMINAL PLUS
After=network-online.target

[Service]
User=minecraft
WorkingDirectory=/srv/minecraft
ExecStart=/opt/edx-terminal/edx-screen-terminal.sh /srv/minecraft --no-open
Restart=on-failure
KillSignal=SIGINT
TimeoutStopSec=120

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now edx-terminal
journalctl -u edx-terminal -f   # see the address and setup code
```

`KillSignal=SIGINT` gives the panel time to stop Minecraft cleanly before it exits.

## OpenBSD

```sh
doas pkg_add node
tar -xzf EDX-Screen-Terminal-Plus-<version>-any-os.tar.gz
cd EDX-Screen-Terminal-Plus-<version>-any-os
./edx-screen-terminal.sh /home/minecraft/server --no-open
```

For Java, `doas pkg_add jdk` installs OpenJDK. Check that its version is new enough for your Minecraft version.

**Running at boot:** add this to `/etc/rc.local`:

```sh
su -l minecraft -c '/home/minecraft/edx/edx-screen-terminal.sh /home/minecraft/server --no-open >/home/minecraft/edx.log 2>&1 &'
```

## From source

```sh
git clone https://github.com/Edx-X11/EDX-Screen-Terminal-Plus.git
node EDX-Screen-Terminal-Plus/bin/edx-terminal.js /path/to/server
```

There's nothing to `npm install`: it has no dependencies.

## Updating

**Stop the panel, then replace the program folder** with the new version. All your settings live in your **server** folder (`edx-terminal.json` and `.edx-terminal/`), so they're kept.
