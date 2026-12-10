# FTP

A built-in FTP server for the server folder. Handy for big uploads with FileZilla or WinSCP.

## Turn it on

1. **Settings → FTP →** tick **Run the FTP server**.
2. **Port:** 2121 by default. **Passive ports:** 50000-50010.
3. **Require FTPS** is on by default and strongly recommended: it encrypts passwords and files.
4. **Users → Edit →** tick **Can use FTP** for each account that should use it.

## Connect with FileZilla

| Field | Value |
|---|---|
| Protocol | FTP |
| Encryption | **Require explicit FTP over TLS** |
| Host | the server PC's address (e.g. `192.168.1.20`) |
| Port | 2121 |
| User / password | your panel account |
| Transfer mode | Passive (the default) |

**The first time,** FileZilla asks you to trust the certificate. It's the panel's own: compare the SHA-256 shown in **Settings → Panel & HTTPS**.

## Permissions

| Role | FTP access |
|---|---|
| Owner, Admin | read and write |
| Moderator | read only (downloads) |
| Viewer | no file access, so no FTP |

## From the internet

1. Forward the FTP port **and** the passive range (50000-50010), or use **Remote Access → UPnP** with FTP ticked.
2. Set **Passive address** (Settings → FTP) to your **public IP**, so clients outside can make data connections.

## Notes

- **Passive mode only.** Active mode rarely works through home routers.
- **Data connections must come from the same IP** as the login, which blocks FTP-bounce tricks.
- **Wrong passwords** count towards the same lockout as the web login.
