import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, type ChangeEvent } from 'react';
import { fetchUpload, uploadFile } from '../../api/client';
import { inProgress, problemText, tooBig } from '../../lib/uploads';

interface Props {
  imageId: string | null;
  error?: string;
  onChange: (imageId: string | null) => void;
}

export function CurveImageField({ imageId, error, onChange }: Props) {
  const id = useId();
  const image = useQuery({
    queryKey: ['saved', 'upload', imageId],
    queryFn: ({ signal }) => fetchUpload(imageId!, signal),
    enabled: imageId !== null,
    refetchInterval: (query) => (query.state.data && inProgress(query.state.data) ? 1000 : false),
  });
  const upload = useMutation({
    mutationFn: (file: File) => {
      const problem = tooBig('CURVE_IMAGE', file);
      if (problem) throw new Error(problem);
      return uploadFile('CURVE_IMAGE', file, new AbortController().signal);
    },
    onSuccess: ({ id: uploaded }) => onChange(uploaded),
  });

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) upload.mutate(file);
  };

  const problem = upload.error?.message ?? (image.data?.problem && problemText(image.data.problem)) ?? error;
  return (
    <div className="field">
      {imageId === null ? (
        <>
          <label htmlFor={id}>Speed curve picture (optional)</label>
          <input
            id={id}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={upload.isPending}
            aria-describedby={`${id}-note`}
            onChange={choose}
          />
          <p id={`${id}-note`} className="field-hint">
            A screenshot of the graph editor. Only add a picture that you made or may share.
          </p>
        </>
      ) : (
        <>
          <p>Speed curve picture</p>
          {image.data?.imageUrl && <img className="curve-image" src={image.data.imageUrl} alt="Your speed curve" />}
          <button type="button" className="text-button" onClick={() => onChange(null)}>
            Remove picture
          </button>
        </>
      )}
      {(upload.isPending || (image.data && inProgress(image.data))) && <p role="status">Getting the picture ready</p>}
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
