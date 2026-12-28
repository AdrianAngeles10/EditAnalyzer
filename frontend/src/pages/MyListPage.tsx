import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, Navigate, useSearchParams } from 'react-router';
import { ApiError, fetchSaved } from '../api/client';
import type { SavedPage } from '../api/types';
import { EffectCardLink } from '../components/EffectCardLink';
import { Message } from '../components/Message';
import { Pager } from '../components/Pager';
import { useChangeSaved } from '../components/SaveControls';
import { loginPath } from '../lib/navigation';
import { readPage } from '../lib/page';
import { useUser } from '../lib/user';

export function MyListPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const page = readPage(params);
  const saved = useQuery({
    queryKey: ['saved', 'list', page],
    queryFn: ({ signal }) => fetchSaved(page, signal),
    enabled: Boolean(user),
    placeholderData: keepPreviousData,
  });

  const loggedOut = user === null || (saved.error instanceof ApiError && saved.error.status === 401);
  if (loggedOut) return <Navigate to={loginPath('/my-list')} replace />;

  return (
    <>
      <title>My list | EditorAnalyzer</title>
      <h1>My list</h1>

      {saved.isPending && <p role="status">Loading your list</p>}

      {saved.isError && (
        <Message title="Your list did not load">
          <button type="button" onClick={() => saved.refetch()}>
            Try again
          </button>
        </Message>
      )}

      {saved.data?.items.length === 0 &&
        (page > 1 ? (
          <Message title="Nothing on this page">
            <Link to="/my-list">Go to the first page</Link>
          </Message>
        ) : (
          <Message title="You have not saved any effects">
            <p>Open an effect and choose Save to keep it here.</p>
            <Link to="/">Browse effects</Link>
          </Message>
        ))}

      {saved.data && saved.data.items.length > 0 && (
        <>
          <ul className="effect-grid saved-grid">
            {saved.data.items.map((effect) => (
              <SavedItem key={effect.slug} effect={effect} />
            ))}
          </ul>
          <Pager page={page} totalPages={saved.data.totalPages} onChange={(next) => setParams({ page: String(next) })} />
        </>
      )}
    </>
  );
}

function SavedItem({ effect }: { effect: SavedPage['items'][number] }) {
  const change = useChangeSaved(effect.slug);
  return (
    <li>
      <EffectCardLink effect={effect} />
      <div className="saved-actions">
        <button
          type="button"
          aria-pressed={effect.tried}
          aria-label={`Tried it: ${effect.title}`}
          disabled={change.isPending}
          onClick={() => change.mutate({ tried: !effect.tried })}
        >
          Tried it
        </button>
        <button
          type="button"
          className="text-button"
          aria-label={`Remove ${effect.title}`}
          disabled={change.isPending}
          onClick={() => change.mutate({ saved: false })}
        >
          Remove
        </button>
      </div>
      {change.isError && <p role="alert">That did not work. Try again.</p>}
    </li>
  );
}
