# EditorAnalyzer

Look up how a video editing effect is done, even when you don't know its name.

## Status

In development. The database schema and the web pages exist. The API is not written yet, so the
pages have no data to show when run on their own.

## Layout

| Folder | Contents |
|---|---|
| `backend/` | Database migrations. The Spring Boot API goes here. |
| `frontend/` | React and TypeScript web app |
| `docs/api.md` | API reference |
| `scripts/` | Generates the placeholder clips (needs FFmpeg) |

## Frontend

Needs Node.js 22.12 or newer.

```
cd frontend
npm ci
npm run dev
```

Checks: `npm run lint`, `npm test`, `npm run build`.

## Placeholder effects

Effects marked "Placeholder" are for testing. Their clips are drawn by FFmpeg and their steps are
dummy text. They live in `backend/src/main/resources/db/placeholder`, apart from the real
migrations, so production never loads them.
