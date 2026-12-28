-- Placeholder effects for local development and tests. Never loaded in production.
-- The clips are generated test patterns and the steps are dummy text, not real breakdowns.
-- Safe to run again: it replaces the previous placeholders and leaves real effects alone.

delete from effects where is_placeholder;
delete from media_assets
where playback_key like 'placeholder/%' or image_key like 'placeholder/%';

do $$
declare
    item     record;
    program  text;
    clip     uuid;
    curve    uuid;
    effect   bigint;
    plan     bigint;
    step     bigint;
    n        integer;
begin
    insert into media_assets (kind, image_key, width, height)
    values ('CURVE_IMAGE', 'placeholder/speed-curve.png', 640, 400)
    returning id into curve;

    for item in
        select * from (values
            ('pixel-block-transition', 'Pixel block transition', 'TRANSITION',
             'The picture breaks into big square blocks, then the blocks clear and the next clip is there.',
             array['mosaic transition', 'pixelate', 'block dissolve'],
             array['after-effects', 'capcut'], 'BEGINNER',
             720, 1280, 30, 3000, array[0, 1000, 1500, 2000]),
            ('whip-pan', 'Whip pan', 'TRANSITION',
             'The frame slides sideways very fast with heavy blur and lands on the next clip.',
             array['swish pan', 'blur slide', 'camera swipe'],
             array['premiere-pro', 'after-effects', 'davinci-resolve'], 'INTERMEDIATE',
             1280, 720, 24, 3000, array[0, 1250, 1500, 1750]),
            ('flash-cut', 'Flash cut', 'TRANSITION',
             'The screen flashes to white for a moment and comes back on a different clip.',
             array['white flash', 'dip to white'],
             array['capcut', 'premiere-pro'], 'BEGINNER',
             720, 1280, 60, 2000, array[0, 750, 1000, 1250]),
            ('punch-in-zoom', 'Punch-in zoom', 'CAMERA_MOVE',
             'The picture suddenly jumps closer on the beat, then eases back out.',
             array['beat zoom', 'zoom pulse', 'snap zoom'],
             array['after-effects', 'alight-motion', 'capcut'], 'BEGINNER',
             720, 1280, 30, 3000, array[0, 1000, 1200, 2200]),
            ('impact-shake', 'Impact shake', 'CAMERA_MOVE',
             'The whole frame rattles hard for a moment, as if something heavy hit the ground.',
             array['camera shake', 'earthquake', 'screen shake'],
             array['after-effects', 'alight-motion'], 'INTERMEDIATE',
             720, 1280, 30, 3000, array[0, 1000, 1200, 2000]),
            ('rgb-split', 'RGB split', 'COLOR',
             'Red and blue ghosts slide away from the picture and snap back together.',
             array['chromatic aberration', 'color glitch', 'channel offset'],
             array['after-effects', 'davinci-resolve', 'capcut'], 'INTERMEDIATE',
             720, 1280, 30, 3000, array[0, 1000, 1500, 2000]),
            ('gray-to-color', 'Gray to color', 'COLOR',
             'A black and white picture slowly fills with color.',
             array['color fade in', 'black and white to color', 'saturation ramp'],
             array['davinci-resolve', 'premiere-pro'], 'BEGINNER',
             1280, 720, 30, 3000, array[0, 500, 2000, 3000]),
            ('typewriter-text', 'Typewriter text', 'TEXT',
             'Letters appear one at a time, as if someone is typing them.',
             array['typing text', 'letter by letter'],
             array['capcut', 'after-effects', 'premiere-pro'], 'BEGINNER',
             720, 1280, 30, 3000, array[0, 500, 1800, 3000]),
            ('bouncing-title', 'Bouncing title', 'TEXT',
             'A word grows past its full size, then springs back and settles.',
             array['text pop', 'elastic text', 'overshoot'],
             array['after-effects', 'alight-motion'], 'ADVANCED',
             720, 1280, 30, 3000, array[0, 500, 900, 1800])
        ) as p (slug, title, type, summary, names, programs, difficulty, width, height, fps, duration_ms, marks)
    loop
        insert into media_assets (kind, playback_key, preview_key, poster_key,
                                  duration_ms, fps_num, fps_den, width, height)
        values ('CLIP',
                'placeholder/' || item.slug || '.mp4',
                'placeholder/' || item.slug || '-preview.mp4',
                'placeholder/' || item.slug || '.jpg',
                item.duration_ms, item.fps, 1, item.width, item.height)
        returning id into clip;

        insert into effects (slug, title, summary, type, status, clip_id, is_placeholder, published_at)
        values ('placeholder-' || item.slug, item.title, item.summary, item.type,
                'PUBLISHED', clip, true, now())
        returning id into effect;

        insert into effect_names (effect_id, name)
        select effect, name from unnest(item.names) as name;

        foreach program in array item.programs loop
            insert into breakdowns (effect_id, software_id, difficulty, curve_image_id)
            select effect, s.id, item.difficulty, curve from software s where s.slug = program
            returning id into plan;

            for n in 1 .. array_length(item.marks, 1) - 1 loop
                insert into breakdown_steps (breakdown_id, position, title, body, start_ms, end_ms)
                values (plan, n, 'Placeholder step ' || n,
                        'Dummy text for testing the layout. An editor will write the real step.',
                        item.marks[n], item.marks[n + 1])
                returning id into step;

                insert into step_settings (step_id, position, name, value)
                values (step, 1, 'Example setting', '0'),
                       (step, 2, 'Another setting', '100%');
            end loop;
        end loop;
    end loop;
end
$$;
