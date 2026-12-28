-- Empty for placeholder effects, which nobody wrote.
alter table effects add column author_id bigint references users (id);

create index effects_author_idx on effects (author_id, updated_at desc);

-- Speed curve pictures go through the same worker as clips.
alter table jobs
    drop constraint jobs_type_check,
    add constraint jobs_type_check check (type in ('PROCESS_CLIP', 'PROCESS_IMAGE', 'DELETE_FILES'));
