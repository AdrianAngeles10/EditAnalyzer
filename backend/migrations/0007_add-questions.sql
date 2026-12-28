create table questions (
    id                 bigint generated always as identity primary key,
    author_id          bigint not null references users (id),
    title              text not null check (length(title) between 1 and 150),
    body               text not null default '' check (length(body) <= 2000),
    clip_id            uuid not null references media_assets (id),
    -- The moment in the clip that the question is about.
    moment_ms          integer not null check (moment_ms >= 0),
    accepted_answer_id bigint,
    status             text not null default 'VISIBLE' check (status in ('VISIBLE', 'REMOVED')),
    created_at         timestamptz not null default now(),
    -- Empty until the author changes the text.
    edited_at          timestamptz
);

create index questions_visible_idx on questions (created_at desc, id desc) where status = 'VISIBLE';
create index questions_author_idx on questions (author_id);
create index questions_clip_idx on questions (clip_id);

create table answers (
    id          bigint generated always as identity primary key,
    question_id bigint not null references questions (id) on delete cascade,
    author_id   bigint not null references users (id),
    body        text not null check (length(body) between 1 and 2000),
    status      text not null default 'VISIBLE' check (status in ('VISIBLE', 'REMOVED')),
    created_at  timestamptz not null default now(),
    edited_at   timestamptz,
    -- Lets the constraint below check that a best answer belongs to its own question.
    unique (question_id, id)
);

create index answers_author_idx on answers (author_id);

alter table questions
    add constraint questions_accepted_answer_fkey
        foreign key (id, accepted_answer_id) references answers (question_id, id)
        on delete set null (accepted_answer_id);

-- The primary key is what makes a vote count once per person.
create table answer_votes (
    answer_id  bigint not null references answers (id) on delete cascade,
    user_id    bigint not null references users (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (answer_id, user_id)
);

create index answer_votes_user_idx on answer_votes (user_id);

-- An answer can grow into one effect page.
alter table effects add column source_answer_id bigint unique references answers (id) on delete set null;
