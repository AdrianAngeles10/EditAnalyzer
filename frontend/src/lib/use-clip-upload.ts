import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { uploadFile } from '../api/client';
import type { Upload } from '../api/types';
import { checkClip, readSeconds, type ChosenClip } from './clip-rules';
import { errorText } from './errors';
import { CLIPS_KEY } from './uploads';

/** Everything about choosing and sending a clip, apart from how it looks. */
export function useClipUpload(onUploaded: (upload: Upload) => void) {
  const client = useQueryClient();
  const cancel = useRef<AbortController>(null);
  const [file, setFile] = useState<File | null>(null);
  const [clip, setClip] = useState<ChosenClip | null>(null);
  const [progress, setProgress] = useState(0);

  const upload = useMutation({
    mutationFn: (chosen: File) => {
      setProgress(0);
      cancel.current = new AbortController();
      return uploadFile('CLIP', chosen, cancel.current.signal, setProgress);
    },
    onSuccess: (uploaded) => {
      choose(null);
      onUploaded(uploaded);
      return client.invalidateQueries({ queryKey: CLIPS_KEY });
    },
  });
  useEffect(() => () => cancel.current?.abort(), []);

  // The latest choice counts, even if reading an earlier file takes longer.
  const latest = useRef<File | null>(null);
  function choose(next: File | null) {
    latest.current = next;
    setFile(next);
    if (!next) {
      setClip(null);
      return;
    }
    upload.reset();
    const known = { name: next.name, bytes: next.size, type: next.type, seconds: null };
    setClip(known);
    void readSeconds(next).then((seconds) => {
      if (latest.current === next) setClip({ ...known, seconds });
    });
  }

  const problem = clip && checkClip(clip);
  const canceled = upload.error?.name === 'AbortError';
  return {
    clip,
    choose,
    /** Null when nothing is wrong. */
    problem: problem ?? (upload.error && !canceled ? errorText(upload.error) : null),
    canSend: file !== null && !problem,
    sending: upload.isPending,
    progress,
    send: () => {
      if (file && !problem) upload.mutate(file);
    },
    cancel: () => cancel.current?.abort(),
  };
}
