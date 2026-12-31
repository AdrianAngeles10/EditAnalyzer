import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { uploadFile } from '../api/client';
import type { Upload } from '../api/types';
import { CLIPS_KEY, MAX_MB, tooBig } from '../lib/uploads';

interface Props {
  onUploaded: (upload: Upload) => void;
}

export function UploadForm({ onUploaded }: Props) {
  const client = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const cancel = useRef<AbortController>(null);
  const [progress, setProgress] = useState(0);

  const upload = useMutation({
    mutationFn: (file: File) => {
      setProgress(0);
      cancel.current = new AbortController();
      return uploadFile('CLIP', file, cancel.current.signal, setProgress);
    },
    onSuccess: (uploaded) => {
      form.current?.reset();
      onUploaded(uploaded);
      return client.invalidateQueries({ queryKey: CLIPS_KEY });
    },
  });

  useEffect(() => () => cancel.current?.abort(), []);

  const [sizeProblem, setSizeProblem] = useState<string | null>(null);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const file = input.current?.files?.[0];
    if (!file) return;
    const problem = tooBig('CLIP', file);
    setSizeProblem(problem);
    if (problem) upload.reset();
    else upload.mutate(file);
  };

  const canceled = upload.error?.name === 'AbortError';
  const error = sizeProblem
    ? sizeProblem
    : canceled || !upload.error
      ? null
      : upload.error instanceof TypeError
        ? 'The server could not be reached. Try again.'
        : upload.error.message;

  return (
    <form ref={form} className="upload-form" onSubmit={onSubmit}>
      <label htmlFor="clip">Upload a clip of up to 60 seconds and {MAX_MB.CLIP} MB. The sound is removed.</label>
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
