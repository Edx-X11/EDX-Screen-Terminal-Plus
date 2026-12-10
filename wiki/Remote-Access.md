# Remote Access

How friends, and you, reach things from outside your home.

## For Minecraft players

Players connect to **your public IP**, port **25565** by default. Your router has to send that port to the server PC.

### Option 1: UPnP (automatic)
1. Open **Remote Access → Find my router**. It finds your router and shows your **public IP**, read from the router itself.
2. Tick **Minecraft**, then **Open these ports**.
3. Players join with `your.public.ip`, adding `:port` if it isn't 25565.

**Notes:**
- **UPnP must be on** in your router's settings; most home routers have it on.
- **Ports close again** when the panel stops, or when you press **Close them**.
- **It doesn't work** behind "CGNAT" (some mobile and fibre providers), or if the server PC isn't on the router's own network.

### Option 2: forward the port by hand
In your router's settings (often under *Port forwarding*, *Virtual server* or *NAT*), forward **TCP 25565** to the server PC's home IP. The panel shows that IP on the Dashboard.

### Option 3: a tunnel service
If you can't change router settings, a tunnel service gives players an address without port forwarding. [playit.gg](https://playit.gg/) is popular for Minecraft.

## For the panel

### Quick tunnel (no port forwarding)
1. Install **cloudflared** (free) from Cloudflare's website, or put the program in `.edx-terminal/bin/`.
2. **Remote Access → Start quick tunnel.**
3. After a few seconds you get an address like `https://random-words.trycloudflare.com`. Open it anywhere.

**What to know:**
- **No account needed.** The address changes each time you start it.
- **It's encrypted and goes through Cloudflare.** Your login still protects the panel.
- **It's for the panel only,** not for Minecraft players.

### Forward the panel port
Tick **This panel** under UPnP, or forward port **25580** by hand. Then open `https://your.public.ip:25580/`.

**Before you do:**
- **HTTPS stays on.** Don't turn it off for internet access.
- **Use strong passwords.** Wrong logins are locked out, but a long password is your real protection.
- **Put a real domain in the certificate.** Set **Settings → Panel & HTTPS → Public address**, or give it a real certificate (for example from Let's Encrypt via certbot) under *Your own certificate*.

## Like e4mc and Essential?

Mods like e4mc and Essential host a **singleplayer** world for friends through their own relay servers. This panel is for **dedicated servers**, so it uses standard methods you control: UPnP, port forwarding and tunnels. For hosting from inside the game, see the [Fabric Mod](Fabric-Mod).
