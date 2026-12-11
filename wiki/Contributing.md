# Contributing

Bug reports, ideas and pull requests are welcome.

## Ground rules
- **No npm dependencies.** Everything uses Node's built-in modules, so it runs anywhere with no installs.
- **Node 12 compatible.** No `?.`, `??`, `replaceAll`, `fs.rm`, `fetch` or `node:` imports. `test/compat.test.js` checks this, and CI runs the tests on Node 12 and 13.14.
- **No inline scripts or styles** in the page. The Content-Security-Policy blocks them.
- **Plain, friendly wording** in anything users see.
- **Treat everything from the network as untrusted:** paths go through `Files.resolve`, console input through `checkCommand`, names through `checkPlayerName`.

## Layout

```
bin/edx-terminal.js   launcher and command line
lib/app.js            web server and API routes
lib/procman.js        runs the Minecraft server, parses its console
lib/auth.js           accounts, sessions, lockout
lib/files.js          sandboxed file access
lib/ftp.js            FTP/FTPS server
lib/share.js          share links
lib/plugins.js        Modrinth, Spiget, datapacks, update checks
lib/software.js       Paper and Fabric downloads
lib/commands.js       command catalog, EssentialsX actions, YAML check
lib/backups.js, schedule.js, network.js (UPnP, tunnel), tls.js, zip.js, props.js, players.js, net.js, web.js
public/               the web panel (index.html, app.js, style.css)
test/                 tests (node test/run.js) and a pretend Paper server
wiki/                 this wiki (published by .github/workflows/wiki.yml)
mod/                  the in-game mod (Fabric, Quilt, NeoForge; Minecraft 1.14.4 to 26.4)
```

## Testing

```sh
node test/run.js           # everything
node test/run.js e2e       # just the end-to-end tests
```

The end-to-end tests start a real panel and a pretend Paper server (`test/fake-paper.js`), then go through setup, the console, players, files, sharing, FTPS (if `curl` is installed), backups and roles.

## The website and demo
The GitHub Pages site is built by `node tools/build-site.js _site`:
- the project page comes from `site/index.html` and `site/landing.css`
- the screenshots come from `docs/screenshots/`
- `demo/` is the real `public/` panel, with `site/demo-api.js` in front of it

`demo-api.js` answers the panel's `/api/...` calls with a pretend Paper server, files, players and plugins that live in the browser tab. **When you add an API route, add a matching one to `demo-api.js`**, or that page shows "That part isn't in the demo." Before each publish, `node tools/check-site.js _site` clicks through the demo in a real browser, at desktop and phone sizes, and fails on any error.
