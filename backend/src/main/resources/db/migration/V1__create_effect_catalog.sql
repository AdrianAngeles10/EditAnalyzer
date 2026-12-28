-- Everything needed to show an effect page: media, effects, names, breakdowns.

create table media_assets (
    id           uuid primary key default gen_random_uuid(),
    kind         text not null check (kind in ('CLIP', 'CURVE_IMAGE')),

    -- Clips
    playback_key text,
    preview_key  text,
    poster_key   text,
    duration_ms  integer check (duration_ms between 1 and 15000),
    -- Frame rate is a fraction because common rates such as 30000/1001 are not whole numbers.
    fps_num      integer check (fps_num > 0),
    fps_den      integer check (fps_den > 0),

    -- Speed curve pictures
    image_key    text,

    width        integer not null check (width > 0),
    height       integer not null check (height > 0),
    created_at   timestamptz not null default now(),

    constraint media_assets_fields_match_kind check (
        (kind = 'CLIP'
            and num_nulls(playback_key, preview_key, poster_key, duration_ms, fps_num, fps_den) = 0
            and image_key is null)
        or
        (kind = 'CURVE_IMAGE'
            and image_key is not null
            and num_nonnulls(playback_key, preview_key, poster_key, duration_ms, fps_num, fps_den) = 0)
    )
);

create table effects (
    id             bigint generated always as identity primary key,
    slug           text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    title          text not null check (length(title) between 1 and 120),
    -- What a viewer sees on screen, in plain words.
    summary        text not null check (length(summary) between 1 and 500),
    type           text not null check (type in ('TRANSITION', 'TEXT', 'CAMERA_MOVE', 'COLOR')),
    status         text not null default 'DRAFT'
                       check (status in ('DRAFT', 'IN_REVIEW', 'PUBLISHED', 'REMOVED')),
    clip_id        uuid references media_assets (id),
    is_placeholder boolean not null default false,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    published_at   timestamptz,

    constraint effects_published_is_complete check (
        status <> 'PUBLISHED' or (clip_id is not null and published_at is not null)
    )
);

create index effects_published_idx on effects (published_at desc, id desc) where status = 'PUBLISHED';
create index effects_clip_idx on effects (clip_id);

-- Other names people use for the same effect.
create table effect_names (
    id        bigint generated always as identity primary key,
    effect_id bigint not null references effects (id) on delete cascade,
    name      text not null check (length(name) between 1 and 80)
);

create unique index effect_names_unique_idx on effect_names (effect_id, lower(name));

create table software (
    id   bigint generated always as identity primary key,
    slug text not null unique,
    name text not null unique
);

-- The same effect is built differently in each program, so each gets its own breakdown.
create table breakdowns (
    id             bigint generated always as identity primary key,
    effect_id      bigint not null references effects (id) on delete cascade,
    software_id    bigint not null references software (id),
    difficulty     text not null check (difficulty in ('BEGINNER', 'INTERMEDIATE', 'ADVANCED')),
    curve_image_id uuid references media_assets (id),
    unique (effect_id, software_id)
);

create index breakdowns_software_idx on breakdowns (software_id, difficulty);
create index breakdowns_curve_image_idx on breakdowns (curve_image_id);

create table breakdown_steps (
    id           bigint generated always as identity primary key,
    breakdown_id bigint not null references breakdowns (id) on delete cascade,
    position     integer not null check (position >= 1),
    title        text not null check (length(title) between 1 and 120),
    body         text not null check (length(body) between 1 and 2000),
    start_ms     integer not null check (start_ms >= 0),
    end_ms       integer not null,
    unique (breakdown_id, position),
    check (end_ms > start_ms)
);

create table step_settings (
    id       bigint generated always as identity primary key,
    step_id  bigint not null references breakdown_steps (id) on delete cascade,
    position integer not null check (position >= 1),
    name     text not null check (length(name) between 1 and 80),
    value    text not null check (length(value) between 1 and 200),
    unique (step_id, position)
);
