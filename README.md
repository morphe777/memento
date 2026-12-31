# Mémento

A personal steering tool: objectives, projects, mental load and, since 1.3, lived **experiences** (souvenirs with
photos, places and people) or experiences to live (wishes). Single user, self-hosted. The interface is in French.

## Architecture

| Folder | Role |
| --- | --- |
| `packages/domain` | **All the business logic** (RB-xx rules, Monday engine, reports, services) + shared Zod schemas |
| `packages/db` | Drizzle schema (SQLite), migrations, client |
| `apps/api` | Fastify REST API `/api/v1` (OpenAPI: `/api/v1/openapi.json`), also serves the built front end |
| `apps/web` | React + Vite + TanStack Router / Query + Tailwind front end (no business rule) |
| `apps/worker` | Scheduled jobs, Paris time: Monday proposal, frozen reports, evening recap, nightly backup; calls `packages/domain` directly |
| `apps/mcp` | MCP server (Streamable HTTP), each tool = one API call with the caller's token |

Ports: API + front end **4500**, Vite dev 4501, MCP 4502.

## Requirements

Node.js 24 LTS and pnpm 12 (`corepack enable` or `npm install -g pnpm@12`).

## Getting started

```bash
cp .env.example .env          # then adapt it (never committed)
pnpm install
pnpm db:migrate && pnpm db:seed   # empty database: 8 domains, groups, settings
pnpm user:set-password <login>    # creates the web account (no default password)
pnpm build                        # builds the front end
pnpm start                        # API + front end on http://<host>:4500
pnpm worker                       # scheduled jobs (another terminal)
pnpm mcp                          # MCP server (another terminal)
```

Development with reload: `pnpm dev` (API in watch mode + Vite on 4501, which relays `/api` to 4500).

### Demo data

`pnpm db:demo` loads fictional data: 2 weeks of history, a validated plan, weekly reports. The command refuses to run
if the database already holds projects. To start over: stop the services, `rm data/memento.db*`, then `pnpm db:seed`.

## AI access (API and MCP)

The contract read by the AI: [`docs/api/guide-ia.md`](docs/api/guide-ia.md) (in French: rules, formats, recipes; also
served by `GET /api/v1/guide` and the MCP tool `get_guide`).

1. Create a token: Configuration › Sécurité, or `pnpm token:create claude read_write`. The secret is shown only once
   and only its hash is stored.
2. API: `Authorization: Bearer mem_…`
3. MCP: URL `http://<host>:4502/mcp`, same header `Authorization: Bearer mem_…`. Each agent uses **its own** token,
   which gives it its name in the journal (`ai:<name>`) and in « À revoir ».

What a token may call is set by **one single list**, `apps/api/src/access.ts` (D-123); every other route is for the
interface only (403 `USER_ONLY`):

- **read** token: the reads of the list, plus two POST routes that write nothing (`/plan/preview`, `/tasks/parse`);
- **read-write** token: the whole list, deletions included (D-60; the deleted content is kept in the journal);
- **capture** token (the iPhone Shortcut, D-168): only sending photos, links and places (`POST /captures`,
  `POST /captures/test`, `POST /souvenirs/{id}/photos`);
- **never for a token**: settings (even reading them), tokens, account, import, export, purge, the configuration and
  the AI assistants of the interface, notifications (Telegram, push), writing domains and groups, generating a report
  and « Marquer comme revu ».

## Quality

```bash
pnpm check        # lint (Biome) + types + tests (Vitest)
pnpm test:dates   # the suite on other dates (2027-01-01, 2026-11-30 23:30 UTC) and in a random order
pnpm test:e2e     # build, then the browser scenarios (Playwright) on a throw-away database
```

The GitHub CI (`.github/workflows/ci.yml`) blocks on a failure of lint, types, tests or `pnpm audit` (high level), and
checks that the image holds neither data nor test tools. The image scan (Trivy) warns without blocking (D-136).

## Docker deployment (production)

One image `morphe777/memento` (Docker Hub), three containers: `memento` (API + interface, port 4500),
`memento-worker` (scheduled jobs) and `memento-mcp` (MCP server, port 4502). Data: a bind of the host folder
`MEMENTO_DATA_DIR` (required) → `/data` (database `memento.db`, photos of the souvenirs in `photos/`, map tiles cache
in `cache/`).

