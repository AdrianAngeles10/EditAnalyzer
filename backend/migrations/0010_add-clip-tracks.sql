-- Where the picture is in every frame of a clip, as a list with one entry for each frame.
create table clip_tracks (
    media_id uuid primary key references media_assets (id) on delete cascade,
    frames   jsonb not null check (jsonb_typeof(frames) = 'array')
);

-- Clips that were looked at before have no track yet, so the worker looks again.
insert into jobs (type, media_id)
select 'ANALYZE_CLIP', id from media_assets where status = 'READY' and analysis_status = 'DONE'
on conflict do nothing;

update media_assets set analysis_status = 'WAITING' where status = 'READY' and analysis_status = 'DONE';
