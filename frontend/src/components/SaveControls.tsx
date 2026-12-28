import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ApiError, changeSaved, fetchSavedState } from '../api/client';
import type { SavedState } from '../api/types';
import { loginPath } from '../lib/navigation';
import { useUser } from '../lib/user';

/** Changes one saved effect and keeps the list and the effect page in step. */
export function useChangeSaved(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: Partial<SavedState>) => changeSaved(slug, change),
    onSuccess: (state) => {
      client.setQueryData(['saved', 'effect', slug], state);
      return client.invalidateQueries({ queryKey: ['saved', 'list'] });
    },
    onError: (error) => {
      // The login ran out. Checking again who is logged in brings back the log in link.
      if (error instanceof ApiError && error.status === 401) void client.invalidateQueries({ queryKey: ['user'] });
    },
  });
}

export function SaveControls({ slug }: { slug: string }) {
  const user = useUser();
  const state = useQuery({
    queryKey: ['saved', 'effect', slug],
    queryFn: ({ signal }) => fetchSavedState(slug, signal),
    enabled: Boolean(user),
  });
  const change = useChangeSaved(slug);

  if (user === undefined) return null;
  if (user === null) return <Link to={loginPath(`/effects/${slug}`)}>Log in to save this effect</Link>;

  const { saved, tried } = state.data ?? { saved: false, tried: false };
  const busy = state.isPending || change.isPending;
  return (
    <div className="save-controls">
      <button type="button" aria-pressed={saved} disabled={busy} onClick={() => change.mutate({ saved: !saved })}>
        {saved ? 'Saved' : 'Save'}
      </button>
      {saved && (
        <button type="button" aria-pressed={tried} disabled={busy} onClick={() => change.mutate({ tried: !tried })}>
          Tried it
        </button>
      )}
      {(change.isError || state.isError) && <p role="alert">That did not work. Try again.</p>}
    </div>
  );
}
