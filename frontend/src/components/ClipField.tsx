import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { fetchClips } from '../api/client';
import type { Upload } from '../api/types';
import { CLIPS_KEY } from '../lib/uploads';
import { FormField } from './FormField';

export type ReadyClip = Upload & { clip: NonNullable<Upload['clip']> };

/** The person's own clips that can be used. Looks again when they come back from uploading one. */
export function useReadyClips(): ReadyClip[] {
  const { data } = useQuery({
    queryKey: CLIPS_KEY,
    queryFn: ({ signal }) => fetchClips(signal),
    refetchOnWindowFocus: 'always',
  });
  return useMemo(() => data?.filter((upload): upload is ReadyClip => upload.clip !== null) ?? [], [data]);
}

interface Props {
  clips: ReadyClip[];
  value: string;
  error?: string;
  required?: boolean;
  onChange: (clipId: string) => void;
}

export function ClipField({ clips, value, error, required, onChange }: Props) {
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
      <p>
        <a href="/my-clips" target="_blank" rel="noreferrer">
          Upload a clip in a new tab
        </a>
      </p>
    </>
  );
}
