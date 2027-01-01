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
| `type` | `TRANSITION`, `ONE_FRAMER`, `DISTORT`, `COLOR`, `CAMERA_MOVE`, `TEXT` |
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

## Own effects

These need a login and only ever touch the caller's own effects. Anyone else's effect answers 404.

| Method and path | Result |
|---|---|
| `GET /me/effects` | Own effects in every status |
| `POST /me/effects` | A new draft |
| `POST /me/effects/adopt` | Admins only: takes over the catalog effect in `slug` when it has no author |
| `GET /me/effects/{id}` | One effect, as the form needs it |
| `PUT /me/effects/{id}` | Replaces the whole content |
| `GET /me/effects/{id}/preview` | How the effect page will look |
| `POST /me/effects/{id}/submit` | Sends a draft for review. Needs a clip and steps |
| `DELETE /me/effects/{id}` | Deletes the effect |

The status goes from `DRAFT` to `IN_REVIEW` to `PUBLISHED`. Changing a published effect sends it back
to `IN_REVIEW`, except for admins. An effect that an admin `REMOVED` can no longer be changed.

## Questions

Anyone can read. Everything else needs a login, and people can only change their own posts (403).

| Method and path | Body | Result |
|---|---|---|
| `GET /questions?page=&show=` | | Newest first. `show=open` leaves out solved ones |
| `GET /questions/{id}` | | The question with its answers, best answer first, then most votes |
| `POST /questions` | `title`, `body`, `clipId`, `momentMs` | A new question about a clip of your own |
| `PUT /questions/{id}` | same | Changes the question |
| `DELETE /questions/{id}` | | Deletes the question and its answers |
| `PUT /questions/{id}/accepted-answer` | `answerId` or null | Chooses the best answer. Only for the person who asked |
| `POST /questions/{id}/answers` | `body` | Adds an answer |
| `PUT /answers/{id}`, `DELETE /answers/{id}` | `body` | Changes or deletes an answer |
| `PUT /answers/{id}/vote`, `DELETE /answers/{id}/vote` | | Votes, or takes the vote back |

A vote counts once per person, and nobody can vote for their own answer.

The author of a best answer can turn it into an effect page, once: `POST /me/effects` with the usual
content and `sourceAnswerId`. The effect still goes through review.

## Uploads

These need a login and only ever touch the caller's own files. Anyone else's file answers 404.

| Method and path | Body | Result |
|---|---|---|
| `GET /media` | | Own clips, newest first. Speed curve pictures are not listed |
| `POST /media` | `kind`, `fileName`, `sizeBytes`, `rightsConfirmed: true` | A new upload and an `uploadUrl` |
| `POST /media/{id}/complete` | | Queues the upload once the file has arrived |
| `GET /media/{id}` | | One upload with its status |
| `GET /media/{id}/analysis` | | What was recognized in a clip: `findings` with `type`, `startMs` and `endMs`, a `track`, `cards` and `looks` (how strong the effects are in each frame) |
| `POST /media/{id}/analyze` | | Looks for effects, if nobody has yet or it failed |
| `POST /media/{id}/retry` | | Tries again after a `TEMPORARY` problem |
| `DELETE /media/{id}` | | Deletes the upload and its files, unless an effect or question uses it |

The `track` has one `[x, y, scale, angle, measured]` for each frame: where the picture is compared to
where its shot rests. `x` and `y` are parts of the picture's width from its middle, with `y` pointing
down. `angle` is in radians, clockwise. `measured` is 0 where the value was filled in from the frames
around it, such as under a flash.

`cards` has a list for each frame with the pictures that hang in the dark like cards. It is empty where
the picture fills the frame. Each card has its four `corners`, clockwise from the top left, and a `turn`
in the terms of After Effects: `x`, `y` and `scale` as parts of the frame's width, `shape` for height
divided by width, and `rx`, `ry` and `rz` in degrees.

To upload, `PUT` the file to `uploadUrl` within ten minutes. The link only accepts a file of exactly
`sizeBytes`. A `CLIP` may be MP4, MOV or WebM, up to 60 seconds and 200 MB. A
`CURVE_IMAGE` may be PNG, JPEG or WebP, up to 5 MB.

The status goes from `AWAITING_UPLOAD` to `QUEUED`, `PROCESSING`, and then `READY` or `FAILED`. A failed
upload has a `problem`. A clip's `analysis` goes from `NONE` to `WAITING`, and then `DONE` or `FAILED`.

## Reports

`POST /reports` works without a login. The body has a `type` (`EFFECT`, `QUESTION`, `ANSWER`), a `post`
(the slug of an effect, or the ID of a question or answer), a `reason` (`STOLEN`, `HARMFUL`, `SPAM`,
`OTHER`), `details` and `contactEmail`. The last two may be empty.

## Admin

Only for admins: 401 without a login, 403 for everyone else.

| Method and path | Body | Result |
|---|---|---|
| `GET /admin/reports` | | Posts with open reports |
| `GET /admin/removed` | | Removed posts |
| `POST /admin/content/{type}/{id}/remove` | `reason`, `deleteFiles` | Hides the post. With `deleteFiles`, its clip is deleted for good |
| `POST /admin/content/{type}/{id}/dismiss` | | Keeps the post and closes its reports |
| `POST /admin/content/{type}/{id}/restore` | | Brings a hidden post back |
| `GET /admin/effects` | | Effects waiting for review |
| `GET /admin/effects/{id}` | | One of them in full, with its `version` |
| `POST /admin/effects/{id}/publish` | `version` | Publishes it, or 409 if it changed since |
| `POST /admin/effects/{id}/send-back` | `note` | Turns it back into a draft with a note for the author |
| `POST /admin/users/{username}/block` | | Locks an account out |

## Errors and formats

Errors are JSON with a `message`. A bad parameter gives 400 and a list of `fields`.

Response shapes are defined in `frontend/src/api/types.ts`.

Step times are in milliseconds. `startMs` is part of the step and `endMs` is not, so one step can
start exactly where the previous one ends. Frame rate is a fraction (`fpsNum` / `fpsDen`).
