import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useNavigate } from 'react-router';
import { ApiError, deleteUpload, fetchClips, retryUpload } from '../api/client';
import type { Upload } from '../api/types';
import { EffectPreview } from '../components/EffectPreview';
import { Link } from '../components/Links';
import { LoadFailed } from '../components/LoadFailed';
import { Pager, usePages } from '../components/Pager';
import { Panel } from '../components/Panel';
import { ClipPicker } from '../components/ClipPicker';
import { loginPath } from '../lib/navigation';
import { CLIPS_KEY, inProgress, problemText, STATUS_LABELS } from '../lib/uploads';
import { useUser } from '../lib/user';
import { errorText } from '../lib/errors';

const NO_CLIPS: Upload[] = [];

export function MyClipsPage() {
  const user = useUser();
  const navigate = useNavigate();
  const clips = useQuery({
    queryKey: CLIPS_KEY,
    queryFn: ({ signal }) => fetchClips(signal),
    enabled: Boolean(user),
    // Keep asking while the worker is busy with one of them.
    refetchInterval: (query) => (query.state.data?.some(inProgress) ? 2000 : false),
  });

  const list = usePages(clips.data ?? NO_CLIPS, 10);

  const loggedOut = user === null || (clips.error instanceof ApiError && clips.error.status === 401);
  if (loggedOut) return <Navigate to={loginPath('/my-clips')} replace />;

  return (
    <Panel path={[{ label: 'my clips' }]} note={clips.data && clips.data.length > 0 && `${clips.data.length} uploaded`}>
      <title>My clips | EditorAnalyzer</title>
      <h1>My clips</h1>
      <ClipPicker onUploaded={({ id }) => void navigate(`/my-clips/${id}`, { viewTransition: true })} />

      {clips.isPending && <p role="status">Loading your clips</p>}
      {clips.isError && !clips.data && <LoadFailed what="Your clips" onRetry={() => void clips.refetch()} />}
      {clips.data?.length === 0 && <p>No clips yet.</p>}
      {clips.data && clips.data.length > 0 && (
        <>
          <ul className="clip-list">
            {list.items.map((clip) => (
              <ClipRow key={clip.id} clip={clip} />
            ))}
          </ul>
          <Pager label="clips" page={list.page} totalPages={list.totalPages} onChange={list.setPage} />
        </>
      )}
    </Panel>
  );
}

function ClipRow({ clip }: { clip: Upload }) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: CLIPS_KEY });
  const retry = useMutation({ mutationFn: () => retryUpload(clip.id), onSettled: refresh });
  const remove = useMutation({ mutationFn: () => deleteUpload(clip.id), onSettled: refresh });
  const busy = retry.isPending || remove.isPending;
  const error = retry.error ?? remove.error;

  return (
    <li>
      {clip.clip ? (
        <Link to={`/my-clips/${clip.id}`} tabIndex={-1} aria-hidden>
          <EffectPreview className="clip-picture" src={clip.clip.previewUrl} poster={clip.clip.posterUrl} />
        </Link>
      ) : (
        <div className="clip-picture" />
      )}
      <div>
        {clip.clip ? (
          <Link className="clip-name" to={`/my-clips/${clip.id}`}>
            {clip.fileName}
          </Link>
        ) : (
          <p className="clip-name">{clip.fileName}</p>
        )}
        <p role="status">{STATUS_LABELS[clip.status]}</p>
        {clip.problem && <p className="field-error">{problemText(clip.problem)}</p>}
        {error && (
          <p className="field-error" role="alert">
            {errorText(error)}
          </p>
        )}
      </div>
      <div className="clip-actions">
        {clip.clip && (
          <Link className="button-link" to={`/my-clips/${clip.id}`} aria-label={`See effects in ${clip.fileName}`}>
            See effects
          </Link>
        )}
        {clip.problem === 'TEMPORARY' && (
          <button
            type="button"
            aria-label={`Try again: ${clip.fileName}`}
            disabled={busy}
            onClick={() => retry.mutate()}
          >
            Try again
          </button>
        )}
        <button
          type="button"
          className="text-button"
          aria-label={`Delete ${clip.fileName}`}
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Delete ${clip.fileName}? This cannot be undone.`)) remove.mutate();
          }}
        >
          Delete
        </button>
      </div>
    </li>
  );
}
