-- One minute, plus the hair that editing programs often export over it.
alter table media_assets
    drop constraint media_assets_duration_ms_check,
    add constraint media_assets_duration_ms_check check (duration_ms between 1 and 60100);
