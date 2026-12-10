# Files and Sharing

## File manager (F4)

- **Browse** the server folder. Click a folder to open it, or the path at the top to go back up.
- **Open a text file** (`.yml`, `.json`, `.properties`, `.txt`, `.mcfunction`…) to edit it. **Ctrl+S** saves.
- **Upload:** drag files onto the drop area, or use *pick files*. Big files stream straight to disk (up to 8 GB each).
- **Download** a file, or **Download folder as .zip** for any folder, even a whole world.
- **New folder, New file, Rename/move** (type a new path), **Delete**.

### YAML check
When you save a `.yml` file, the panel checks it first. It catches:
- **tabs** (YAML only allows spaces)
- **indentation that doesn't line up**, the most common way plugin configs break
- **unclosed quotes**

For example, this `kits.yml` is broken: `tools:` uses 2 spaces but `serverguide:` above it uses 3.

```yaml
kits:
   serverguide:
    delay: 10
  tools:        # <- line 4: doesn't line up
```

The panel says **"Line 4: The indentation (2 spaces) doesn't line up with the lines above it."** and doesn't save until you fix it. **Save anyway** overrides the check if you're sure.

### What you can't reach
- **Outside the server folder:** anything outside it is refused, including `../` tricks and symlinks that point outside.
- **The panel's private folder:** `.edx-terminal/` (accounts, certificate, share links) never shows up, in the file manager, FTP or share links.

## Share links (HTTP file sharing)

**Share** on any file or folder makes a secret link like `https://your-server:25580/s/Kx9…/`:
- **No login needed** to open it. It's like a cloud share link.
- **A shared folder** shows a simple listing, plus **Download everything as .zip**.
- **You choose the limits:** how long it lasts (1 hour, 1 day, 1 week, 30 days, or never) and an optional download limit.
- **See or delete links** on the **Share Links** page.

**For friends outside your home network,** the panel must be reachable from the internet. See [Remote Access](Remote-Access).

**Turn sharing off completely** in **Settings → Backups & sharing**.
