alter table effects
    drop constraint effects_type_check,
    add constraint effects_type_check
        check (type in ('TRANSITION', 'ONE_FRAMER', 'DISTORT', 'COLOR', 'CAMERA_MOVE', 'TEXT'));