### 1. Publish a version

1. Version in the root `package.json` and in the sub-packages, entry in `CHANGELOG.md`, commit.
2. Locally `pnpm check && pnpm test:dates && pnpm test:e2e`, then the tag: `git tag vX.Y.Z && git push origin vX.Y.Z`
   (the CI checks the same things in parallel, D-185).
3. The image, from that clean, tagged commit (the script refuses otherwise):

```bash
./install/build-and-push.sh            # build + login + push (version read from package.json, + latest)
./install/build-and-push.sh --no-push  # local build only
```

4. On the server: `docker compose pull && docker compose up -d` (the stack uses `morphe777/memento:latest`).

**Rolling back**: set the wanted version in the stack (`morphe777/memento:X.Y.Z`). Migrations are not undone: also
restore the backup taken just before the update (see Backup).

### 2. Prepare the data folder

```bash
mkdir -p /srv/memento
sudo chown -R 1000:1000 /srv/memento   # the container runs as uid 1000 (user node)
# To take over the development database: first stop the development API, worker and MCP, then copy it
cp data/memento.db* /srv/memento/
```

Without an existing database, the container creates it at its first start (migrations + 8 domains). Then create the
account:

```bash
docker exec -it memento node_modules/.bin/tsx apps/api/src/cli/set-password.ts <login>
```

### 3. Start the stack

Portainer: a new stack with the content of `install/docker-compose.yml` and the variable `MEMENTO_DATA_DIR`. Or on the
command line:

```bash
MEMENTO_DATA_DIR=/srv/memento docker compose -f install/docker-compose.yml up -d
```

Ports 4500 and 4502 are published on `MEMENTO_BIND_IP` (the server's address on the local network; 127.0.0.1 by
default) and must be free (stop the development services on the same machine). The MCP container has no access to the
data folder: it only relays to the API. Behind NGINX Proxy Manager with HTTPS, set `MEMENTO_COOKIE_SECURE: "true"`.
Update: new image, then « Pull and redeploy » (migrations are applied at start): make a backup first with
`backup-cli.ts` (see Backup).

Data check, read-only (no write, no migration): it lists impossible dates and unreadable recurrence rules saved before
v1.0, to be fixed by hand. Exit code 1 if it finds any.

```bash
pnpm db:check                     # development (MEMENTO_DB_FILE, else data/memento.db)
docker exec memento node_modules/.bin/tsx packages/domain/src/cli/check-data.ts   # production
```

If the deployment fails with `container memento is unhealthy`: `docker logs memento`. Most often, the data folder is
not writable by uid 1000 (folder created by Docker as root) → the `chown` above.

Version: at the bottom of the app's menu (a click opens the changelog), in `GET /api/v1/health`, in the OCI label
`org.opencontainers.image.version` of the image and in the container's variable `MEMENTO_VERSION`.

If the worker container stops, the API notices it after 15 minutes and says so in the app and on every notification
channel that is set up (push, Telegram). Restart it: what was missed is caught up.

### 4. AI (« Proposer avec l'IA »)

In Configuration › IA: choose the provider (Anthropic, OpenAI, OpenRouter, Google Gemini, Ollama or any
OpenAI-compatible server), check the URL (pre-filled), paste the API key, then « Tester et charger les modèles » and
pick the model in the list. The key is kept in the database (one per provider), never shown again nor exported. The
variables `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY` or `MEMENTO_AI_API_KEY` are
still read when no key was typed. A key is only sent to the server it was given for: if the URL changes, type it again.
Ollama needs none; in Docker, give its URL (e.g. `http://ollama.example.test:11434/v1`). The week and month prompts are edited
on the same page.

### 5. Capture from the iPhone

In the app (added to the home screen through Safari › Share › « Add to Home Screen »): the round **+** button at the
bottom right, on every page (title, duration 15 min by default, optional domain). On a computer or an iPad: « Capturer
dans l'Inbox » in the menu. The address `…/semaine?capturer=1` opens the capture window directly.

