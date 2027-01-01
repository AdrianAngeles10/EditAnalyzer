import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { adoptEffect } from '../api/client';
import type { EffectDetail } from '../api/types';
import { errorText } from '../lib/errors';
import { useUser } from '../lib/user';
import { Message } from './Message';

/** Shown until someone has written the steps. An admin can take over an effect without an author. */
export function NoBreakdown({ effect }: { effect: EffectDetail }) {
  const user = useUser();
  const client = useQueryClient();
  const navigate = useNavigate();
  const adopt = useMutation({
    mutationFn: () => adoptEffect(effect.slug),
    onSuccess: async ({ id }) => {
      // The effect and its clip belong to the admin now.
      await client.invalidateQueries();
      await navigate(`/my-effects/${id}`);
    },
  });

  const open = user?.role === 'ADMIN' && !effect.author && !effect.placeholder;
  return (
    <Message title="No breakdown yet">
      {open && (
        <button type="button" disabled={adopt.isPending} onClick={() => adopt.mutate()}>
          Write it
        </button>
      )}
      {adopt.isError && <p role="alert">{errorText(adopt.error)}</p>}
    </Message>
  );
}
