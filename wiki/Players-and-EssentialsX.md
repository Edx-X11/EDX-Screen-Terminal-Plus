# Players and EssentialsX

## Players page (F3)

- **Online now:** players currently on, worked out from join/leave lines and `list` output.
- **Add or find a player:** type any name and press **Open**, or **Whitelist**.
- **The lists:** whitelist, operators, banned players, banned IPs, and **seen before** (from `usercache.json`). Hover over a row for its UUID.

Click a name to get the player menu:

| Action | Notes |
|---|---|
| Kick, Ban (with reason), Op, De-op, Whitelist, Un-whitelist | |
| Game mode | survival, creative, adventure, spectator |
| **Player size** | Sets the `minecraft:scale` attribute: 0.0625 (tiny) to 16 (giant), 1 is normal |

### Running vs stopped
- **Running:** changes are sent as console commands, so Minecraft updates its own files.
- **Stopped:** the whitelist, ops and bans are edited in the JSON files directly. The player's UUID comes from `usercache.json`, or from Mojang for Java accounts. Bedrock players need the server running, because their UUIDs come from Geyser/Floodgate.

### Odd names
Names are used exactly as written:
- Bedrock players through Geyser/Floodgate, like **`.Steve`**
- names like **`null`**
- long names up to 48 characters

The only names refused are ones that could break or abuse a command: **spaces, invisible characters, and selectors like `@a`**. Without that rule, "op @a" would make everyone an operator.

## EssentialsX

If EssentialsX is installed, the player menu gains these actions:

| Button | Command sent |
|---|---|
| heal, feed | `heal <player>`, `feed <player>` |
| fly, god, vanish | toggles |
| balance, seen, whois | the answer appears in the Console |
| Give money / Take / Set | `eco give/take/set <player> <amount>` |
| Mute (with duration) | `mute <player> 30m reason` |
| Temp-ban | `tempban <player> 7d reason` |
| Give kit | picked from your `plugins/Essentials/kits.yml` |
| Warp | picked from `plugins/Essentials/warps/` |
| Set nickname | `nick <player> <name|off>` |
| Broadcast | (on the page) `broadcast <message>` |

**What the panel checks:**
- **Durations** must look like `30m`, `2h`, `7d` or `1w2d`.
- **Amounts** must be numbers.
- **Kit and warp names** are restricted to simple names.

Nothing typed into these boxes can turn into a different command. For everything else, the [Console](Dashboard-and-Console) autocompletes all of EssentialsX's commands.

**Editing Essentials files** (`kits.yml`, `config.yml`, `motd.txt`, `rules.txt`) is done in **Files**. The editor checks YAML indentation before saving. See [Files and Sharing](Files-and-Sharing).
