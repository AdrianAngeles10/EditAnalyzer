import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useSearchParams } from 'react-router';
import { ApiError, deleteUpload, fetchClips, retryUpload } from '../api/client';
import type { Upload } from '../api/types';
import { ClipResult } from '../components/ClipResult';
import { EffectPreview } from '../components/EffectPreview';
import { LoadFailed } from '../components/LoadFailed';
import { Panel } from '../components/Panel';
import { UploadForm } from '../components/UploadForm';
import { loginPath } from '../lib/navigation';
import { CLIPS_KEY, inProgress, problemText, STATUS_LABELS } from '../lib/uploads';
import { useUser } from '../lib/user';
import { errorText } from '../lib/errors';

export function MyClipsPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const opened = params.get('clip');
  const open = (id: string | null) => setParams(id ? { clip: id } : {}, { preventScrollReset: true });
  const clips = useQuery({
    queryKey: CLIPS_KEY,
    queryFn: ({ signal }) => fetchClips(signal),
    enabled: Boolean(user),
    // Keep asking while the worker is busy with one of them.
    refetchInterval: (query) => (query.state.data?.some(inProgress) ? 2000 : false),
  });

  const loggedOut = user === null || (clips.error instanceof ApiError && clips.error.status === 401);
  if (loggedOut) return <Navigate to={loginPath('/my-clips')} replace />;

  return (
    <Panel path={[{ label: 'my-clips' }]} note={clips.data && clips.data.length > 0 && `${clips.data.length} uploaded`}>
      <title>My clips | EditorAnalyzer</title>
      <h1>My clips</h1>
      <UploadForm onUploaded={({ id }) => open(id)} />

      {clips.isPending && <p role="status">Loading your clips</p>}
      {clips.isError && !clips.data && <LoadFailed what="Your clips" onRetry={() => void clips.refetch()} />}
      {clips.data?.length === 0 && <p>You have not uploaded any clips. Only you can see the clips on this page.</p>}
      {clips.data && clips.data.length > 0 && (
        <ul className="clip-list">
          {clips.data.map((clip) => (
            <ClipRow
              key={clip.id}
              clip={clip}
              opened={clip.id === opened}
              onToggle={() => open(clip.id === opened ? null : clip.id)}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
}

interface RowProps {
  clip: Upload;
  /** Whether what is in the clip is shown below it. */
  opened: boolean;
  onToggle: () => void;
}

function ClipRow({ clip, opened, onToggle }: RowProps) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: CLIPS_KEY });
  const retry = useMutation({ mutationFn: () => retryUpload(clip.id), onSettled: refresh });
  const remove = useMutation({ mutationFn: () => deleteUpload(clip.id), onSettled: refresh });
  const busy = retry.isPending || remove.isPending;
  const error = retry.error ?? remove.error;

  return (
    <li>
      {clip.clip ? (
        <a href={clip.clip.playbackUrl} aria-label={`Open ${clip.fileName}`}>
          <EffectPreview className="clip-picture" src={clip.clip.previewUrl} poster={clip.clip.posterUrl} />
        </a>
      ) : (
        <div className="clip-picture" />
      )}
      <div>
        <p className="clip-name">{clip.fileName}</p>
        <p role="status">{STATUS_LABELS[clip.status]}</p>
        {clip.clip && (
          <button type="button" className="text-button" aria-expanded={opened} onClick={onToggle}>
            {opened ? 'Close' : 'See what is in it'}
          </button>
        )}
        {clip.problem && <p className="field-error">{problemText(clip.problem)}</p>}
        {error && (
          <p className="field-error" role="alert">
            {errorText(error)}
          </p>
        )}
      </div>
      <div className="clip-actions">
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
      {opened && clip.clip && <ClipResult id={clip.id} />}
    </li>
  );
}
