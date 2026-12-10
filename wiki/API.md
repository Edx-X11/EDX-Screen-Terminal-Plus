# API

The panel's web page uses a JSON API, and you can use it too: for scripts, bots, or the [Fabric Mod](Fabric-Mod).

## Logging in

```http
POST /api/login        {"username":"Matt","password":"..."}
→ 200 {"ok":true,"me":{"user":{...},"csrf":"<token>"}}   + Set-Cookie: edxsid=...
```

- **Send the `edxsid` cookie** with every request.
- **Send `X-CSRF-Token: <token>`** with every POST, PUT or DELETE.
- **Errors** come back as `{"error":"message"}` with a 4xx/5xx status.

## Endpoints

| Method and path | Permission | What |
|---|---|---|
| `GET /api/state` | none | product, version, whether setup is needed, logged-in user |
| `GET /api/status` | status | server state, players, TPS/MSPT, RAM/CPU, software, ports |
| `POST /api/power` `{action: start/stop/restart/kill}` | power | |
| `POST /api/perf` | console.send | asks the server for TPS (and MSPT on Paper) |
| `GET /api/console?after=N` | console.view | console lines after line N |
| `GET /api/console/stream` | console.view | **Server-Sent Events**: `history`, `line`, `state`, `players`, `perf` |
| `POST /api/console` `{command}` | console.send | |
| `GET /api/commands` | console.view | command catalog, plus EssentialsX kits and warps |
| `GET /api/players` / `POST /api/players` `{action, name, ...}` | status / players | actions: whitelist-add/remove/on/off, op, deop, kick, ban, pardon, ban-ip, pardon-ip, scale, gamemode, list |
| `POST /api/players/essentials` `{action, name, args}` | players | heal, feed, fly, god, vanish, mute, tempban, eco-give/take/set, balance, seen, whois, kit, warp, nick, broadcast |
| `GET/PUT /api/properties` | settings | server.properties (secrets hidden) |
| `GET/PUT /api/settings` | settings | panel settings and EULA |
| `GET /api/files?path=` · `GET /api/files/read` · `PUT /api/files/write` · `PUT /api/files/upload?dir=&name=` (raw body) · `GET /api/files/download` · `GET /api/files/zip` · `POST /api/files/mkdir/rename/delete` · `POST /api/files/lint` | files.read / files.write | |
| `GET/POST /api/shares`, `DELETE /api/shares/:id` | shares | |
| `GET /api/software`, `/api/software/paper[?version=]`, `/api/software/fabric`, `POST /api/software/install` | paper | |
| `GET /api/plugins`, `/api/plugins/search?source=&type=&q=`, `POST /api/plugins/install`, `GET /api/plugins/updates`, `POST /api/plugins/update/toggle/remove`, `POST /api/datapacks/create` | plugins | |
| `GET/POST /api/backups`, `DELETE /api/backups/:file` | backups | `GET` also returns `auto`: settings, presets, last and next |
| `PUT /api/backups/auto` | backups | `{enabled, hours, what, keep, onlyWhenUsed}` |
| `POST /api/eula` | settings | `{accept: true}` writes `eula=true`. `GET /api/status` has `eula: {accepted, needed, folder}` |
| `GET/PUT /api/schedules` | schedules | |
| `GET/POST /api/users`, `PUT/DELETE /api/users/:name`, `GET /api/audit` | users | |
| `GET /api/network`, `POST /api/network/upnp`, `POST /api/network/tunnel` | network | |
| `GET /s/:id/...` | none | public share links |

## Example (curl)

```sh
H=https://localhost:25580
curl -sk -c jar -H 'Content-Type: application/json' -d '{"username":"Matt","password":"..."}' $H/api/login
CSRF=$(curl -sk -b jar $H/api/me | sed 's/.*"csrf":"\([^"]*\)".*/\1/')
curl -sk -b jar -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d '{"command":"say Hello from the API"}' $H/api/console
```
