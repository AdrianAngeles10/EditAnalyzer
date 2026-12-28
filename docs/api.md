# API

All paths start with `/api`. Only published effects are returned.

## Effects

| Method and path | Result |
|---|---|
| `GET /effects` | A page of effects |
| `GET /effects/{slug}` | One effect with its clip and breakdowns, or 404 |
| `GET /software` | Software names for the filter |
| `GET /health` | 200 when the API can reach the database |

`GET /effects` accepts these optional parameters:

| Name | Values |
|---|---|
| `q` | What the visitor saw, up to 300 characters |
| `type` | `TRANSITION`, `TEXT`, `CAMERA_MOVE`, `COLOR` |
| `software` | A slug from `GET /software` |
| `difficulty` | `BEGINNER`, `INTERMEDIATE`, `ADVANCED` |
| `page` | Starts at 1 |

With `q`, an effect matches when it shares any word with the description, and the best match comes
first. Titles and other names count most, then the summary, then the steps. Without `q`, the newest
effect comes first.

When `software` and `difficulty` are both given, the same breakdown must match both.

## Accounts

| Method and path | Body | Result |
|---|---|---|
| `POST /auth/register` | `email`, `username`, `password` | Creates an account and logs in |
| `POST /auth/login` | `email`, `password` | Logs in |
| `POST /auth/logout` | | Ends the session |
| `GET /auth/me` | | The logged-in user, or null |

Logging in sets an HTTP-only session cookie. Failed logins and new accounts are limited per address;
over the limit the answer is 429.

## Saved effects

These need a login (401 without one) and only ever touch the caller's own list.

| Method and path | Body | Result |
|---|---|---|
| `GET /me/saved?page=` | | Saved effects, newest first |
| `GET /me/saved/{slug}` | | `saved` and `tried` for one effect |
| `PUT /me/saved/{slug}` | | Saves the effect |
| `PATCH /me/saved/{slug}` | `tried` | Marks the effect as tried or not |
| `DELETE /me/saved/{slug}` | | Removes the effect |

## Errors and formats

Errors are JSON with a `message`. A bad parameter gives 400 and a list of `fields`.

Response shapes are defined in `frontend/src/api/types.ts`.

Step times are in milliseconds. `startMs` is part of the step and `endMs` is not, so one step can
start exactly where the previous one ends. Frame rate is a fraction (`fpsNum` / `fpsDen`).
