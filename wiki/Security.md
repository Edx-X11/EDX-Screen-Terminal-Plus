# Security

The panel can start programs, send console commands and change files, so it's built to be safe on the internet. Here's everything it does, in plain words.

## Logging in
- **No default accounts or passwords.** The first owner needs a **one-time code** printed on the server PC.
- **Passwords are stored as scrypt hashes** (salted, deliberately slow). Nothing reversible is ever written down.
- **Wrong logins:** after 8 failures from one address, that address waits 30 seconds, doubling each time up to an hour. FTP shares the same limit.
- **Unknown usernames take as long as wrong passwords,** so names can't be guessed from timing.
- **Sessions** are random 256-bit tokens in an **HttpOnly, SameSite=Strict, Secure** cookie. They end after 12 hours idle or 7 days at most.

## Every request
- **HTTPS** with your certificate, or a self-made one generated in pure Node.js (no OpenSSL needed).
- **CSRF protection:** every change needs a per-session token, and requests from other websites are refused by an Origin check.
- **Security headers:**
  - a strict **Content-Security-Policy** (only the panel's own scripts and styles; no inline scripts)
  - `X-Frame-Options: DENY` and `nosniff`
  - `no-referrer` and HSTS
- **Roles** are checked on the server for every action. Hiding a button is never the only protection.

## Files
- **Kept inside the server folder:** every path is resolved inside it. `../` and symlinks pointing outside are refused, and so are Windows-reserved names.
- **`.edx-terminal/` is always hidden** from the file manager, FTP, share links and zip downloads. It holds the accounts, certificate key and share list.
- **Safe saving:** files are written via a temporary file and a rename, so a crash never leaves half a file.

## Commands
- **One line only.** Console input with a line break is refused, so nobody can smuggle in a second command.
- **Player names** can't contain spaces or invisible characters, or start with `@`, so "op" can't target `@a`.
- **EssentialsX actions** only accept checked values: durations like `7d`, numbers for money, simple kit and warp names.
- **Only the owner can set a custom start command.**

## Downloads
- **Paper:** SHA-256 checked against PaperMC.
- **Modrinth:** SHA-512 checked against Modrinth.
- **Everything:** https only, with a size limit, and it must be a real jar or zip.
- **Server jar updates:** the old jar is backed up first.

## What it doesn't do
- **No telemetry, analytics, ads or accounts.** It only contacts PaperMC, Fabric, Modrinth, Spiget and Mojang when you use those features, plus your router (UPnP) and Cloudflare (quick tunnel) only if you turn them on.

## Your part
- Use long passwords, and give staff the lowest role they need.
- Keep HTTPS on, and **don't open the panel port to the internet unless you need it.** The quick tunnel is a safer alternative.
- Keep Java, Paper and your plugins up to date.

**Found a problem?** Please open an issue without exploit details first, or contact EDX_X11 privately.
