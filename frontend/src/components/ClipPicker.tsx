import { useId, useRef, useState, type DragEvent } from 'react';
import type { Upload } from '../api/types';
import { checkClip, TO_OPEN } from '../lib/clip-rules';
import { MAX_SECONDS } from '../lib/uploads';
import { UploadDialog } from './UploadDialog';

interface Props {
  onUploaded: (upload: Upload) => void;
}

/** Takes a clip from the computer and opens it, to choose the part to upload. */
export function ClipPicker({ onUploaded }: Props) {
  const id = useId();
  const zone = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ file: File; from: DOMRect | null } | null>(null);

  const open = (file: File | undefined) => {
    if (!file) return;
    const wrong = checkClip({ name: file.name, bytes: file.size, type: file.type, seconds: null }, TO_OPEN);
    setProblem(wrong);
    if (!wrong) setOpened({ file, from: zone.current?.getBoundingClientRect() ?? null });
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    open(event.dataTransfer.files[0]);
  };

  return (
    <div className="clip-picker">
      <div
        ref={zone}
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
        <label htmlFor={`${id}-clip`}>Upload a clip</label>
        <input
          id={`${id}-clip`}
          type="file"
          accept="video/mp4,video/quicktime,video/webm"
          aria-describedby={`${id}-limits`}
          onChange={(event) => {
            open(event.target.files?.[0]);
            // Otherwise choosing the same file again would do nothing.
            event.target.value = '';
          }}
        />
        <p id={`${id}-limits`} className="meta">
          MP4, MOV or WebM. Keep up to {MAX_SECONDS} seconds.
        </p>
      </div>
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
      {opened && <UploadDialog {...opened} onUploaded={onUploaded} onClose={() => setOpened(null)} />}
    </div>
  );
}
