-- A report is about exactly one post. It disappears when the author deletes that post.
create table reports (
    id            bigint generated always as identity primary key,
    effect_id     bigint references effects (id) on delete cascade,
    question_id   bigint references questions (id) on delete cascade,
    answer_id     bigint references answers (id) on delete cascade,
    -- Empty for visitors, since the owner of a stolen clip may not have an account.
    reporter_id   bigint references users (id) on delete set null,
    contact_email text check (length(contact_email) <= 254),
    reason        text not null check (reason in ('STOLEN', 'HARMFUL', 'SPAM', 'OTHER')),
    details       text not null default '' check (length(details) <= 1000),
    status        text not null default 'OPEN' check (status in ('OPEN', 'REMOVED', 'DISMISSED')),
    resolved_by   bigint references users (id),
    resolved_at   timestamptz,
    created_at    timestamptz not null default now(),
    check (num_nonnulls(effect_id, question_id, answer_id) = 1),
    check ((status = 'OPEN') = (resolved_at is null))
);

create index reports_open_idx on reports (created_at) where status = 'OPEN';
create index reports_question_idx on reports (question_id);
create index reports_answer_idx on reports (answer_id);
-- One open report per person and post.
create unique index reports_once_idx on reports
    (reporter_id, coalesce(effect_id, 0), coalesce(question_id, 0), coalesce(answer_id, 0))
    where status = 'OPEN' and reporter_id is not null;
create index reports_effect_idx on reports (effect_id);

-- What admins did and why. It has no link to the post, so it stays when the post is gone.
create table moderation_actions (
    id          bigint generated always as identity primary key,
    admin_id    bigint not null references users (id),
    action      text not null
        check (action in ('PUBLISH', 'SEND_BACK', 'REMOVE', 'DELETE_FILES', 'RESTORE', 'DISMISS', 'BLOCK')),
    target_type text not null check (target_type in ('EFFECT', 'QUESTION', 'ANSWER', 'USER')),
    target_id   bigint not null,
    reason      text not null default '',
    created_at  timestamptz not null default now()
);

create index moderation_actions_target_idx on moderation_actions (target_type, target_id, created_at desc);

-- What the author should change when an effect is sent back.
alter table effects add column review_note text check (length(review_note) <= 1000);
