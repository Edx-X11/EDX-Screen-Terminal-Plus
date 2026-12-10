# Command Line

```
edx-terminal [server folder] [options]
```

| Option | What |
|---|---|
| *(folder)* | The Minecraft server folder. Without one, it uses the current folder, or asks. |
| `--port N` | Panel port (default 25580) |
| `--host IP` | Listen address: `127.0.0.1` for this PC only, `0.0.0.0` for all networks |
| `--no-https` | Plain HTTP. Only for testing on this PC. |
| `--no-open` | Don't open a browser (for services) |
| `--app` | Open the panel in its own app window (Edge, Chrome or Chromium) |
| `--connect URL` | Just open a **remote** panel as an app window |
| `--reset-password NAME` | Make a new random password for NAME (creates an owner if NAME doesn't exist) |
| `--make-launcher` | Put a double-click launcher in the server folder |
| `--version`, `--help` | |

**Stopping:** press **Ctrl+C** once and the panel stops a running Minecraft server cleanly first. Press it twice to force.

## Launchers in the download

| File | What |
|---|---|
| `EDX Screen Terminal Plus.cmd` | Windows: starts the panel in an app window, and asks for the server folder |
| `Connect to a Panel.cmd` | Windows: opens another PC's panel as an app |
| `edx-screen-terminal.sh` | Linux, BSD, macOS |

**The bundled Node.js** in `node/` is used when it's there; otherwise the installed `node` is used.
