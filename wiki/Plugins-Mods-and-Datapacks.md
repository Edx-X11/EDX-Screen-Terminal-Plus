# Plugins, Mods and Datapacks

## Find and install (F5)

1. **Get from:** pick **Modrinth** or **SpigotMC**. Your choice is remembered, and the default is set in Settings.
2. **Type:** **Plugins** (on a Paper server), **Mods** (on a Fabric server) or **Datapacks**.
3. **Search** and sort by best match, downloads, recently updated or newest. Results are filtered to your Minecraft version; tick *Show all Minecraft versions* to see everything.
4. **Install** puts it in `plugins/` (or `mods/`), or in `<world>/datapacks/` for datapacks.

### Modrinth
- **The right version:** picks the newest release for your loader and Minecraft version.
- **Checked download:** each file is checked against Modrinth's **SHA-512** hash before it's saved.

### SpigotMC (through the Spiget API)
- **Free plugins download directly.**
- **Paid plugins and externally hosted ones** can't be downloaded automatically. The panel gives you the link: download it yourself, then upload it in Files.
- **Files are checked to be a real `.jar`,** not a web page.

## Installed list

- **Details:** name, version and description, read from each jar's `plugin.yml`, `paper-plugin.yml` or `fabric.mod.json`.
- **Turn off / on:** renames the jar to `.jar.disabled` and back. Restart the server to apply.
- **Remove:** moves the jar to `.edx-terminal/plugin-backups/`, so you can put it back.
- **Check for updates:** asks Modrinth which of your jars it recognises (by SHA-1) and whether there's a newer version for your Minecraft version. Click **Update** to swap it; the old jar is kept as a backup. Jars from other sites show as "not from Modrinth".

## Datapacks

- **The list:** every pack in `<world>/datapacks/`, with its description.
- **Old pack.mcmeta warning:** if a pack only uses the old `pack_format` fields, the list warns you. Since Minecraft 1.21.9, packs should declare `min_format` and `max_format`. The note tells you the exact values to add, for example `"min_format": 48, "max_format": 200`.
- **Loading changes:** after adding or changing a datapack, run `/reload` in the console.

### New datapack
Builds this layout, with the format number **read from your server jar** (121.0 for Minecraft 26.3):

```
<world>/datapacks/My Pack/
├── pack.mcmeta              { "pack": { "description": …, "min_format": [121, 0], "max_format": [121, 0] } }
└── data/
    ├── my_pack/
    │   ├── function/
    │   │   ├── load.mcfunction
    │   │   └── tick.mcfunction
    │   ├── advancement/
    │   ├── recipe/
    │   └── loot_table/
    └── minecraft/
        └── tags/
            └── function/
                ├── load.json   { "values": ["my_pack:load"] }
                └── tick.json   { "values": ["my_pack:tick"] }
```

- **Folder names are singular** (`function/`, not `functions/`), as required since 1.21.
- **`pack_format` is left out**, because 1.21.9+ packs mustn't include it alongside the new fields.
