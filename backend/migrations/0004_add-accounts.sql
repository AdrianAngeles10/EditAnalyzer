create table users (
    id            bigint generated always as identity primary key,
    email         text not null check (length(email) <= 254),
    username      text not null check (username ~ '^[A-Za-z0-9_-]{3,30}$'),
    password_hash text not null,
    role          text not null default 'USER' check (role in ('USER', 'ADMIN')),
    status        text not null default 'ACTIVE' check (status in ('ACTIVE', 'BLOCKED')),
    created_at    timestamptz not null default now()
);

-- "Sam" and "sam" are the same person.
create unique index users_email_idx on users (lower(email));
create unique index users_username_idx on users (lower(username));

-- The column names and types are set by connect-pg-simple, which stores the logins here.
create table sessions (
    sid    varchar not null primary key,
    sess   json not null,
    expire timestamp(6) not null
);

create index sessions_expire_idx on sessions (expire);
create index sessions_user_idx on sessions ((sess ->> 'userId'));

create table saved_effects (
    user_id   bigint not null references users (id) on delete cascade,
    effect_id bigint not null references effects (id) on delete cascade,
    saved_at  timestamptz not null default now(),
    -- Empty until the person marks the effect as tried.
    tried_at  timestamptz,
    primary key (user_id, effect_id)
);

create index saved_effects_effect_idx on saved_effects (effect_id);
