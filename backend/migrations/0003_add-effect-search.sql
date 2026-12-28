-- Full-text search over effects. PostgreSQL reduces words to their stem, so "blocks" finds "block".

-- A match in the title or another name (A) counts most, then the summary (B), then the steps (D).
create function effect_search_vector(effect_id bigint, title text, summary text) returns tsvector
language sql stable as $$
    select setweight(to_tsvector('english', title), 'A')
        || setweight(to_tsvector('english', coalesce(
               (select string_agg(n.name, ' . ') from effect_names n where n.effect_id = $1), '')), 'A')
        || setweight(to_tsvector('english', summary), 'B')
        || setweight(to_tsvector('english', coalesce(
               (select string_agg(st.title || ' ' || st.body, ' . ')
                from breakdown_steps st
                join breakdowns b on b.id = st.breakdown_id
                where b.effect_id = $1), '')), 'D')
$$;

-- People describe what they saw in a full sentence. Requiring every word would find nothing, so
-- this matches any of the words and leaves it to ranking to put the best match first.
create function any_word_query(description text) returns tsquery
language sql immutable as $$
    select replace(plainto_tsquery('english', description)::text, '&', '|')::tsquery
$$;

alter table effects add column search_vector tsvector not null default '';

-- Triggers keep the search text right no matter which code changes an effect.
create function set_effect_search() returns trigger
language plpgsql as $$
begin
    new.search_vector := effect_search_vector(new.id, new.title, new.summary);
    return new;
end
$$;

create trigger effects_search
    before insert or update of title, summary on effects
    for each row execute function set_effect_search();

create function refresh_search_from_names() returns trigger
language plpgsql as $$
begin
    update effects e
    set search_vector = effect_search_vector(e.id, e.title, e.summary)
    where e.id in (old.effect_id, new.effect_id);
    return null;
end
$$;

create trigger effect_names_search
    after insert or update or delete on effect_names
    for each row execute function refresh_search_from_names();

create function refresh_search_from_steps() returns trigger
language plpgsql as $$
begin
    update effects e
    set search_vector = effect_search_vector(e.id, e.title, e.summary)
    from breakdowns b
    where b.effect_id = e.id and b.id in (old.breakdown_id, new.breakdown_id);
    return null;
end
$$;

create trigger breakdown_steps_search
    after insert or update or delete on breakdown_steps
    for each row execute function refresh_search_from_steps();

-- Deleting a breakdown deletes its steps, but by then the steps no longer lead to the effect.
create trigger breakdowns_search
    after delete on breakdowns
    for each row execute function refresh_search_from_names();

update effects e set search_vector = effect_search_vector(e.id, e.title, e.summary);

create index effects_search_idx on effects using gin (search_vector);
