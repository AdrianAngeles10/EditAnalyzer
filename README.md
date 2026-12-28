# EditorAnalyzer

Look up how a video editing effect is done, even when you don't know its name.

In development. Browsing, search, the frame-by-frame player, accounts and
saved effects work, using placeholder effects.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer and [Docker Desktop](https://www.docker.com/products/docker-desktop/).

The first time, from the project folder:

```
docker compose up -d --wait
cd backend
npm ci
npm run db:setup
cd ../frontend
npm ci
```

Then start the API and the website in two terminals:

```
cd backend
npm run dev
```

```
cd frontend
npm run dev
```

Open http://localhost:5173.

After that, `docker compose up -d --wait` and the two `npm run dev` commands are enough. Run
`npm run db:setup` again when new migrations arrive.

## Manage accounts

From `backend/`:

```
npm run user make-admin sam@example.com
npm run user reset-password sam@example.com
```

The second one prints a new password and logs the person out everywhere.

## Layout

| Folder | Contents |
|---|---|
| `backend/src/` | API in Node.js, Express and TypeScript |
| `backend/migrations/` | Database changes, run in order. Never edit one that has already run; add a new one. |
| `backend/placeholder/` | Placeholder effects for development |
| `frontend/` | Website in React and TypeScript |
| `docs/api.md` | API reference |
| `scripts/` | Generates the placeholder clips (needs FFmpeg) |

## Checks

| Folder | Commands |
|---|---|
| `backend/` | `npm run typecheck`, `npm run lint`, `npm test` |
| `frontend/` | `npm run lint`, `npm test`, `npm run build` |

The backend tests start their own PostgreSQL in Docker, so Docker must be running.

## Search score

`npm run search:score` in `backend/` searches for each description in a file and counts how often
the right effect is in the top 5. The included file describes the placeholder effects, so its
result only shows that the check runs. To score real effects, pass a file in the same format:

```
npm run search:score -- search-check/descriptions.json
```

The descriptions should come from people who saw the clip but not the effect page.

## Placeholder effects

Effects marked "Placeholder" are for testing. Their clips are drawn by FFmpeg and their steps are
dummy text. The command that loads them refuses to run in production.
