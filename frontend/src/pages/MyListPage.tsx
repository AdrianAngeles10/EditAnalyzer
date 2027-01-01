import { useState } from 'react';
import { Navigate } from 'react-router';
import { Link } from '../components/Links';
import { ApiError, fetchSaved } from '../api/client';
import type { SavedPage } from '../api/types';
import { EffectCardLink } from '../components/EffectCardLink';
import { LoadFailed } from '../components/LoadFailed';
import { Message } from '../components/Message';
import { Panel } from '../components/Panel';
import { ShowMore } from '../components/ShowMore';
import { useChangeSaved } from '../components/SaveControls';
import { loginPath } from '../lib/navigation';
import { useList } from '../lib/use-list';
import { useUser } from '../lib/user';

export function MyListPage() {
  const user = useUser();
  const [removed, setRemoved] = useState<Saved | null>(null);
  const saved = useList({
    queryKey: ['saved', 'list'],
    load: fetchSaved,
    keyOf: (effect) => effect.slug,
    enabled: Boolean(user),
  });

  const loggedOut = user === null || (saved.error instanceof ApiError && saved.error.status === 401);
  if (loggedOut) return <Navigate to={loginPath('/my-list')} replace />;

  return (
    <Panel
      path={[{ label: 'my list' }]}
      note={saved.total > 0 && `${saved.total} saved`}
    >
      <title>My list | EditorAnalyzer</title>
      <h1>My list</h1>

      {removed && <UndoRemove key={removed.slug} effect={removed} onDone={() => setRemoved(null)} />}
      {saved.isPending && <p role="status">Loading your list</p>}

      {saved.isError && !saved.items && <LoadFailed what="Your list" onRetry={() => void saved.refetch()} />}

      {saved.items?.length === 0 && (
        <Message title="Nothing saved yet">
          <Link to="/">Browse effects</Link>
        </Message>
      )}

      {saved.items && saved.items.length > 0 && (
        <>
          <ul className="effect-grid saved-grid">
            {saved.items.map((effect) => (
              <SavedItem key={effect.slug} effect={effect} onRemoved={setRemoved} />
            ))}
          </ul>
          <ShowMore list={saved} shown={saved.items.length} />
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
      <button
        type="button"
        className="text-button"
        disabled={change.isPending}
        onClick={() => void undo().catch(() => undefined)}
      >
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
