-- Pictures that hang in the dark like cards, with one list for each frame.
alter table clip_tracks add column cards jsonb not null default '[]' check (jsonb_typeof(cards) = 'array');

alter table clip_findings
    drop constraint clip_findings_type_check,
    add constraint clip_findings_type_check
        check (type in ('CUT', 'ONE_FRAMER', 'FLASH', 'SHAKE', 'ZOOM', 'SLIDE', 'SPIN', 'TURN', 'PAIR', 'BLACK'));

-- The worker looks again at clips from before, for what it could not recognize then.
insert into jobs (type, media_id)
select 'ANALYZE_CLIP', id from media_assets where status = 'READY' and analysis_status = 'DONE'
on conflict do nothing;

update media_assets set analysis_status = 'WAITING' where status = 'READY' and analysis_status = 'DONE';
