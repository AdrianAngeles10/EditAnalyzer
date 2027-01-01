import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { Link } from '../components/Links';
import { fetchOwnPreview } from '../api/client';
import { EffectView } from '../components/EffectView';
import { Message } from '../components/Message';
import { RequireUser } from '../components/RequireUser';

export function EffectPreviewPage() {
  return (
    <RequireUser>
      <Preview />
    </RequireUser>
  );
}

function Preview() {
  const { id = '' } = useParams();
  const effect = useQuery({
    queryKey: ['saved', 'own-preview', id],
    queryFn: ({ signal }) => fetchOwnPreview(id, signal),
    // Always show the version that was saved last.
    staleTime: 0,
    gcTime: 0,
  });

  if (effect.isPending) return <p role="status">Loading preview</p>;
  if (effect.isError) {
    return (
      <Message title="There is no preview yet">
        <p>Choose a clip and save the effect first.</p>
        <Link to={`/my-effects/${id}`}>Back to editing</Link>
      </Message>
    );
  }
  return (
    <>
      <p className="preview-note">
        Only you can see this preview. <Link to={`/my-effects/${id}`}>Back to editing</Link>
      </p>
      <EffectView effect={effect.data} preview />
    </>
  );
}
