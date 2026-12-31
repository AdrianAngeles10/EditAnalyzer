import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { fetchEffects, fetchSoftware } from '../api/client';
import { DIFFICULTIES, EFFECT_TYPES } from '../api/types';
import { EffectCardLink } from '../components/EffectCardLink';
import { ClipResult } from '../components/ClipResult';
import { LoadFailed } from '../components/LoadFailed';
import { Message } from '../components/Message';
import { MovingCard } from '../components/MovingCard';
import { Panel } from '../components/Panel';
import { Pager } from '../components/Pager';
import { SearchForm } from '../components/SearchForm';
import { UploadForm } from '../components/UploadForm';
import { DIFFICULTY_LABELS, TYPE_LABELS } from '../lib/labels';
import { loginPath } from '../lib/navigation';
import { readPage } from '../lib/page';
import { useUser } from '../lib/user';

const countOf = (count: number) => (count === 1 ? '1 effect' : `${count} effects`);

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
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        if (key !== 'page' && key !== 'clip') next.delete('page');
        return next;
      },
      { preventScrollReset: key === 'clip' },
    );
  };

  return (
    <>
      <title>{q ? `${q} | EditorAnalyzer` : 'Effects | EditorAnalyzer'}</title>
      <Panel className="hero" path={[{ label: 'find' }]}>
        <div className="hero-words">
          <h1>Find the effect you saw</h1>
          <p className="lead">Describe what happens on screen, or upload the edit and see how every frame moves.</p>
          <SearchForm query={q} onSearch={(text) => change('q', text)} />
          <p>
            Have the clip? <a href="#upload">Upload the edit</a>
          </p>
        </div>
        <MovingCard />
      </Panel>

      <Panel id="upload" className="upload-panel" path={[{ label: 'upload' }]}>
        <div>
          <h2>See how an edit moves</h2>
          {user && <UploadForm onUploaded={({ id }) => change('clip', id)} />}
          {user === null && (
            <>
              <p>You need an account, so that only you can see your clips.</p>
              <Link className="button-link" to={loginPath('/')}>
                Log in to upload an edit
              </Link>
            </>
          )}
        </div>
        <ol className="how-it-works">
          <li>
            <strong>Upload your edit.</strong> It finds the shakes, zooms, cuts, 3D turns and one-framers.
          </li>
          <li>
            <strong>Watch it as boxes.</strong> Plain boxes make the same moves next to your clip, frame by frame.
          </li>
          <li>
            <strong>Take the numbers.</strong> Copy position, scale and rotation into After Effects.
          </li>
        </ol>
      </Panel>
      {user && clip && <ClipResult key={clip} id={clip} onClose={() => change('clip', '')} />}

      <Panel path={[{ label: 'effects' }]} note={effects.data && countOf(effects.data.totalItems)}>
        <h2>{q ? 'Matching effects' : 'All effects'}</h2>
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

        {effects.isError && <LoadFailed what="The effects" onRetry={() => void effects.refetch()} />}

        {q && effects.data && effects.data.items.length > 0 && (
          <p className="result-count" role="status">
            {countOf(effects.data.totalItems)} for “{q}”, best match first.{' '}
            <button type="button" className="text-button" onClick={() => change('q', '')}>
              Clear search
            </button>
          </p>
        )}

        {effects.data?.items.length === 0 && (
          <Message
            title={
              q
                ? 'No effect matches that description'
                : filtered
                  ? 'No effects match these filters'
                  : 'No effects here yet'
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
            <Pager page={page} totalPages={effects.data.totalPages} onChange={(next) => change('page', String(next))} />
          </>
        )}
      </Panel>
    </>
  );
}
