-- Uploaded clips start without a size or length. Those are filled in once the clip is processed.
alter table media_assets
    add column owner_id            bigint references users (id),
    add column status              text not null default 'READY'
        check (status in ('AWAITING_UPLOAD', 'QUEUED', 'PROCESSING', 'READY', 'FAILED', 'REMOVED')),
    add column file_name           text check (length(file_name) between 1 and 200),
    add column size_bytes          bigint check (size_bytes > 0),
    add column rights_confirmed_at timestamptz,
    add column error_code          text,
    alter column width drop not null,
    alter column height drop not null,
    drop constraint media_assets_fields_match_kind,
    -- Editing programs often export a hair over the 15 seconds that were asked for.
    drop constraint media_assets_duration_ms_check,
    add constraint media_assets_duration_ms_check check (duration_ms between 1 and 15100),
    add constraint media_assets_ready_is_complete check (
        status <> 'READY'
        or (kind = 'CLIP'
            and num_nulls(playback_key, preview_key, poster_key, duration_ms, fps_num, fps_den, width, height) = 0)
        or (kind = 'CURVE_IMAGE' and num_nulls(image_key, width, height) = 0)
    ),
    add constraint media_assets_upload_has_rights check (owner_id is null or rights_confirmed_at is not null);

create index media_assets_owner_idx on media_assets (owner_id, created_at desc);

-- Work for the background worker. It lives in the database so that a restart cannot lose it.
create table jobs (
    id           bigint generated always as identity primary key,
    type         text not null check (type in ('PROCESS_CLIP', 'DELETE_FILES')),
    media_id     uuid not null references media_assets (id) on delete cascade,
    status       text not null default 'QUEUED' check (status in ('QUEUED', 'RUNNING', 'DONE', 'FAILED')),
    attempts     integer not null default 0,
    run_after    timestamptz not null default now(),
    -- A worker holds a job for a short time and keeps renewing it. If the worker dies, the hold
    -- runs out and another worker takes over.
    locked_by    uuid,
    locked_until timestamptz,
    last_error   text,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    check ((status = 'RUNNING') = (locked_by is not null and locked_until is not null))
);

create index jobs_waiting_idx on jobs (run_after, id) where status in ('QUEUED', 'RUNNING');
-- One open job of each type per file, so a double click cannot start the same work twice.
create unique index jobs_open_idx on jobs (media_id, type) where status in ('QUEUED', 'RUNNING');
