import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { fetchEffects, fetchSoftware } from '../api/client';
import { DIFFICULTIES, EFFECT_TYPES } from '../api/types';
import { EffectCardLink } from '../components/EffectCardLink';
import { ClipResult } from '../components/ClipResult';
import { Message } from '../components/Message';
import { Pager } from '../components/Pager';
import { SearchForm } from '../components/SearchForm';
import { UploadForm } from '../components/UploadForm';
import { DIFFICULTY_LABELS, TYPE_LABELS } from '../lib/labels';
import { loginPath } from '../lib/navigation';
import { readPage } from '../lib/page';
import { useUser } from '../lib/user';

export function BrowsePage() {
  // Filters live in the address bar, so a filtered list can be shared and the back button works.
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const software = params.get('software') ?? '';
  const difficulty = params.get('difficulty') ?? '';
  const type = params.get('type') ?? '';
  const clip = params.get('clip');
  const page = readPage(params);
  const user = useUser();
  const filtered = Boolean(q || software || difficulty || type);

  const programs = useQuery({ queryKey: ['software'], queryFn: ({ signal }) => fetchSoftware(signal) });
  const effects = useQuery({
    queryKey: ['effects', { q, software, difficulty, type, page }],
    queryFn: ({ signal }) => fetchEffects({ q, software, difficulty, type, page }, signal),
    placeholderData: keepPreviousData,
  });

  const change = (key: string, value: string) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page' && key !== 'clip') next.delete('page');
      return next;
    }, { preventScrollReset: key === 'clip' });
  };

  return (
    <>
      <title>{q ? `${q} | EditorAnalyzer` : 'Effects | EditorAnalyzer'}</title>
      <h1>Find the effect you saw</h1>

      <section className="upload-panel" aria-labelledby="upload-title">
        <h2 id="upload-title">Have the edit? See how it moves</h2>
        <p>
          Upload it to find its shakes, zooms, cuts and one-framers. The same movement plays next to it with plain
          boxes, and you can copy it into After Effects.
        </p>
        {user && <UploadForm onUploaded={({ id }) => change('clip', id)} />}
        {user === null && (
          <Link className="button-link" to={loginPath('/')}>
            Log in to upload an edit
          </Link>
        )}
      </section>
      {user && clip && <ClipResult key={clip} id={clip} onClose={() => change('clip', '')} />}

      <SearchForm query={q} onSearch={(text) => change('q', text)} />

      <div className="filters">
        <div className="type-filter" role="group" aria-label="Type">
          <button type="button" aria-pressed={!type} onClick={() => change('type', '')}>
            All types
          </button>
          {EFFECT_TYPES.map((value) => (
            <button
              type="button"
              key={value}
              data-type={value}
              aria-pressed={type === value}
              onClick={() => change('type', value)}
            >
              {TYPE_LABELS[value]}
            </button>
          ))}
        </div>
        <label>
          Software
          <select value={software} onChange={(event) => change('software', event.target.value)}>
            <option value="">Any</option>
            {programs.data?.map(({ slug, name }) => (
              <option key={slug} value={slug}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Difficulty
          <select value={difficulty} onChange={(event) => change('difficulty', event.target.value)}>
            <option value="">Any</option>
            {DIFFICULTIES.map((value) => (
              <option key={value} value={value}>
                {DIFFICULTY_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {effects.isPending && <p role="status">Loading effects</p>}

      {effects.isError && (
        <Message title="The effects did not load">
          <p>The server could not be reached or had a problem.</p>
          <button type="button" onClick={() => effects.refetch()}>
            Try again
          </button>
        </Message>
      )}

      {q && effects.data && effects.data.items.length > 0 && (
        <p className="result-count" role="status">
          {effects.data.totalItems === 1 ? '1 effect' : `${effects.data.totalItems} effects`} for “{q}”, best match
          first.{' '}
          <button type="button" className="text-button" onClick={() => change('q', '')}>
            Clear search
          </button>
        </p>
      )}

      {effects.data?.items.length === 0 && (
        <Message
          title={
            q ? 'No effect matches that description' : filtered ? 'No effects match these filters' : 'No effects here yet'
          }
        >
          {q && (
            <>
              <p>
                Try other words for what moves or changes on screen
                {(software || difficulty || type) && ', or remove a filter'}. If you have a clip of it, you can ask
                other editors.
              </p>
              <Link className="button-link" to={`/questions/new?title=${encodeURIComponent(q.slice(0, 150))}`}>
                Ask how it's done
              </Link>
            </>
          )}
          {(filtered || page > 1) && (
            <button type="button" onClick={() => setParams(clip ? { clip } : {})}>
              Show all effects
            </button>
          )}
        </Message>
      )}

      {effects.data && effects.data.items.length > 0 && (
        <>
          <ul className="effect-grid">
            {effects.data.items.map((effect) => (
              <li key={effect.slug}>
                <EffectCardLink effect={effect} />
              </li>
            ))}
          </ul>
          <Pager
            page={page}
            totalPages={effects.data.totalPages}
            onChange={(next) => change('page', String(next))}
          />
        </>
      )}
    </>
  );
}
