import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { uploadFile } from '../api/client';
import type { Upload } from '../api/types';
import { checkClip } from './clip-rules';
import { CutError, cutClip } from './cut-clip';
import { errorText } from './errors';
import type { Range } from './trim';
import { CLIPS_KEY } from './uploads';

interface Job {
  file: File;
  /** Null sends the file as it is. */
  part: Range | null;
}

/** Cuts a clip and sends it, apart from how that looks. */
export function useClipUpload(onUploaded: (upload: Upload) => void) {
  const client = useQueryClient();
  const control = useRef<AbortController>(null);
  const [phase, setPhase] = useState<{ name: 'Cutting' | 'Uploading'; share: number }>({ name: 'Uploading', share: 0 });

  const upload = useMutation({
    mutationFn: async ({ file, part }: Job) => {
      const { signal } = (control.current = new AbortController());
      const follow = (name: typeof phase.name) => (share: number) => setPhase({ name, share });
      let chosen = file;
      if (part) {
        follow('Cutting')(0);
        chosen = await cutClip(file, part, signal, follow('Cutting'));
      }
      const problem = checkClip({ name: chosen.name, bytes: chosen.size, type: chosen.type, seconds: null });
      if (problem) throw new CutError(problem);
      follow('Uploading')(0);
      return uploadFile('CLIP', chosen, signal, follow('Uploading'));
    },
    onSuccess: (uploaded) => {
      onUploaded(uploaded);
      return client.invalidateQueries({ queryKey: CLIPS_KEY });
    },
  });

  // Leaving the page stops it.
  useEffect(() => () => control.current?.abort(), []);

  const { error } = upload;
  const canceled = error?.name === 'AbortError';
  return {
    phase: upload.isPending ? phase : null,
    problem: error && !canceled ? (error instanceof CutError ? error.message : errorText(error)) : null,
    send: (job: Job) => upload.mutate(job),
    cancel: () => control.current?.abort(),
  };
}
