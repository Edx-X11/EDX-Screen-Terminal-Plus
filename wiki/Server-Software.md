# Server Software

**Server Software (F6)** shows what you're running, worked out from the jar itself:
- the type (Paper, Fabric or vanilla)
- the Minecraft version
- the Java version it needs
- the datapack format

## Paper
1. **Pick a Minecraft version,** then **Show builds**.
2. **Read the list.** Each build shows its channel (STABLE / BETA / ALPHA) and recent changes.
3. **Install** downloads it from PaperMC's Fill v3 API and checks its **SHA-256**.

## Fabric
Pick a version and press **Install Fabric**. It downloads Fabric's server launcher with the newest stable loader. On a Fabric server, the Plugins page switches to **mods**.

## What installing does
- **The server must be stopped,** because Windows locks a running jar.
- **The new jar keeps your current jar's name** (for example `myserver.jar`), so your own start scripts keep working.
- **The old jar is backed up** to `.edx-terminal/jar-backups/`.

## Java
- **The java command** is set under **Settings → Server start → Java**.
- **Version needed:** Minecraft 26.x needs **Java 25**, and Software shows what the jar needs.
- **Several Java versions installed?** Point it at the full path, for example `C:\Program Files\Eclipse Adoptium\jdk-25\bin\java.exe`.
