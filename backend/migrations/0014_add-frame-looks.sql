-- How strong the effects are in each frame, so the website can draw them.
alter table clip_tracks add column looks jsonb not null default '[]' check (jsonb_typeof(looks) = 'array');

-- The worker looks again at clips from before.
insert into jobs (type, media_id, priority)
select 'ANALYZE_CLIP', id, 1 from media_assets where status = 'READY' and analysis_status = 'DONE'
on conflict do nothing;

update media_assets set analysis_status = 'WAITING' where status = 'READY' and analysis_status = 'DONE';
