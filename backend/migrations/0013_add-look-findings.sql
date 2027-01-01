-- Effects that change how the picture looks, such as blurs, keys, warps and borders.
alter table clip_findings
    drop constraint clip_findings_type_check,
    add constraint clip_findings_type_check
        check (type in (
            'CUT', 'ONE_FRAMER', 'FLASH', 'BLACK',
            'SHAKE', 'ZOOM', 'SLIDE', 'SPIN', 'TURN', 'PAIR',
            'BLUR', 'DIRECTIONAL_BLUR', 'RADIAL_BLUR', 'SPIN_BLUR', 'WARP',
            'LUMA_KEY', 'COLOR_KEY', 'DISSOLVE', 'DISPLACE',
            'RECOLOR', 'BLACK_WHITE', 'INVERT', 'RGB_SPLIT', 'MOSAIC', 'BORDER'
        ));

-- Work that nobody is waiting for comes after everything else. Lower goes first.
alter table jobs add column priority smallint not null default 0;
drop index jobs_waiting_idx;
create index jobs_waiting_idx on jobs (priority, run_after, id) where status in ('QUEUED', 'RUNNING');

-- The worker looks again at clips from before, for what it could not recognize then.
insert into jobs (type, media_id, priority)
select 'ANALYZE_CLIP', id, 1 from media_assets where status = 'READY' and analysis_status = 'DONE'
on conflict do nothing;

update media_assets set analysis_status = 'WAITING' where status = 'READY' and analysis_status = 'DONE';
