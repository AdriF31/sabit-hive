---
title: Run as a service
section: Run it
order: 2
summary: Keep the hive running in the background, put it behind nginx with a login, and keep it safe.
---
## Background service

The hive runs as a daemon on Linux (a systemd user unit) or macOS (a launchd agent). It runs as you, because the agents use your logged-in agent CLI.

```bash
make hive-install    # builds, installs, starts, and starts again at login
make hive-status
make hive-logs
make hive-restart    # rebuilds first: git pull && make hive-restart
make hive-uninstall  # removes the service, keeps your settings
```

Settings live in `~/.config/sabit-hive/env`, created on install. Restart after editing. `PATH` is copied from the shell that ran the install, so `kiro-cli` (or `agy`), `go`, `node`, `docker` and `make` must be on it.

| Key | Meaning |
|---|---|
| `HIVE_ADDR` | Listen address, default `127.0.0.1:7777` |
| `HIVE_ARGS` | Extra flags, for example `--no-run` |
| `SWARM_TOKEN` | Access token, required for a non-loopback address |
| `SWARM_RUNNER`, `SWARM_AGY_BIN`, `SWARM_KIRO_BIN` | The agent CLI |
| `SWARM_SMTP_*`, `SWARM_PUBLIC_URL` | Email, see [Email and Telegram](notifications.html) |

The service restarts itself after a crash. Logs are in `~/.local/state/sabit-hive/hive.log` on Linux and `~/Library/Logs/sabit-hive.log` on macOS.

> **Warning** A service started with credits uncapped keeps spending them. Set `maxCredits` first.

> **Note** On Linux the service stops at logout unless lingering is on: `sudo loginctl enable-linger $USER`. The install prints this when it applies. The macOS branch has not been run on a Mac.

## Behind nginx with a login

`infra/nginx/hive.sabitcommunity.org.conf` serves the monitor at a domain over HTTPS with HTTP basic auth, in front of the hive on `127.0.0.1:7777`. The install steps are at the top of the file:

```bash
sudo infra/nginx/htpasswd.sh <username>   # asks for a password (12+ characters), stores only its hash in /etc/nginx/hive.htpasswd
sudo certbot certonly --webroot -w /var/www/certbot -d hive.sabitcommunity.org
sudo cp infra/nginx/hive.sabitcommunity.org.conf /etc/nginx/sites-available/hive.sabitcommunity.org
sudo ln -s ../sites-available/hive.sabitcommunity.org /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
```

Run `htpasswd.sh` again with another name to add a user, or with the same name to change the password.

- The config sends `Host: 127.0.0.1:7777` upstream, because the hive refuses other host names.
- It turns buffering off so the live feed arrives as it happens.
- Everything else is limited to a 1 MB body. The Files tab's `/api/projects/<name>/uploads/` paths have their own location with a 260 MB limit and a 10 minute timeout, so a thesis uploads. If you installed the config earlier, copy it again and reload nginx, or large uploads fail with HTTP 413.

> **Warning** Anyone who logs in can start agents that run shell commands as you. Use a long password and keep the hive itself on loopback.

## Access and safety

- **Network.** The monitor listens on loopback only. To open it to your network, set `SWARM_TOKEN` and pass `--addr 0.0.0.0:7777`. The server refuses a non-loopback address without a token. Put TLS in front of it. Open `/?token=...` once to set a cookie.
- **Writes.** Every write request needs an `X-Swarm` header, and the Host header is checked. Agent output is shown as text only.
- **Permissions.** Agents run headless. Tool access is controlled by each agent's definition and write-scope rules. Force-push, `reset --hard`, `rm -rf` and `sudo` are forbidden for all of them.
- **Credits.** Each run spends quota. Set `maxCredits` and `maxCreditsTotal`.
- **Data.** Each project's event log is `<project>/.swarm/events.jsonl` (git-ignored). Delete that `.swarm/` folder to clear the history. Backlog items and decisions are not affected.

## Other ways to run

| Command | Does |
|---|---|
| `make hive` | Team plus monitor on `127.0.0.1:7777` (plus the Telegram bot if configured) |
| `make hive-monitor` | Monitor only. Reads every project, starts no agents and no bot |
| `make hive-test` | Tests the scheduler and monitor against fake runners. Spends no credits |

Or run the scheduler directly from `tools/swarm`: `go run . --root ../.. --addr 127.0.0.1:7777 [--no-run] [--runner auto|agy|kiro]`.
