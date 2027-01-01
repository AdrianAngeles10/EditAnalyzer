import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { Link } from '../components/Links';
import { ApiError, fetchEffect } from '../api/client';
import { EffectView } from '../components/EffectView';
import { Message } from '../components/Message';

export function EffectPage() {
  const { slug = '' } = useParams();
  const effect = useQuery({
    queryKey: ['effect', slug],
    queryFn: ({ signal }) => fetchEffect(slug, signal),
  });

  if (effect.isPending) return <p role="status">Loading effect</p>;

  if (effect.isError) {
    const missing = effect.error instanceof ApiError && effect.error.status === 404;
    return (
      <Message title={missing ? 'This effect does not exist' : 'The effect did not load'}>
        <p>{missing ? 'It may have been removed or renamed.' : 'The server could not be reached or had a problem.'}</p>
        {missing ? (
          <Link to="/">See all effects</Link>
        ) : (
          <button type="button" onClick={() => effect.refetch()}>
            Try again
          </button>
        )}
      </Message>
    );
  }

  return <EffectView key={effect.data.slug} effect={effect.data} />;
}
