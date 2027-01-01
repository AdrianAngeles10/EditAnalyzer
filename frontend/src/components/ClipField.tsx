import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchClips } from '../api/client';
import type { Upload } from '../api/types';
import { checkClip, TO_OPEN } from '../lib/clip-rules';
import { CLIPS_KEY, inProgress, problemText, STATUS_LABELS } from '../lib/uploads';
import { FormField } from './FormField';
import { UploadDialog } from './UploadDialog';

export type ReadyClip = Upload & { clip: NonNullable<Upload['clip']> };

/** The person's own clips. Looks again when they come back, and while one is being processed. */
const useClips = () =>
  useQuery({
    queryKey: CLIPS_KEY,
    queryFn: ({ signal }) => fetchClips(signal),
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) => (query.state.data?.some(inProgress) ? 2000 : false),
  }).data;

/** The clips that can be used. */
export function useReadyClips(): ReadyClip[] {
  const data = useClips();
  return useMemo(() => data?.filter((upload): upload is ReadyClip => upload.clip !== null) ?? [], [data]);
}

interface Props {
  clips: ReadyClip[];
  value: string;
  error?: string;
  required?: boolean;
  onChange: (clipId: string) => void;
}

interface Opened {
  file: File;
  from: DOMRect;
  rightsKnown: boolean;
}

export function ClipField({ clips, value, error, required, onChange }: Props) {
  const all = useClips();
  const input = useRef<HTMLInputElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** An upload from here, and what was chosen when it began. */
  const [added, setAdded] = useState<{ id: string; instead: string } | null>(null);

  const waiting = added && all?.find(({ id }) => id === added.id);
    // Chooses the new clip once it can be shown, unless the person chose another one meanwhile.
  const choose = useRef(onChange);
  useEffect(() => {
    choose.current = onChange;
  });
  const replaces = added && waiting?.status === 'READY' && added.instead === value ? added.id : null;
  useEffect(() => {
    if (replaces) choose.current(replaces);
  }, [replaces]);

  const open = (file: File, rightsKnown: boolean) => {
    const wrong = checkClip({ name: file.name, bytes: file.size, type: file.type, seconds: null }, TO_OPEN);
    setProblem(wrong);
    if (!wrong) setOpened({ file, rightsKnown, from: actions.current!.getBoundingClientRect() });
  };

  const current = clips.find(({ id }) => id === value);
  const cutCurrent = async ({ fileName, clip }: ReadyClip) => {
    setLoading(true);
    try {
      const response = await fetch(clip.playbackUrl);
      if (!response.ok) throw new Error(String(response.status));
      open(new File([await response.blob()], fileName, { type: 'video/mp4' }), true);
    } catch {
      setProblem('The clip did not load. Try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <FormField label="Clip" error={error}>
        {(control) => (
          <select {...control} value={value} required={required} onChange={(event) => onChange(event.target.value)}>
            <option value="">{required ? 'Choose a clip' : 'No clip yet'}</option>
            {clips.map((upload) => (
              <option key={upload.id} value={upload.id}>
                {upload.fileName}
              </option>
            ))}
          </select>
        )}
      </FormField>
      <div className="clip-source" ref={actions}>
        <button type="button" onClick={() => input.current?.click()}>
          Upload a clip
        </button>
        {current && (
          <button type="button" disabled={loading} onClick={() => void cutCurrent(current)}>
            Use a part of it
          </button>
        )}
        <input
          ref={input}
          type="file"
          hidden
          aria-label="Clip from your computer"
          accept="video/mp4,video/quicktime,video/webm"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) open(file, false);
            event.target.value = '';
          }}
        />
        {waiting && inProgress(waiting) && (
          <p className="meta" role="status">
            {STATUS_LABELS[waiting.status]}
          </p>
        )}
      </div>
      {(problem ?? (waiting?.status === 'FAILED' && waiting.problem)) && (
        <p className="form-error" role="alert">
          {problem ?? problemText(waiting!.problem!)}
        </p>
      )}
      {opened && (
        <UploadDialog
          {...opened}
          onUploaded={({ id }) => setAdded({ id, instead: value })}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}
