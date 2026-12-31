import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { ApiError, fetchSaved } from '../api/client';
import type { SavedPage } from '../api/types';
import { EffectCardLink } from '../components/EffectCardLink';
import { LoadFailed } from '../components/LoadFailed';
import { Message } from '../components/Message';
import { Panel } from '../components/Panel';
import { Pager } from '../components/Pager';
import { useChangeSaved } from '../components/SaveControls';
import { loginPath } from '../lib/navigation';
import { readPage } from '../lib/page';
import { useUser } from '../lib/user';

export function MyListPage() {
  const user = useUser();
  const [removed, setRemoved] = useState<Saved | null>(null);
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
    <Panel
      path={[{ label: 'my-list' }]}
      note={saved.data && saved.data.totalItems > 0 && `${saved.data.totalItems} saved`}
    >
      <title>My list | EditorAnalyzer</title>
      <h1>My list</h1>

      {removed && <UndoRemove key={removed.slug} effect={removed} onDone={() => setRemoved(null)} />}
      {saved.isPending && <p role="status">Loading your list</p>}

      {saved.isError && <LoadFailed what="Your list" onRetry={() => void saved.refetch()} />}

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
              <SavedItem key={effect.slug} effect={effect} onRemoved={setRemoved} />
            ))}
          </ul>
          <Pager
            page={page}
            totalPages={saved.data.totalPages}
            onChange={(next) => setParams({ page: String(next) })}
          />
        </>
      )}
    </Panel>
  );
}

type Saved = SavedPage['items'][number];

/** Taking something off the list is easy to undo, so it does not ask first. */
function UndoRemove({ effect, onDone }: { effect: Saved; onDone: () => void }) {
  const change = useChangeSaved(effect.slug);
  const undo = async () => {
    await change.mutateAsync({ saved: true });
    if (effect.tried) await change.mutateAsync({ tried: true });
    onDone();
  };
  return (
    <p className="undo" role="status">
      {change.isError ? 'That did not work. ' : `Removed ${effect.title}. `}
      <button type="button" className="text-button" disabled={change.isPending} onClick={() => void undo().catch(() => undefined)}>
        Undo
      </button>
    </p>
  );
}

function SavedItem({ effect, onRemoved }: { effect: Saved; onRemoved: (effect: Saved) => void }) {
  const change = useChangeSaved(effect.slug);
  // By the time the list has loaded again this row is gone, so the page has to hear about it another way.
  const remove = () =>
    void change.mutateAsync({ saved: false }).then(
      () => onRemoved(effect),
      () => undefined,
    );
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
          onClick={remove}
        >
          Remove
        </button>
      </div>
      {change.isError && <p role="alert">That did not work. Try again.</p>}
    </li>
  );
}