iOS Shortcuts:

- **Simplest**: the action « Open URLs » with `http://memento.example.lan/semaine?capturer=1` (your address), named
  « Capturer »: « Hey Siri, Capturer », or its own icon on the home screen.
- **By voice, without opening the app**: create an `iphone` token (Configuration › Sécurité, read-write), then
  1. « Dictate Text »;
  2. « Get Contents of URL »: `http://memento.example.lan/api/v1/tasks`, method POST, header
     `Authorization: Bearer mem_…`, JSON body `title` = Dictated Text, `durationMin` = 15 (number);
  3. « Show Notification » « Added to the Inbox ».
  The task is then recorded as « ai:iphone » and appears in « À revoir ».

**Souvenirs** (1.3): « + Souvenir » in Expériences, or from Photos › Share with an iOS Shortcut that sends the photos to
`POST /api/v1/captures` (**capture** token). The date comes from the photos; nearby places are suggested (OpenStreetMap,
relayed by the server, can be turned off); a photo taken less than 100 m from **home** (Configuration › Souvenirs ›
Lieux: name and address) is « à la maison ». A shared link or place becomes a **wish** (Expériences › À vivre).

Both go through the home network (VPN when outside).

## Backup

The database is a single SQLite file in WAL mode: `memento.db` plus `memento.db-wal` (the latest writes). Copying the
file alone while the app runs may give an incomplete copy. The commands below make a consistent hot copy (SQLite backup
API, without the `sqlite3` CLI), then check it (integrity, number of domains, objectives, projects, tasks, reports,
migrations); they never overwrite an existing file.

**Every night, automatically** (worker, D-135): from 03:00 (Paris time), a checked copy in
`backups/memento-YYYY-MM-DD.db` of the data folder (in production: the host's bind), then only the last 7 are kept
(other files of the folder are never touched). If the worker was stopped at 03:00, the copy is made later in the day; a
failure is retried every minute and reported once in the bell. The commands below are for a copy by hand (before an
update for example).

```bash
# Development
pnpm db:backup backups/$(date +%F).db
pnpm db:verify backups/2026-11-07.db
# Production (the file lands in the host's data folder)
docker exec memento node_modules/.bin/tsx packages/db/src/backup-cli.ts /data/backups/$(date +%F).db
docker exec memento node_modules/.bin/tsx packages/db/src/verify-cli.ts /data/backups/2026-11-07.db
```

An external backup of the data folder (bind) copies `memento.db` and `memento.db-wal` at different moments: it is only
safe for the files of `backups/`. Schedule it after 03:30. The photos (`photos/`) are neither in the database nor in the
JSON export: they are backed up with the folder. A deleted photo stays 30 days in `photos/trash`.

### Restore

1. Check the chosen backup: `verify-cli.ts <file>` must print `"ok":true`.
2. Stop the stack (the three containers).
3. Put the current database aside: `mv memento.db memento.db.before-restore`, same for `memento.db-wal` and
   `memento.db-shm` if they exist.
4. Copy the backup in its place: `cp backups/<date>.db memento.db` (owner uid 1000).
5. Start the stack: pending migrations are applied. `GET /api/v1/health` must answer `ok`.
6. Check: `verify-cli.ts /data/memento.db` (same numbers as in step 1, migrations up to date) and `check-data.ts` (no
   invalid data).

Rehearsed on 2026-11-07 on a copy of the real backup taken before v0.18, restored then started in v1.0.0: integrity ok,
migrations 6 → 9, same number of objects before and after, no invalid data, then a hot backup checked while the API was
running.

## Security

- No secret in the repository (`.env` and `data/` are ignored by git).
- Passwords hashed with argon2id; sessions and tokens stored hashed (SHA-256); cookie `httpOnly`, `SameSite=Strict`,
  `Secure` behind HTTPS (`MEMENTO_COOKIE_SECURE=true`).
- Logins limited to 5 attempts a minute and per address. The `X-Forwarded-For` header is only trusted from the proxy
  declared in `MEMENTO_TRUST_PROXY` (IP or CIDR); without it, all connections through the proxy share the same quota.
- No Internet exposure: LAN or WireGuard VPN only.
