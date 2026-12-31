import { useId, useRef, useState, type DragEvent, type FormEvent } from 'react';
import type { Upload } from '../api/types';
import { formatTime } from '../lib/frames';
import { MAX_MB, MAX_SECONDS } from '../lib/uploads';
import { useClipUpload } from '../lib/use-clip-upload';

interface Props {
  onUploaded: (upload: Upload) => void;
}

export function UploadForm({ onUploaded }: Props) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const { clip, choose, problem, canSend, sending, progress, send, cancel } = useClipUpload((upload) => {
    form.current?.reset();
    onUploaded(upload);
  });

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const [file] = event.dataTransfer.files;
    if (!file || sending) return;
    if (input.current) input.current.files = event.dataTransfer.files;
    choose(file);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    send();
  };

  return (
    <form ref={form} className="upload-form" onSubmit={submit}>
      <div
        className="drop-zone"
        data-over={over || undefined}
        data-problem={problem ? true : undefined}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <label htmlFor={`${id}-clip`}>
          {clip ? 'Upload a clip: drop another one here to swap it' : 'Upload a clip: drop it here or choose a file'}
        </label>
        <input
          ref={input}
          id={`${id}-clip`}
          name="clip"
          type="file"
          accept="video/mp4,video/quicktime,video/webm"
          required
          disabled={sending}
          aria-describedby={`${id}-limits`}
          onChange={(event) => choose(event.target.files?.[0] ?? null)}
        />
        <p id={`${id}-limits`} className="meta">
          {clip
            ? `${clip.name}, ${(clip.bytes / 1024 / 1024).toFixed(1)} MB${clip.seconds === null ? '' : `, ${formatTime(clip.seconds * 1000)}`}`
            : `MP4, MOV or WebM. Up to ${MAX_SECONDS} seconds and ${MAX_MB.CLIP} MB. The sound is removed.`}
        </p>
      </div>
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
      <label className="check-label">
        <input type="checkbox" name="rights" required disabled={sending} />
        <span>I made this clip or have permission to share it.</span>
      </label>
      {sending ? (
        <div className="sending">
          <progress value={progress} aria-label="Upload progress" />
          <span className="meta">{Math.round(progress * 100)}%</span>
          <button type="button" onClick={cancel}>
            Cancel upload
          </button>
        </div>
      ) : (
        <button type="submit" className="primary" disabled={clip !== null && !canSend}>
          Upload clip
        </button>
      )}
    </form>
  );
}
