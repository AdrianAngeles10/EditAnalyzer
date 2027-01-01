# EditorAnalyzer

Look up how a video editing effect is done, even when you don't know its name.

In development. Browsing, search, the frame-by-frame player, accounts,
saved effects, clip uploads, writing effects, the question board, reports, the admin page and showing
how an uploaded clip moves work. The effects in the catalog still need their breakdowns.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer and [Docker Desktop](https://www.docker.com/products/docker-desktop/).

The first time, from the project folder:

```
docker compose up -d --build --wait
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

After that, `docker compose up -d --build --wait` and the two `npm run dev` commands are enough. Run
`npm run db:setup` again when new migrations or catalog effects arrive.

## Manage accounts

From `backend/`:

```
npm run user make-admin sam@example.com
npm run user reset-password sam@example.com
npm run user unblock sam@example.com
```

The second one prints a new password and logs the person out everywhere.

## Layout

| Folder | Contents |
|---|---|
| `backend/src/` | API in Node.js, Express and TypeScript |
| `backend/migrations/` | Database changes, run in order. Never edit one that has already run; add a new one. |
| `backend/catalog/` | Names and descriptions of the effects that the site starts with |
| `backend/placeholder/` | Placeholder effects for testing |
| `frontend/` | Website in React and TypeScript |
| `frontend/src/styles/` | Styles. Colors, letters and sizes are set in `tokens.css` |
| `frontend/src/fonts/` | Inter and JetBrains Mono, with their licenses (SIL Open Font License) |
| `docs/api.md` | API reference |
| `storage/` | Access rules for the local clip storage |
| `scripts/` | Draws the clips of the catalog, the placeholder clips and the test edits (needs FFmpeg) |

## Checks

| Folder | Commands |
|---|---|
| `backend/` | `npm run typecheck`, `npm run lint`, `npm test` |
| `frontend/` | `npm run lint`, `npm test`, `npm run build` |

The backend tests start their own database and storage in Docker, so Docker must be running. The
video tests need FFmpeg on Linux and are skipped elsewhere. GitHub Actions runs all of them.

## Write and publish effects

Anyone with an account can write an effect under "My effects" and send it for review. Changing a
published effect takes it offline until it is approved again, unless its author is an admin.

## Effect catalog

The effects that the site starts with are in `backend/catalog/effects.json`: name, kind, what you see,
and other names. `npm run db:catalog` in `backend/` loads them and is safe to run again. Effects that
have an author are not changed.

They have no steps. On the page of such an effect, an admin can press "Write it" to become its author
and fill them in.

The clips are drawn by a script. To add an effect, describe it in the JSON file, draw it in the
script, and run the script with its name:

```
python3 scripts/make-effect-clips.py whip-pan
```

Flashing effects stay at three flashes a second or fewer, because faster ones can cause seizures.

## Admin

Admins get an "Admin" page to approve effects, ask for changes, and handle reports. Make yourself one
with `npm run user make-admin` (see "Manage accounts").

Removing a post hides it at once and can be undone. "Also delete the clip for good" deletes the files
too, along with every other post that shows the same clip. Every decision is kept in the
`moderation_actions` table.

## Uploads

Choosing a clip opens a window with a preview, where people pick the part they want. The browser cuts
that part out and sends only that, without sound, so the rest never leaves their computer. Cutting uses
[Mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0) and needs a browser with WebCodecs. Without
it, a clip can still be uploaded whole. Cutting a clip that is already uploaded reads it with `fetch`, so a
media address on another domain has to allow that (CORS).

The browser sends a clip straight to storage. The API then adds a job to the database, and the
worker, which runs in Docker, checks the clip, encodes it again and publishes the result. Jobs stay
in the database, so a restart does not lose them. If a worker dies, another run takes the job over
after about a minute.

```
npm run upload:check          # in backend/: sends a test clip through all of it
docker compose logs -f worker # shows what the worker is doing
```

After changing code in `backend/`, run `docker compose up -d --build --wait` to update the worker.

## Recognizing effects in clips

After a clip is processed, the worker looks for:

- cuts, one-framers, flashes and black frames
- shakes, zooms, slides, spins, 3D turns and two pictures at once
- blurs (even, directional, zoom and spin), warps and mosaics
- luma keys, color keys, dissolves and pictures that shatter into the next one
- color shifts, black and white, inverted colors, RGB splits and borders

It measures how the picture changes and moves from frame to frame. It cannot tell which software or
settings were used. The names of After Effects effects next to the findings are where to start, not
proof of what the editor used. It does not recognize overlays, text or glows, and it can confuse a
color key with a luma key where color and brightness change together.

Pictures that hang on black like cards are found by their edges. Their four corners give the X, Y and Z
rotation, assuming the standard camera of After Effects. Where one card covers the edge of another, or
goes past the frame, part of that is a guess. On other backgrounds, cards are not found.

The website plays the same movement and effects with plain boxes next to the clip. The movement can be
copied as keyframes and pasted onto a layer in After Effects. Effects are not copied.

To measure how often it is right, make the test clips and score them on Linux with FFmpeg:

```
python3 scripts/make-test-edits.py
cd backend
node src/analysis/score.ts ../test-edits/check --details
```

The clips are drawn by the script in the style of popular edits. Use the `tune` clips for adjusting the
detection and the `check` clips only for measuring it. To score real edits, make a folder with the
clips and an `effects.json` in the same format.

## Search score

`npm run search:score` in `backend/` searches for each description in a file and counts how often
the right effect is in the top 5. The included descriptions were written for this project, not by
visitors, so the result is only a first hint. To score others, pass a file in the same format:

```
npm run search:score -- path/to/descriptions.json
```

The descriptions should come from people who saw the clip but not the effect page.

## Placeholder effects

Effects marked "Placeholder" are for testing. Their clips are drawn by FFmpeg and their steps are
dummy text. `npm run db:placeholder` loads them and refuses to run in production. Loading the catalog
removes them again.
