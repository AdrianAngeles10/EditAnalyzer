import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Link } from '../components/Links';
import { fetchEffects, fetchSoftware } from '../api/client';
import { DIFFICULTIES, EFFECT_TYPES } from '../api/types';
import { EffectCardLink } from '../components/EffectCardLink';
import { ClipResult } from '../components/ClipResult';
import { LoadFailed } from '../components/LoadFailed';
import { Message } from '../components/Message';
import { Panel } from '../components/Panel';
import { SearchForm } from '../components/SearchForm';
import { ShowMore } from '../components/ShowMore';
import { ClipPicker } from '../components/ClipPicker';
import { DIFFICULTY_LABELS, TYPE_LABELS } from '../lib/labels';
import { loginPath } from '../lib/navigation';
import { useList } from '../lib/use-list';
import { useUser } from '../lib/user';

/** The first card is as big as four, so this many fill their rows. The rest waits for the next part. */
const fullRows = (count: number) => Math.floor((count + 3) / 4) * 4 - 3;

const countOf = (count: number) => (count === 1 ? '1 effect' : `${count} effects`);

export function BrowsePage() {
  // Filters live in the address bar, so a filtered list can be shared and the back button works.
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const software = params.get('software') ?? '';
  const difficulty = params.get('difficulty') ?? '';
  const type = params.get('type') ?? '';
  const clip = params.get('clip');
  const user = useUser();
  const filtered = Boolean(q || software || difficulty || type);

  const programs = useQuery({ queryKey: ['software'], queryFn: ({ signal }) => fetchSoftware(signal) });
  const effects = useList({
    queryKey: ['effects', { q, software, difficulty, type }],
    load: (page, signal) => fetchEffects({ q, software, difficulty, type, page }, signal),
    keyOf: (effect) => effect.slug,
  });
  const wall = effects.hasNextPage ? effects.items?.slice(0, fullRows(effects.items.length)) : effects.items;

  const change = (key: string, value: string) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      // Only a search starts again at the top. Everything else changes what is already on screen.
      { preventScrollReset: key !== 'q' },
    );
  };

  return (
    <>
      <title>{q ? `${q} | EditorAnalyzer` : 'Effects | EditorAnalyzer'}</title>
      <Panel className="hero" path={[{ label: 'find' }]}>
        <div className="hero-words">
          <h1>
            <span>Find the</span> <span>effect you saw</span>
          </h1>
          <SearchForm query={q} onSearch={(text) => change('q', text)} />
        </div>
        {/* The card hangs behind the page. This is where it can be reached. */}
        <div className="grab-area" data-grab aria-hidden />
      </Panel>

      <div className="sheet">

      <Panel id="upload" className="upload-panel" path={[{ label: 'upload' }]}>
        <div>
          <h2>Upload an edit</h2>
          <ol className="how-it-works">
            <li>Upload</li>
            <li>Watch the boxes</li>
            <li>Copy the keyframes</li>
          </ol>
        </div>
        {user && <ClipPicker onUploaded={({ id }) => change('clip', id)} />}
        {user === null && (
          <Link className="button-link" to={loginPath('/')}>
            Log in to upload
          </Link>
        )}
      </Panel>
      {user && clip && <ClipResult key={clip} id={clip} onClose={() => change('clip', '')} />}

      <Panel className="effects-panel" path={[{ label: 'effects' }]} note={effects.items && countOf(effects.total)}>
        <h2>Effects</h2>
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

        {effects.isError && !effects.items && <LoadFailed what="The effects" onRetry={() => void effects.refetch()} />}

        {q && wall && wall.length > 0 && (
          <p className="result-count" role="status">
            {countOf(effects.total)} for “{q}”, best match first.{' '}
            <button type="button" className="text-button" onClick={() => change('q', '')}>
              Clear search
            </button>
          </p>
        )}

        {wall?.length === 0 && (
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
            {filtered && (
              <button type="button" onClick={() => setParams(clip ? { clip } : {}, { preventScrollReset: true })}>
                Show all effects
              </button>
            )}
          </Message>
        )}

        {wall && wall.length > 0 && (
          <>
            <ul className="effect-grid">
              {wall.map((effect) => (
                <li key={effect.slug}>
                  <EffectCardLink effect={effect} />
                </li>
              ))}
            </ul>
            <ShowMore list={effects} shown={wall.length} />
          </>
        )}
      </Panel>
      </div>
    </>
  );
}
