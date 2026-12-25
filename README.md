# Gantt Box

A task planner and Gantt chart.

```
web/      — web server on plain Node.js + Electron shell (desktop/Windows)
data/     — SQLite database on the server (outside git; backup = copying the file)
```

![Gantt Box interface](web/docs/screenshot.png)

No runtime dependencies, no build step: the server runs on built-in Node.js
modules (`node:http`, `node:sqlite`).

## Web: quick start

Requires Node.js 22+ (tested on 26, uses the built-in `node:sqlite` module).
The server needs no dependencies at all — it starts without `npm install`:

```bash
npm start        # from the repository root; equivalent: cd web && node server.cjs
```

The UI opens at `http://localhost:8090`.

## Web: configuration (`web/.env`)

```bash
cp web/.env.example web/.env   # adjust port and database path if needed
```

| Variable | Default | Description |
|---|---|---|
| `GANTT_BOX_HOST` | `127.0.0.1` | address to listen on |
| `GANTT_BOX_PORT` | `8090` | HTTP server port |
| `GANTT_BOX_DATA` | `./data` | directory with the `gantt-box.db` database |
| `GANTT_BOX_USER`, `GANTT_BOX_PASSWORD` | — | if both are set, HTTP Basic is enabled |

> By default the server only listens on localhost. The server is not protected
> from external access by itself: keep the port closed (firewall/reverse proxy)
> or enable authentication.

## Web: systemd service

```ini
# /etc/systemd/system/gantt-box.service
[Unit]
Description=Gantt Box task planner
After=network.target

[Service]
Type=simple
EnvironmentFile=/opt/gantt-box/web/.env
WorkingDirectory=/opt/gantt-box/web
ExecStart=/usr/bin/node server.cjs
Restart=always

[Install]
WantedBy=multi-user.target
```

## Web: checks and Electron

```bash
npm run smoke            # from the root: web server and API on a temporary database, port 8199
```

Electron (optional, only for desktop and Windows packaging):

```bash
cd web
npm install --ignore-scripts
npm run install:electron
npm start                # desktop (or from the root: npm run desktop)
npm run package:win      # Windows artifact (web/dist/)
```

## What is where

- `web/server.cjs` — HTTP server: static files from `web/renderer/`, `/api/*`, Basic auth.
- `web/lib/core.cjs` — database schema, SQLite and the whole API (`handleApi`); the shared
  core for the web server and Electron.
- `web/main.js`, `web/preload.cjs`, `web/renderer/bridge.js` — Electron shell and API bridges.
- `web/renderer/` — HTML, CSS and the client-side Gantt chart logic.
- `web/docs/style-guide.md` — Catppuccin Mocha theme rules (design reference).

## License

MIT — see [LICENSE](LICENSE).