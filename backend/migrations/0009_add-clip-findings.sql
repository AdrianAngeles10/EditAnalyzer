-- What the worker recognizes in a clip. Separate from the clip's own status, because a clip is just
-- as usable when this fails.
alter table media_assets
    add column analysis_status text not null default 'NONE'
        check (analysis_status in ('NONE', 'WAITING', 'DONE', 'FAILED'));

create table clip_findings (
    id       bigint generated always as identity primary key,
    media_id uuid not null references media_assets (id) on delete cascade,
    type     text not null check (type in ('CUT', 'ONE_FRAMER', 'FLASH', 'SHAKE', 'ZOOM', 'SLIDE', 'SPIN')),
    start_ms integer not null check (start_ms >= 0),
    end_ms   integer not null,
    check (end_ms > start_ms)
);

create index clip_findings_media_idx on clip_findings (media_id, start_ms);

alter table jobs
    drop constraint jobs_type_check,
    add constraint jobs_type_check
        check (type in ('PROCESS_CLIP', 'PROCESS_IMAGE', 'ANALYZE_CLIP', 'DELETE_FILES'));
