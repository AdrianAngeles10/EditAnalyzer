import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router';
import { ApiError, deleteClip, fetchClips, retryClip, uploadClip } from '../api/client';
import type { UploadedClip, UploadProblem, UploadStatus } from '../api/types';
import { EffectPreview } from '../components/EffectPreview';
import { Message } from '../components/Message';
import { loginPath } from '../lib/navigation';
import { useUser } from '../lib/user';

const CLIPS_KEY = ['saved', 'clips'];
const MAX_MB = 50;

const STATUS_LABELS: Record<UploadStatus, string> = {
  AWAITING_UPLOAD: 'Uploading',
  QUEUED: 'Waiting to be processed',
  PROCESSING: 'Making the preview',
  READY: 'Ready',
  FAILED: 'Failed',
};

const PROBLEMS: Record<UploadProblem, string> = {
  NOT_A_VIDEO: 'This file is not a video. Export the clip as MP4, MOV or WebM.',
  UNSUPPORTED: 'This kind of video is not supported. Export it as H.264 in 4K or smaller.',
  TOO_LONG: 'The clip is longer than 15 seconds. Cut it down to the effect.',
  TOO_BIG: `The clip is bigger than ${MAX_MB} MB.`,
  UNREADABLE: 'The file is damaged. Export the clip again.',
  TEMPORARY: 'Something went wrong on our side. The clip itself may be fine.',
};

const inProgress = ({ status }: UploadedClip) => status === 'QUEUED' || status === 'PROCESSING';

export function MyClipsPage() {
  const user = useUser();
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
    <>
      <title>My clips | EditorAnalyzer</title>
      <h1>My clips</h1>
      <UploadForm />

      {clips.isPending && <p role="status">Loading your clips</p>}
      {clips.isError && !clips.data && (
        <Message title="Your clips did not load">
          <button type="button" onClick={() => clips.refetch()}>
            Try again
          </button>
        </Message>
      )}
      {clips.data?.length === 0 && <p>You have not uploaded any clips. Only you can see the clips on this page.</p>}
      {clips.data && clips.data.length > 0 && (
        <ul className="clip-list">
          {clips.data.map((clip) => (
            <ClipRow key={clip.id} clip={clip} />
          ))}
        </ul>
      )}
    </>
  );
}

function UploadForm() {
  const client = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const cancel = useRef<AbortController>(null);
  const [progress, setProgress] = useState(0);

  const upload = useMutation({
    mutationFn: (file: File) => {
      setProgress(0);
      cancel.current = new AbortController();
      return uploadClip(file, setProgress, cancel.current.signal);
    },
    onSuccess: () => {
      form.current?.reset();
      return client.invalidateQueries({ queryKey: CLIPS_KEY });
    },
  });

  useEffect(() => () => cancel.current?.abort(), []);

  const [tooBig, setTooBig] = useState(false);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const file = input.current?.files?.[0];
    if (!file) return;
    const over = file.size > MAX_MB * 1024 * 1024;
    setTooBig(over);
    if (over) upload.reset();
    else upload.mutate(file);
  };

  const canceled = upload.error?.name === 'AbortError';
  const error = tooBig
    ? PROBLEMS.TOO_BIG
    : canceled || !upload.error
      ? null
      : upload.error instanceof TypeError
        ? 'The server could not be reached. Try again.'
        : upload.error.message;

  return (
    <form ref={form} className="upload-form" onSubmit={onSubmit}>
      <label htmlFor="clip">Upload a clip of up to 15 seconds and {MAX_MB} MB. The sound is removed.</label>
      <input
        ref={input}
        id="clip"
        name="clip"
        type="file"
        accept="video/mp4,video/quicktime,video/webm"
        required
        disabled={upload.isPending}
      />
      <label className="check-label">
        <input type="checkbox" name="rights" required disabled={upload.isPending} />
        <span>I made this clip or have permission to share it.</span>
      </label>
      {upload.isPending ? (
        <>
          <progress value={progress} aria-label="Upload progress" />
          <button type="button" onClick={() => cancel.current?.abort()}>
            Cancel upload
          </button>
        </>
      ) : (
        <button type="submit" className="primary">
          Upload clip
        </button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function ClipRow({ clip }: { clip: UploadedClip }) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: CLIPS_KEY });
  const retry = useMutation({ mutationFn: () => retryClip(clip.id), onSettled: refresh });
  const remove = useMutation({ mutationFn: () => deleteClip(clip.id), onSettled: refresh });
  const busy = retry.isPending || remove.isPending;
  const error = retry.error ?? remove.error;

  return (
    <li>
      {clip.preview ? (
        <a href={clip.preview.playbackUrl} aria-label={`Open ${clip.fileName}`}>
          <EffectPreview className="clip-picture" src={clip.preview.previewUrl} poster={clip.preview.posterUrl} />
        </a>
      ) : (
        <div className="clip-picture" />
      )}
      <div>
        <p className="clip-name">{clip.fileName}</p>
        <p role="status">{STATUS_LABELS[clip.status]}</p>
        {clip.problem && <p className="field-error">{PROBLEMS[clip.problem]}</p>}
        {error && (
          <p className="field-error" role="alert">
            {error instanceof ApiError ? error.message : 'That did not work. Try again.'}
          </p>
        )}
      </div>
      <div className="clip-actions">
        {clip.problem === 'TEMPORARY' && (
          <button type="button" aria-label={`Try again: ${clip.fileName}`} disabled={busy} onClick={() => retry.mutate()}>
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
