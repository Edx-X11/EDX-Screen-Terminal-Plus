# First Run

## What happens

When the panel starts for a server the first time, it:
1. **Reads your start script** (`start.bat`, `start1.bat`, `start.sh`, and so on) and copies the java command: the jar name, `-Xms`/`-Xmx` memory, JVM flags such as Aikar's, and server arguments.
2. **Picks a title** from the `motd` in `server.properties`, with colour codes removed.
3. **Makes `edx-terminal.json`** (settings) and **`.edx-terminal/`** (private data) in the server folder.
4. **Makes an HTTPS certificate** for the panel.
5. **Prints a one-time setup code**, for example:

```
  █ FIRST RUN █  Create your owner account in the browser with this one-time code:

        3F9A01BC
```

The code is also saved in `.edx-terminal/SETUP-CODE.txt` until you use it.

## Create the owner account

1. Open the address it printed: `https://localhost:25580/` on the same PC.
2. **Your browser warns about the certificate.** It's the panel's own self-made certificate. Compare the SHA-256 fingerprint it printed, then continue (in Chrome/Edge: *Advanced → Continue*).
3. Enter the setup code, a username and a password of **10 or more characters**.

**Why a code?** So nobody else on your network, or the internet, can grab the owner account before you do.

## Then

1. **Dashboard → Start.** Watch it boot in the **Console** (F2).
2. **The EULA.** If the panel says to accept it, go to **Settings → Server start → I accept the Minecraft EULA**.
3. **Java.** If it says Java wasn't found, set the full path to `java.exe` in **Settings → Server start** (Minecraft 26.x needs Java 25).
4. **More accounts.** Add accounts for your staff under **Users** (see [Users and Roles](Users-and-Roles)).

## Locked out?

On the server PC, run:

```sh
edx-terminal /path/to/server --reset-password YourName
```

It prints a new random password. Log in, then change it under **My Account**.
