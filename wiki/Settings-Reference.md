# Settings Reference

Settings live in **`edx-terminal.json`** in the server folder. Change them in the panel's **Settings** page. You can also edit the file by hand while the panel is **stopped**.

```json
{
  "panel": {
    "host": "0.0.0.0",          // 127.0.0.1 = this PC only
    "port": 25580,
    "https": true,
    "tlsCert": "", "tlsKey": "",  // your own certificate (PEM files), optional
    "publicHost": "",           // a domain or IP added to the self-made certificate
    "openBrowser": true,
    "theme": "edx",             // edx, dos, green, amber, tty, modern
    "title": "My Server"
  },
  "server": {
    "jar": "paper.jar",
    "java": "java",             // or a full path to java / java.exe
    "memoryMin": "2G", "memoryMax": "4G",
    "jvmArgs": ["-XX:+UseG1GC", "..."],
    "serverArgs": ["--nogui"],
    "command": null,            // owner only: a full custom command line as a list
    "autoStart": false,
    "autoRestart": true,
    "stopTimeoutSeconds": 60
  },
  "ftp": {
    "enabled": false, "host": "0.0.0.0", "port": 2121,
    "passivePortMin": 50000, "passivePortMax": 50010,
    "passiveAddress": "",       // your public IP, for FTP from the internet
    "requireTls": true
  },
  "share": { "enabled": true, "defaultHours": 24 },
  "updates": {
    "channel": "release",       // release (recommended), main (every change) or off
    "auto": true,               // install by itself once the server has been stopped for 2 minutes
    "checkHours": 6
  },
  "backups": {
    "folder": "backups",
    "keep": 10,                 // manual backups to keep
    "auto": {
      "enabled": true,
      "hours": 10,              // 5, 10, 24 or any whole number 1-168
      "what": "world",          // world or full
      "keep": 10,               // automatic backups to keep
      "onlyWhenUsed": true      // skip if the server wasn't started since the last one
    }
  },
  "network": { "upnp": false, "upnpGamePort": true, "upnpPanel": false, "upnpFtp": false },
  "plugins": { "defaultSource": "modrinth" },
  "schedules": []
}
```

## Private folder: `.edx-terminal/`

| File | What |
|---|---|
| `users.json` | accounts (scrypt hashes) |
| `shares.json` | share links |
| `audit.log` | activity log |
| `tls/` | the self-made certificate and its key |
| `jar-backups/`, `plugin-backups/` | previous server jars and removed or updated plugins |
| `downloads/` | temporary downloads |
| `bin/` | put `cloudflared` here, if it isn't on your PATH |
| `SETUP-CODE.txt` | only until the owner account exists |

**Back this folder up too** if you move the server. It holds your accounts.
